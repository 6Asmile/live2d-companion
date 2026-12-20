"""Isolated stdin worker. Use each engine's own virtual environment.

Model files, the local reference and verification receipts stay outside the app.
Each process loads just one model and never receives conversation history.
"""
import base64
import json
import os
from pathlib import Path
import sys
import tempfile

root = Path.cwd()
out = sys.stdout
sys.stdout = sys.stderr
styles = {'natural': '', 'soft': '轻声、放松地说。', 'bright': '轻快明亮地说。', 'calm': '语调低缓平稳。'}
paces = {'normal': '', 'slow': '语速略慢。', 'quick': '语速略快。'}
vectors = {'happy': 0, 'sad': 2, 'surprised': 6, 'shy': 5, 'curious': 6, 'caring': 7, 'neutral': 7}


def reply(**data):
    print('@'+json.dumps(data), file=out, flush=True)


def load(engine):
    import torch
    import soundfile as sf
    torch.set_num_threads(min(4, os.cpu_count() or 2))
    gpu = torch.cuda.is_available()
    folder = str(root / 'weights' / engine)
    ref = str(root / 'reference.wav')
    if engine == 'qwen':
        from qwen_tts import Qwen3TTSModel
        tts = Qwen3TTSModel.from_pretrained(
            folder, device_map='cuda:0' if gpu else 'cpu', dtype=torch.float16 if gpu else torch.float32,
            attn_implementation='sdpa', local_files_only=True)

        def synth(job, direction):
            with torch.inference_mode():
                wavs, rate = tts.generate_custom_voice(
                    text=job['text'], language='Auto', speaker=job['speaker'], instruct=direction,
                    max_new_tokens=min(1220, max(96, len(job['text'])*9+60)))
            yield wavs[0], rate
    elif engine == 'cosy':
        sys.path[:0] = [str(root/'CosyVoice'), str(root/'CosyVoice/third_party/Matcha-TTS')]
        from cosyvoice.cli.cosyvoice import AutoModel
        tts = AutoModel(model_dir=folder, fp16=gpu)

        def synth(job, direction):
            prompt = 'You are a helpful assistant. '+direction+'<|endofprompt|>'
            for block in tts.inference_instruct2(job['text'], prompt, ref, stream=True, text_frontend=False):
                yield block['tts_speech'].detach().float().cpu().numpy().reshape(-1), tts.sample_rate
    elif engine == 'index':
        sys.path.insert(0, str(root/'Index'))
        os.chdir(root/'Index')
        from indextts.infer_v2 import IndexTTS2
        tts = IndexTTS2(cfg_path=str(Path(folder)/'config.yaml'), model_dir=folder,
                        use_fp16=gpu, use_cuda_kernel=False, use_deepspeed=False, use_qwen_emo=False)

        def synth(job, direction):
            level = job['amount']
            slot = vectors.get(job.get('mood'), 7)
            weights = [0.0]*8
            weights[slot] = level * (.5 if job.get('mood') in ('shy', 'curious') else 1)
            with tempfile.TemporaryDirectory(dir=root/'tmp') as d:
                path = str(Path(d)/'line.wav')
                tts.infer(spk_audio_prompt=ref, text=job['text'], output_path=path,
                          emo_vector=weights, use_random=False, verbose=False)
                yield sf.read(path, dtype='float32')
    else:
        raise ValueError(engine)
    return synth


def main(engine):
    import numpy as np
    from scipy.signal import resample_poly
    from math import gcd
    synth = load(engine)
    for raw in sys.stdin.buffer:
        try:
            job = json.loads(raw)
            direction = styles[job['style']]+paces[job['pace']]+job['direction']
            for wave, rate in synth(job, direction):
                wave = np.asarray(wave, dtype='float32')
                if wave.ndim == 2:
                    wave = wave.mean(axis=1)
                if wave.ndim != 1 or not np.all(np.isfinite(wave)):
                    raise ValueError('malformed audio')
                if rate != 24000:
                    factor = gcd(rate, 24000)
                    wave = resample_poly(wave, 24000//factor, rate//factor)
                raw_pcm = (wave.clip(-1, 1)*32767).astype('<i2').tobytes()
                for start in range(0, len(raw_pcm), 9600):
                    reply(pcm=base64.b64encode(raw_pcm[start:start+9600]).decode())
            reply(end=True)
        except Exception as exc:
            reply(error=type(exc).__name__)
            raise


if __name__ == '__main__':
    main(sys.argv[1])
