"""One local speech worker, loaded lazily. No endpoint accepts a path or executable."""
from __future__ import annotations

import atexit
import base64
import json
import os
from pathlib import Path
import queue
import subprocess
import threading
import time

from model_health import ServiceError

ROOT = Path(os.environ.get('DAILY_VOICE_HOME', 'E:/Live2D-Models' if os.name == 'nt'
                           else Path.home()/'.local/share/daily-voices')).resolve()
SPEAKERS = {
    'qwen': ('Serena', 'Vivian', 'Dylan', 'Eric', 'Uncle_Fu', 'Ryan', 'Aiden', 'Ono_Anna', 'Sohee'),
    'cosy': ('CosyVoice 3',), 'index': ('IndexTTS2',),
}
FILES = {
    'qwen': ('config.json', 'model.safetensors', 'speech_tokenizer/model.safetensors'),
    'cosy': ('cosyvoice3.yaml', 'flow.pt', 'llm.pt', 'hift.pt', 'speech_tokenizer_v3.onnx',
             'campplus.onnx', 'CosyVoice-BlankEN/model.safetensors'),
    'index': ('config.yaml', 'gpt.pth', 's2mel.pth', 'bpe.model', 'hf_cache/w2v-bert-2.0/model.safetensors',
              'hf_cache/bigvgan/bigvgan_generator.pt', 'hf_cache/campplus_cn_common.bin',
              'hf_cache/semantic_codec_model.safetensors'),
}


def interpreter(engine):
    return ROOT / ('indexenv' if engine == 'index' else engine) / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')


def sample_name(voice, level):
    if level not in ('subtle','expressive'):
        return None
    for engine, names in SPEAKERS.items():
        if voice in names:
            return ROOT/'weights'/engine/'samples'/(voice+'-'+level+'.pcm')
    return None


def auditions():
    return [voice for names in SPEAKERS.values() for voice in names
            if all(sample_name(voice, level).is_file() for level in ('subtle','expressive'))]


def installed(engine):
    receipt = ROOT/'weights'/engine/'verified.json'
    if not interpreter(engine).is_file() or not receipt.is_file():
        return False
    try:
        data = json.loads(receipt.read_text(encoding='utf8'))
        device = (ROOT/'device.txt').read_text('ascii').strip() if (ROOT/'device.txt').exists() else 'cpu'
        if not isinstance(data,dict) or data.get('engine')!=engine or data.get('device')!=device:
            return False
    except (ValueError, OSError):
        return False
    if engine != 'qwen' and not (ROOT / 'reference.wav').is_file():
        return False
    return all((ROOT / 'weights' / engine / name).is_file() for name in FILES[engine])


def local_voices():
    return [speaker for engine, names in SPEAKERS.items() if installed(engine) for speaker in names]


def select(voice):
    for engine, speakers in SPEAKERS.items():
        if voice in speakers and installed(engine):
            return engine
    raise ServiceError('此角色音色尚未通过本机试音，请在语音设置中重新选择。', 'role_missing')


def drain(proc, target):
    try:
        for line in proc.stdout:
            if len(line) > 160000 or not line.startswith(b'@'):
                continue
            target.put(json.loads(line[1:]))
    except (OSError, ValueError):
        pass
    finally:
        target.put(None)


class Worker:
    def __init__(self):
        self.lock = threading.Lock()
        self.proc = self.engine = self.idle = None

    def close(self):
        if self.idle:
            self.idle.cancel()
            self.idle = None
        proc, self.proc = self.proc, None
        if proc is not None:
            if proc.poll() is None:
                proc.kill()
            proc.wait(timeout=6)
            proc.stdin.close()
            proc.stdout.close()

    def expire(self, proc):
        with self.lock:
            if self.proc is proc and self.idle is threading.current_thread():
                self.close()

    def start(self, engine):
        if self.idle:
            self.idle.cancel()
            self.idle = None
        if self.proc and self.proc.poll() is None and self.engine == engine:
            return
        self.close()
        env = {k: v for k, v in os.environ.items() if not any(x in k.upper()
               for x in ('KEY', 'SECRET', 'TOKEN', 'PASSWORD', 'PYTHONPATH', 'PROXY'))}
        env.update(PYTHONUTF8='1', HF_HOME=str(ROOT/'hf'), TORCH_HOME=str(ROOT/'torch'),
                   HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
                   TEMP=str(ROOT/'tmp'), TMP=str(ROOT/'tmp'))
        self.proc = subprocess.Popen(
            [str(interpreter(engine)), '-I', '-u', str(Path(__file__).with_name('role_worker.py').resolve()), engine],
            cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            env=env, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.engine, self.messages = engine, queue.SimpleQueue()
        threading.Thread(target=drain, args=(self.proc, self.messages), daemon=True).start()

    def render(self, lines, speaker, indexed, connected):
        engine = select(speaker)
        if not self.lock.acquire(timeout=2):
            raise ServiceError('本机还在合成上一段，请稍后重试。', 'role_busy')
        clean = False
        try:
            if not connected():
                return
            self.start(engine)
            for i, request in enumerate(lines):
                data = json.dumps(dict(request, speaker=speaker), ensure_ascii=False)
                self.proc.stdin.write(data.encode('utf8')+b'\n')
                self.proc.stdin.flush()
                limit, size = time.monotonic()+300, 0
                while True:
                    if not connected():
                        return
                    if time.monotonic() > limit:
                        raise ServiceError('本机配音超时，已释放模型。', 'role_timeout')
                    try:
                        result = self.messages.get(timeout=.075)
                    except queue.Empty:
                        continue
                    if not result or 'error' in result:
                        raise ServiceError('本机配音失败，请检查模型依赖和可用显存。', 'role_failed')
                    if result.get('end'):
                        if not size:
                            raise ValueError('empty')
                        if indexed:
                            yield {'endSegment': i}
                        break
                    pcm = result['pcm']
                    raw = base64.b64decode(pcm, validate=True)
                    size += len(raw)
                    if not raw or len(raw)%2 or size > 48000*105:
                        raise ValueError('pcm')
                    yield {'pcm': pcm, **({'segment': i} if indexed else {})}
            clean = True
            yield {'done': True}
        except ServiceError:
            raise
        except (OSError, KeyError, ValueError, subprocess.SubprocessError):
            raise ServiceError('本机语音进程中断，请重新试听。', 'role_failed') from None
        finally:
            try:
                if not clean:
                    self.close()
                else:
                    self.idle = threading.Timer(15 if engine=='index' else 120, self.expire, (self.proc,))
                    self.idle.daemon = True
                    self.idle.start()
            finally:
                self.lock.release()


worker = Worker()
atexit.register(worker.close)
