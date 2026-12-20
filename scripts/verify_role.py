"""Audition the installed speech engines with public test text, one at a time."""
from __future__ import annotations

import argparse
import array
import base64
import json
import math
import os
from pathlib import Path
import subprocess
import time
import wave

from role_voice import ROOT, SPEAKERS, interpreter
from studio_voice import speech_lines, expression_gain

REFERENCE = '微风轻轻吹过，天边的云也慢慢散开了。'
TEXT = '哦，原来你还记得。我还以为，只有我把那天记在心里呢。'


def prepare_samples(engine, recordings):
    # Equalize the RMS of the controlled test takes, without clipping peaks.
    from role_voice import sample_name
    for name in SPEAKERS[engine][:2]:
        for level in ('subtle','expressive'):
            with wave.open(str(recordings/(name+'-'+level+'.wav')), 'rb') as src:
                data = array.array('h',src.readframes(src.getnframes()))
            rms = math.sqrt(sum(x*x for x in data)/len(data))
            gain = min(2200/max(1,rms),30700/max(1,max(map(abs,data))))
            dst = sample_name(name, level)
            dst.parent.mkdir(exist_ok=True)
            dst.write_bytes(array.array('h',(round(gain*x) for x in data)).tobytes())


def check(engine, folder, make_reference=False, accelerate=False):
    env = dict(os.environ, PYTHONUTF8='1', HF_HOME=str(ROOT/'hf'), TORCH_HOME=str(ROOT/'torch'),
               TEMP=str(ROOT/'tmp'), TMP=str(ROOT/'tmp'), HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1')
    device = (ROOT/'device.txt').read_text('ascii').strip() if (ROOT/'device.txt').exists() else 'cpu'
    if accelerate:
        if device != 'cuda':
            raise ValueError('GPU inference is disabled on this machine')
        if engine!='qwen':
            raise ValueError('CUDA graphs are supported here only for Qwen CustomVoice')
        env['DAILY_QWEN_GRAPH']='1'
    out = folder / engine
    out.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    results = []
    with (out/'engine.log').open('wb') as log, subprocess.Popen([
        str(interpreter(engine)), '-I', '-u', str(Path(__file__).with_name('role_worker.py').resolve()), engine],
        cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log) as proc:
        try:
            def line(speaker, level, text=TEXT):
                before = time.perf_counter()
                mood = 'caring' if text == REFERENCE else 'surprised'
                gain = expression_gain(dict(expressionLevel=level))
                direction = speech_lines([dict(text=text, emotion=mood, intensity=.55)], gain)[0][1]
                job = dict(speaker=speaker, text=text, direction=direction, style='natural', pace='normal',
                           amount=.55*gain, mood=mood)
                proc.stdin.write(json.dumps(job).encode()+b'\n')
                proc.stdin.flush()
                first, data = None, bytearray()
                for msg in proc.stdout:
                    if not msg.startswith(b'@'):
                        continue
                    part = json.loads(msg[1:])
                    if part.get('end'):
                        break
                    if part.get('error'):
                        raise RuntimeError(part['error'])
                    first = first or time.perf_counter()
                    data += base64.b64decode(part['pcm'], validate=True)
                if not first or not 24000 < len(data) < 48000 * 30:
                    raise RuntimeError('no valid speech output')
                samples = array.array('h', data)
                rms = math.sqrt(sum(x*x for x in samples)/len(samples))/32768
                if not .001 < rms < .65:
                    raise RuntimeError('signal level')
                name = 'reference' if text == REFERENCE else speaker+'-'+level
                wav = out / (name+'.wav')
                with wave.open(str(wav), 'wb') as dst:
                    dst.setparams((1, 2, 24000, 0, 'NONE', 'NONE'))
                    dst.writeframes(data)
                result = dict(name=name, first_ms=round(1000*(first-before)),
                              total_ms=round(1000*(time.perf_counter()-before)), rms=round(rms,4),
                              seconds=round(len(data)/48000,3))
                print(engine, result, flush=True)
                results.append(result)
                return wav

            for voice in SPEAKERS[engine][:2]:
                for level in ('subtle','expressive'):
                    line(voice, level)
            if engine=='qwen' and make_reference:
                wav = line('Serena', 'balanced', REFERENCE)
                path = ROOT/'reference.wav'
                if not path.exists():
                    with path.open('xb') as f:
                        f.write(wav.read_bytes())
            result = json.dumps(dict(engine=engine, device=device, results=results, elapsed=round(time.perf_counter()-started,2)),
                                indent=2, ensure_ascii=False)
            (out/'result.json').write_text(result, encoding='utf8')
            prepare_samples(engine,out)
            receipt = ROOT/'weights'/engine/'verified.json'
            tmp = receipt.with_suffix('.tmp')
            tmp.write_text(result, encoding='utf8')
            tmp.replace(receipt)
            if accelerate:
                (ROOT/'weights'/engine/'streaming.json').write_text(result, encoding='utf8')
        finally:
            if proc.poll() is None:
                proc.kill()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('engine', choices=list(SPEAKERS))
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--make-reference', action='store_true', help='Use only the generated Serena speech as a test reference')
    parser.add_argument('--accelerate', action='store_true', help='Verify and enable CUDA graphs on this machine')
    args = parser.parse_args()
    check(args.engine, args.out, args.make_reference, args.accelerate)
