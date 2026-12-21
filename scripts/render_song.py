"""Offline Mandarin vocal rendering shared by the daily player and command line."""
import argparse
import base64
from contextlib import contextmanager
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import wave

from model_health import ServiceError
from render_round import alignment_command, write
from role_voice import ROOT, worker
from song_score import compile_score, performance

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE.parent/'docs/scores/window.json'
SAMPLE = ROOT/'songs/window'


def read(path):
    return json.loads(path.read_text('utf8'))


def python(root, env):
    return root/env/('Scripts/python.exe' if os.name == 'nt' else 'bin/python')


def ready(root):
    return all(p.is_file() for p in (
        python(root, 'align'), python(root, 'soul'), root/'weights/soul/model.pt',
        root/'round/prompt.json', root/'round/prompt/reference.wav',
        root/'SoulX/soulxsinger/utils/phoneme/phone_set.json', root/'SOFA/infer.py',
        root/'SOFA/dictionary/opencpop-extension.txt')) and any((root/'SOFA/chinese').rglob('*.ckpt'))


def describe():
    return dict(score=read(TEMPLATE), canRender=ready(ROOT),
                ready=(SAMPLE/'song.wav').is_file() and (SAMPLE/'song.json').is_file())


def load_sample():
    meta, audio = SAMPLE/'song.json', SAMPLE/'song.wav'
    if meta.stat().st_size > 200000 or audio.stat().st_size > 1500000:
        raise ValueError('invalid song')
    return dict(track=read(meta), wav=base64.b64encode(audio.read_bytes()).decode('ascii'))


def run(root, env, args, cwd, connected, limit):
    clean = {k: v for k, v in os.environ.items() if not any(x in k.upper()
             for x in ('KEY','SECRET','TOKEN','PASSWORD','PYTHONPATH','PROXY','PYTHONHOME'))}
    clean.update(CUDA_VISIBLE_DEVICES='-1', HF_HUB_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
                 TRANSFORMERS_OFFLINE='1', PYTHONUTF8='1', MKL_NUM_THREADS='4', OMP_NUM_THREADS='4',
                 TEMP=str(root/'tmp'), TMP=str(root/'tmp'), HF_HOME=str(root/'hf'))
    with subprocess.Popen([str(python(root,env)), '-B', *map(str,args)], cwd=cwd,
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          env=clean, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)) as proc:
        deadline = time.monotonic()+limit
        try:
            while proc.poll() is None:
                if not connected():
                    raise ServiceError('已取消试唱。', 'cancelled')
                if time.monotonic() > deadline:
                    raise ServiceError('本机试唱超时，请缩短曲谱。', 'speech_timeout')
                time.sleep(.18)
            if proc.returncode:
                raise subprocess.CalledProcessError(proc.returncode, env)
        finally:
            if proc.poll() is None:
                # Windows venv python.exe can be a launcher with its own child.
                if os.name == 'nt':
                    try:
                        subprocess.run([str(Path(os.environ['SystemRoot'])/'System32/taskkill.exe'),
                                        '/PID', str(proc.pid), '/T', '/F'], timeout=8,
                                       capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
                    except (OSError, subprocess.TimeoutExpired):
                        pass
                if proc.poll() is None:
                    proc.kill()


def finish(work, data, words, duration):
    wav = work/'vocal/generated.wav'
    with wave.open(str(wav)) as audio:
        if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth(), audio.getnframes()) != (
                24000, 1, 2, duration*24):
            raise ValueError('合成音频长度或格式有误')
    track = performance(data, words, duration, *read(work/'timing.json'))
    return dict(track=track, wav=base64.b64encode(wav.read_bytes()).decode('ascii'))


@contextmanager
def exclusive():
    # Share the memory budget with role TTS, including its idle model.
    if not worker.lock.acquire(blocking=False):
        raise ServiceError('本机还在合成声音，请稍后再试。', 'busy')
    try:
        worker.close()
        yield
    finally:
        worker.lock.release()


def compile_local(root, data, *, validate_only=False):
    phones = set(read(root/'SoulX/soulxsinger/utils/phoneme/phone_set.json'))
    dictionary = {row.split()[0] for row in (root/'SOFA/dictionary/opencpop-extension.txt')
                  .read_text('utf8').splitlines() if row.strip()}
    return compile_score(data, phones, dictionary, validate_only=validate_only)


def render(root, data, connected=lambda: True):
    if not ready(root):
        raise ServiceError('请先安装演唱环境并完成参考音对齐。', 'speech_dependency')
    if not isinstance(data, dict) or not isinstance(data.get('lines'), list):
        raise ServiceError('请选择有效的曲谱。', 'invalid_request')
    missing = [line for line in data['lines'] if isinstance(line,dict) and 'pinyin' not in line]
    if missing:
        # Validate all sizes, note ranges and durations before starting any worker.
        compile_local(root, data, validate_only=True)
    else:
        score, words = compile_local(root, data)
    if not connected():
        return
    (root/'tmp').mkdir(exist_ok=True)
    with exclusive(), tempfile.TemporaryDirectory(prefix='sing-',dir=root/'tmp') as tmp:
        work = Path(tmp)
        (work/'prompt').mkdir()
        for name in ('prompt/reference.wav','prompt.json'):
            shutil.copyfile(root/'round'/name,work/name)
        try:
            if missing:
                write(work/'lyrics.json', data)
                run(root, 'align', [HERE/'song_prepare.py', work, 'pronounce'], HERE, connected, 45)
                data = read(work/'pronounced.json')
                score, words = compile_local(root, data)
            write(work/'score.json', score)
            yield {'phase':'sing'}
            run(root, 'soul', [HERE/'song_cpu.py', root, work], root/'SoulX', connected, 1800)
            yield {'phase':'align'}
            wav = work/'vocal/generated.wav'
            args = alignment_command(root, wav, ' '.join(w.sound for w in words))
            run(root, 'align', args, root/'SOFA', connected, 420)
            run(root, 'align', [HERE/'song_prepare.py', work, 'align'], HERE, connected, 45)
            yield finish(work, data, words, score[0]['time'][1])
        except ServiceError:
            raise
        except (OSError, ValueError, wave.Error, EOFError, subprocess.SubprocessError) as exc:
            raise ServiceError('本机试唱失败，请检查拼音、演唱环境和可用内存。', 'song_failed') from exc


def save(folder, result):
    folder.mkdir(parents=True, exist_ok=False)
    write(folder/'song.json', result['track'])
    (folder/'song.wav').write_bytes(base64.b64decode(result['wav'], validate=True))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--score', type=Path, default=TEMPLATE)
    parser.add_argument('--out', type=Path, default=SAMPLE)
    args = parser.parse_args()
    if args.out.exists():
        parser.error('请选择一个新的输出目录')
    for packet in render(ROOT, read(args.score)):
        if 'phase' in packet:
            print(packet['phase'], flush=True)
        else:
            save(args.out, packet)
            print(args.out)
