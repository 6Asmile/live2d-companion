"""Local pipe adapter for Pi Agent Core. Only typed scene requests cross the browser boundary."""
import functools
import json
import os
from pathlib import Path
import queue
import secrets
import shutil
import subprocess
import threading
import time

from model_health import OPENAI, ServiceError

ROOT = Path(__file__).resolve().parent / 'daily-pi'
SCENES = ('atelier','observatory','rain_study','conservatory','balcony','classroom')
LIGHTS = ('dusk','moon','candle','original')
OBJECTS = ('telescope','window','moon','book')
TOOLS = {'change_scene': SCENES, 'set_light': LIGHTS, 'focus_object': OBJECTS, 'read_scene': ('',)}
LOCK = threading.Lock()
PENDING = {}
LIMIT = threading.BoundedSemaphore(2)
FLAGS = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


@functools.lru_cache(maxsize=1)
def runtime():
    if not (ROOT/'node_modules/@earendil-works/pi-agent-core/package.json').is_file():
        return None
    for path in [os.environ.get('DAILY_NODE'), ROOT/'node.exe', shutil.which('node')]:
        if not path or not Path(path).is_file():
            continue
        try:
            raw = subprocess.check_output([str(path), '-p', 'process.versions.node'], timeout=4,
                                          stderr=subprocess.DEVNULL, creationflags=FLAGS)
            if tuple(map(int, raw.strip().split(b'.')[:2])) >= (22,19):
                return str(path)
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
    return None


def room(data):
    if not isinstance(data,dict) or not isinstance(data.get('objects',[]),list):
        return {'scene':'plain','light':'original','objects':[]}
    return {'scene': data.get('scene') if data.get('scene') in SCENES else 'plain',
            'light': data.get('light') if data.get('light') in LIGHTS else 'original',
            'objects': [v for v in OBJECTS if v in (data.get('objects') or [])]}


def receive(data, scope):
    key = data.get('ticket')
    with LOCK:
        entry = PENDING.get(key) if isinstance(key, str) else None
        if not entry or entry[0] != scope:
            return False
        PENDING.pop(key)
    entry[1].put({'ok': data.get('ok') is True, **room(data)})
    return True


def send(proc, data):
    proc.stdin.write((json.dumps(data, ensure_ascii=False)+'\n').encode())
    proc.stdin.flush()


def events(config, data, scope, connected):
    from companion_api import SYSTEM, EMOTIONS, GESTURES, mark_request, normalize_reply
    node = runtime()
    if (config.get('chatEngine') != 'pi' or config.get('provider') != 'openai'
            or config.get('baseUrl') != OPENAI or not config.get('apiKey')):
        raise ValueError('请先保存 OpenAI 官方接口并选择 Pi。')
    if not node:
        raise ValueError('Pi 运行环境不可用，请检查 Node 和依赖，或选择直接对话。')
    text, history = data.get('text'), data.get('history', [])
    if not isinstance(text,str) or not 1 <= len(text.strip()) <= 2000 or not isinstance(history,list):
        raise ValueError('请检查输入和历史。')
    context = [{'role':m['role'],'content':m['content'][:2000]} for m in history[-12:]
               if isinstance(m,dict) and m.get('role') in ('assistant','user') and isinstance(m.get('content'),str)]
    snapshot = room(data.get('room') or {})
    if not LIMIT.acquire(blocking=False):
        raise ServiceError('Pi 正忙，稍后再试。','busy')
    proc = None
    ticket = None
    try:
        env = {k:v for k,v in os.environ.items() if k.upper() in
               {'SYSTEMROOT','PATH','TEMP','TMP','HOME','USERPROFILE','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','WINDIR'}}
        env['NODE_USE_ENV_PROXY']='1'
        proc = subprocess.Popen([node,str(ROOT/'agent.mjs')],cwd=ROOT,env=env,creationflags=FLAGS,
                                stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
        output = queue.Queue()
        def read_lines():
            try:
                for line in proc.stdout:
                    output.put(line)
            finally:
                output.put(None)
        threading.Thread(target=read_lines,daemon=True).start()
        send(proc,dict(text=text,history=context,model=config['model'],token=config['apiKey'],
                       instructions=SYSTEM,room=snapshot,gestures=sorted(GESTURES-{'none'}),delegated=data.get('delegated') is True))
        deadline=time.monotonic()+48
        http=0
        while connected():
            if time.monotonic()>=deadline:
                raise ServiceError('Pi 等待超时，未自动重发。','timeout')
            try:
                line=output.get(timeout=.12)
            except queue.Empty:
                continue
            if not line:
                raise ServiceError('Pi 已退出，请检查运行时。','agent')
            event=json.loads(line)
            if 'status' in event:
                http=event['status']
                continue
            if 'tool' in event:
                name,target=event['tool'],event['target']
                choices = GESTURES-{'none'} if name=='play_gesture' else TOOLS.get(name,())
                if ticket or not isinstance(target,str) or target not in choices:
                    raise ServiceError('场景指令不可用。','agent')
                ticket=secrets.token_urlsafe(24)
                result=queue.Queue()
                with LOCK:
                    PENDING[ticket]=(scope,result)
                yield {'tool':name,'target':target,'ticket':ticket}
                until=min(deadline,time.monotonic()+6)
                while connected() and time.monotonic()<until:
                    try:
                        receipt=result.get(timeout=.1)
                        break
                    except queue.Empty:
                        continue
                else:
                    raise ServiceError('场景操作未确认。','scene')
                send(proc,receipt)
            elif event.get('completed') and ticket and data.get('delegated') is True:
                yield {'completed':True}
                return
            elif 'reply' in event and data.get('delegated') is True:
                try:
                    hint = json.loads(event['reply'])
                    if not isinstance(hint,dict) or hint.get('emotion') not in EMOTIONS or hint.get('gesture') not in GESTURES:
                        raise ValueError()
                    strength = min(.85,max(.15,float(hint.get('intensity',.55))))
                except (ValueError,TypeError,OverflowError) as exc:
                    raise ServiceError('无法读取本轮表情。','agent') from exc
                yield {'hint':dict(emotion=hint['emotion'],gesture=hint['gesture'],intensity=strength)}
                return
            elif 'reply' in event:
                try:
                    answer=mark_request(normalize_reply(event['reply']),text)
                except ValueError as exc:
                    raise ServiceError('Pi 返回的台词格式不完整。','agent') from exc
                yield {'answer':dict(answer,mode='model',engine='pi')}
                return
            else:
                if event.get('failure')=='model':
                    raise ServiceError('Pi 尚未识别当前模型，可选择直接对话。','model')
                suffix=f'（HTTP {http}）' if http and http!=200 else ''
                raise ServiceError('Pi 未完成本轮对话'+suffix+'，未自动重发。','agent')
    except (OSError,subprocess.SubprocessError) as exc:
        raise ServiceError('Pi 运行中断，请检查本地环境。','agent') from exc
    finally:
        with LOCK:
            PENDING.pop(ticket,None)
        if proc:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            proc.stdin.close()
            proc.stdout.close()
        LIMIT.release()
