"""Local pipe adapter for Pi Agent Core. Only typed scene requests cross the browser boundary."""
import functools
import json
import os
import math
import re
from pathlib import Path
import queue
import secrets
import shutil
import subprocess
import threading
import time

from model_health import OPENAI, ServiceError

ROOT = Path(__file__).resolve().parent / 'daily-pi'
SCENES = ('atelier','observatory','rain_study','conservatory','balcony','classroom','plain')
LIGHTS = ('dusk','moon','candle','original','auto')
OBJECTS = ('telescope','window','moon','book')
VIEWS = ('full','bust','portrait','hands','feet','fabric')
FACINGS = ('left','right','front','oblique-left','oblique-right','profile-left','profile-right')
EXPRESSIONS = ('normal','joy','curious','expectant','concerned','relieved','hesitant','sad',
               'confident','tsun','shy','wink','surprised','sleepy')
OUTFITS = ('knight','sailor','sport','amber','iris','pearl','lilac','satin','celeste','silk','jade')
STYLES = ('quiet','natural','lively')
TOOLS = {'change_scene':('scenes',SCENES), 'set_view':('views',VIEWS), 'set_light':('lights',LIGHTS),
         'set_facing':('facings',FACINGS), 'set_outfit':('outfits',OUTFITS),
         'set_expression':('expressions',EXPRESSIONS)}
STEPS = ('change_scene','set_light','set_view','set_facing','set_outfit','play_gesture',
         'set_expression','release_expression','focus_object','stop_performance')
TURN = re.compile(r'[A-Za-z0-9_.:-]{1,96}')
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


def subset(values, allowed):
    return [v for v in allowed if isinstance(values,list) and v in values]


def room(data):
    from companion_api import GESTURES
    if not isinstance(data,dict):
        data={}
    info = {'scene': data.get('scene') if data.get('scene') in SCENES else 'plain',
            'light': data.get('light') if data.get('light') in LIGHTS else 'original',
            'objects': subset(data.get('objects'),OBJECTS)}
    for key,choices in [('view',VIEWS),('facing',FACINGS),('expression',EXPRESSIONS),('outfit',OUTFITS),
                        ('gesture',tuple(GESTURES)),('voiceStyle',STYLES)]:
        if data.get(key) in choices:
            info[key]=data[key]
    if data.get('gestureSide') in ('left','right','auto'):
        info['gestureSide']=data['gestureSide']
    if type(data.get('gestureProgress')) is int and 0<=data['gestureProgress']<=100:
        info['gestureProgress']=data['gestureProgress']
    for key in ('autoLight','calling','quiet','held','viewLocked'):
        if isinstance(data.get(key),bool):
            info[key]=data[key]
    if type(data.get('revision')) is int:
        info['revision']=data['revision']
    return info


def targets(data, delegated):
    """Intersect current stage capabilities with the server's fixed vocabulary."""
    from companion_api import GESTURES
    caps=data.get('capabilities')
    allowed={**TOOLS,'play_gesture':('gestures',sorted(GESTURES-{'none'}))}
    choices={kind:subset(caps.get(slot,[]),values) if isinstance(caps,dict) else list(values)
             for kind,(slot,values) in allowed.items()}
    choices['focus_object']=subset(data.get('objects'),OBJECTS)
    if choices['set_expression'] and data.get('quiet') is not True:
        choices['set_expression'].append('all')
    choices.update(read_scene=[''],stop_performance=[''],release_expression=[''],
                   set_voice_style=[*STYLES,'current'],play_sequence=[''])
    if data.get('quiet') is True:
        choices.pop('play_sequence', None)
        choices.pop('play_gesture', None)
        choices.pop('focus_object', None)
    if delegated and data.get('calling') is True:
        choices['end_call']=['current']
    return {k:v for k,v in choices.items() if v}


def action(event, choices, nested=False):
    name=event.get('tool') if isinstance(event,dict) else None
    invalid=ServiceError('动作或目标不在当前可用列表中。','invalid_tool')
    if not isinstance(name,str) or name not in choices or nested and name not in STEPS:
        raise invalid
    target=event.get('target','')
    if not isinstance(target,str) or target not in choices[name] or nested and target=='all':
        raise invalid
    cmd={'tool':name,'target':target}
    if name=='play_sequence':
        steps=event.get('steps')
        if not isinstance(steps,list) or not 1<=len(steps)<=8:
            raise invalid
        cmd['steps']=[action(step,choices,True) for step in steps]
    if name in ('set_expression','play_gesture'):
        ms=event.get('durationMs',0)
        if type(ms) is not int or not 0<=ms<=20000 or not isinstance(event.get('hold',False),bool):
            raise invalid
        cmd.update(durationMs=ms,hold=event.get('hold',False))
    if name=='play_gesture':
        side=event.get('side','auto')
        expr=event.get('expression','none')
        if side not in ('auto','left','right') or expr!='none' and (expr not in EXPRESSIONS or expr not in choices.get('set_expression',())):
            raise invalid
        cmd.update(side=side,expression=expr)
    if name=='set_voice_style':
        cmd['remember']=event.get('remember') is True
    return cmd


def hint(raw, available=None):
    """Malformed optional acting metadata must never invoke a tool or retry a turn."""
    from companion_api import EMOTIONS, GESTURES
    try:
        text=raw.strip() if isinstance(raw,str) else ''
        if text.startswith('```') and text.endswith('```'):
            text=re.sub(r'^json\s*','',text[3:-3].strip(),flags=re.I)
        data=json.loads(text)
        if not isinstance(data,dict):
            data={}
    except (ValueError,RecursionError):
        data={}
    mood=data.get('emotion')
    gesture=data.get('gesture')
    degraded=False
    if not isinstance(mood,str) or mood not in EMOTIONS:
        mood='neutral'
        degraded=True
    if (not isinstance(gesture,str) or gesture not in GESTURES or
            gesture!='none' and available is not None and gesture not in available):
        gesture='none'
        degraded=True
    try:
        level=float(data.get('intensity',.55))
        if not math.isfinite(level):
            raise ValueError()
    except (ValueError,TypeError,OverflowError):
        level=.55
        degraded=True
    return {'hint':dict(emotion=mood,gesture=gesture,intensity=min(.85,max(.15,level))), 'degraded':degraded}


def receive(data, scope):
    key=data.get('ticket')
    with LOCK:
        entry=PENDING.get(key) if isinstance(key,str) else None
        if not entry or entry[0]!=scope or len(entry)>2 and entry[2]!=data.get('turnId'):
            return False
        PENDING.pop(key)
    result={'ok':data.get('ok') is True,**room(data)}
    if len(entry)>2:
        result.update(tool=entry[3],target=entry[4])
    for field in ('reason','status'):
        code=data.get(field)
        if isinstance(code,str) and re.fullmatch(r'[a-z_]{1,36}',code):
            result[field]=code
    if type(data.get('completedSteps')) is int and 0<=data['completedSteps']<=32:
        result['completedSteps']=data['completedSteps']
    if isinstance(data.get('remembered'),bool):
        result['remembered']=data['remembered']
    entry[1].put(result)
    return True


def upstream_error(status):
    if status in (408,504):
        return ServiceError('上游模型响应超时，未自动重发。','timeout',status)
    if status in (401,403):
        return ServiceError('文字模型鉴权失败，请检查密钥和模型权限。','upstream_auth',status)
    if status==429:
        return ServiceError('文字模型暂时限流或额度不足，请稍后再试。','upstream_rate',status)
    if status==404:
        return ServiceError('文字模型不可用，请检查模型名。','model',status)
    return ServiceError('文字模型请求失败，请检查网络和模型设置。','upstream',status)


def send(proc, data):
    proc.stdin.write((json.dumps(data, ensure_ascii=False)+'\n').encode())
    proc.stdin.flush()


def events(config, data, scope, connected):
    from companion_api import SYSTEM, mark_request, normalize_reply
    node = runtime()
    if (config.get('chatEngine') != 'pi' or config.get('provider') != 'openai'
            or config.get('baseUrl') != OPENAI or not config.get('apiKey')):
        raise ServiceError('请先保存 OpenAI 官方接口并选择 Pi。','configuration')
    if not node:
        raise ServiceError('Pi 运行环境不可用，请检查 Node 和依赖，或选择直接对话。','agent_runtime')
    text, history = data.get('text'), data.get('history', [])
    if not isinstance(text,str) or not 1 <= len(text.strip()) <= 2000 or not isinstance(history,list):
        raise ValueError('请检查输入和历史。')
    context = [{'role':m['role'],'content':m['content'][:2000]} for m in history[-12:]
               if isinstance(m,dict) and m.get('role') in ('assistant','user') and isinstance(m.get('content'),str)]
    stage=data.get('room',{})
    turn_id=data.get('turnId')
    if (not isinstance(stage,dict) or
            turn_id is not None and (not isinstance(turn_id,str) or not TURN.fullmatch(turn_id))):
        raise ServiceError('无效的话轮或页面信息。','invalid_request')
    meta={'turnId':turn_id} if turn_id is not None else {}
    snapshot=room(stage)
    delegated=data.get('delegated') is True
    choices=targets(stage,delegated)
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
                       instructions=SYSTEM,room=snapshot,targets=choices,delegated=delegated))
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
                raise ServiceError('Pi 已退出，请检查运行时。','agent_runtime')
            try:
                event=json.loads(line)
                if not isinstance(event,dict):
                    raise ValueError()
            except (ValueError,RecursionError) as exc:
                raise ServiceError('Pi 返回的事件无法解析。','agent_protocol') from exc
            if 'status' in event:
                http=event['status'] if type(event['status']) is int and 100<=event['status']<=599 else 0
                continue
            if 'tool' in event:
                if ticket:
                    raise ServiceError('该轮操作已提交，未重复执行。','invalid_tool')
                cmd=action(event,choices)
                ticket=secrets.token_urlsafe(24)
                result=queue.Queue()
                with LOCK:
                    PENDING[ticket]=(scope,result,turn_id,cmd['tool'],cmd['target'])
                yield {**cmd,'ticket':ticket,**meta}
                budget=28 if cmd['tool'] in ('play_sequence','set_expression','play_gesture') else 8
                deadline+=budget
                until=time.monotonic()+budget
                while connected() and time.monotonic()<until:
                    try:
                        receipt=result.get(timeout=.1)
                        break
                    except queue.Empty:
                        continue
                else:
                    raise ServiceError('页面未及时确认本轮操作。','receipt_timeout')
                send(proc,receipt)
            elif event.get('completed') and ticket and data.get('delegated') is True:
                yield {'completed':True,**meta}
                return
            elif 'reply' in event and delegated:
                yield {**hint(event['reply'],choices.get('play_gesture',())),**meta}
                return
            elif 'reply' in event:
                try:
                    answer=mark_request(normalize_reply(event['reply']),text)
                except (ValueError,RecursionError) as exc:
                    raise ServiceError('Pi 返回的台词格式不完整。','agent_protocol') from exc
                yield {'answer':dict(answer,mode='model',engine='pi'),**meta}
                return
            else:
                if event.get('failure')=='model':
                    raise ServiceError('Pi 尚未识别当前模型，可选择直接对话。','model')
                if http>=300:
                    raise upstream_error(http)
                if event.get('failure')=='network':
                    raise ServiceError('Pi 未能连接模型服务，请检查网络。','network')
                raise ServiceError('Pi 未完成本轮对话，未自动重发。','agent_protocol')
    except (OSError,subprocess.SubprocessError) as exc:
        raise ServiceError('Pi 运行中断，请检查本地环境。','agent_runtime') from exc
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
