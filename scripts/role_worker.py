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
    device = (root/'device.txt').read_text('ascii').strip() if (root/'device.txt').exists() else 'cpu'
    if device != 'cuda':
        os.environ['CUDA_VISIBLE_DEVICES']='-1'
    import torch
    import soundfile as sf
    torch.set_num_threads(min(4, os.cpu_count() or 2))
    gpu = device == 'cuda' and torch.cuda.is_available()
    folder = str(root / 'weights' / engine)
    ref = str(root / 'reference.wav')
    if engine == 'qwen' and gpu and (os.environ.get('DAILY_QWEN_GRAPH') == '1'
                             or (Path(folder)/'streaming.json').is_file()):
        # Same CustomVoice weights, with a static KV cache and CUDA graphs.
        from faster_qwen3_tts import FasterQwen3TTS
        tts = FasterQwen3TTS.from_pretrained(folder, device='cuda', dtype=torch.bfloat16,
                                           attn_implementation='sdpa', local_files_only=True,
                                           max_seq_len=2048)

        def synth(job, direction):
            for samples, rate, _ in tts.generate_custom_voice_streaming(
                text=job['text'], speaker=job['speaker'], language='Auto', instruct=direction,
                max_new_tokens=min(1220, max(96,len(job['text'])*9+60)), chunk_size=6):
                yield samples, rate
    elif engine == 'qwen':
        from qwen_tts import Qwen3TTSModel
        tts = Qwen3TTSModel.from_pretrained(
            folder, device_map='cuda:0' if gpu else 'cpu', dtype=torch.float16,
            attn_implementation='sdpa', local_files_only=True)

        if not gpu:
            # Convert one block at a time. Avoid keeping a full 32-bit copy of
            # the 1.7B model while packing the CPU linear weights.
            for stack in (tts.model.talker.model, tts.model.talker.code_predictor.model):
                for block in stack.layers:
                    torch.ao.quantization.quantize_dynamic(
                        block.float(), {torch.nn.Linear}, dtype=torch.qint8, inplace=True)
            tts.model.float()
            codec=tts.model.speech_tokenizer.model
            codec.encoder=None
            codec.float()

        def synth(job, direction):
            with torch.inference_mode():
                wavs, rate = tts.generate_custom_voice(
                    text=job['text'], language='Auto', speaker=job['speaker'], instruct=direction,
                    max_new_tokens=min(1220, max(96, len(job['text'])*9+60)))
            yield wavs[0], rate
    elif engine == 'cosy':
        sys.path[:0] = [str(root/'CosyVoice'), str(root/'CosyVoice/third_party/Matcha-TTS')]
        from cosyvoice.cli import cosyvoice
        # The training sections of the upstream YAML import PyWorld and
        # parquet readers, neither is used by the inference graph.
        from io import StringIO
        loader = cosyvoice.load_hyperpyyaml
        def inference_yaml(stream, **kwargs):
            data = stream.read()
            text = (data[:data.index('\nmel_spec_transform1:')]
                    + data[data.index('\nget_tokenizer:'):data.index('\ntokenize:')]
                    + data[data.index('\nfeat_extractor:'):data.index('\ncompute_fbank:')])
            return loader(StringIO(text), **kwargs)
        cosyvoice.load_hyperpyyaml = inference_yaml
        try:
            tts = cosyvoice.AutoModel(model_dir=folder, fp16=gpu)
        finally:
            cosyvoice.load_hyperpyyaml = loader

        def synth(job, direction):
            prompt = 'You are a helpful assistant. '+direction+'<|endofprompt|>'
            for block in tts.inference_instruct2(job['text'], prompt, ref, stream=gpu, text_frontend=False):
                yield block['tts_speech'].detach().float().cpu().numpy().reshape(-1), tts.sample_rate
    elif engine == 'index':
        sys.path.insert(0, str(root/'Index'))
        os.chdir(root/'Index')
        from indextts import infer_v2
        if not gpu:
            # Keep only one copy of the large GPT checkpoint in this process.
            # The regular loader first allocates a whole random model.
            from accelerate import init_empty_weights
            model_cls = infer_v2.UnifiedVoice
            def without_random_weights(**options):
                with init_empty_weights():
                    return model_cls(**options)

            def assign_checkpoint(model, path):
                state = torch.load(path, map_location='cpu', weights_only=True, mmap=True)
                model.load_state_dict(state.get('model',state), strict=False, assign=True)
                if any(p.is_meta for p in model.parameters()):
                    raise RuntimeError('Incomplete IndexTTS2 checkpoint')
            infer_v2.UnifiedVoice = without_random_weights
            infer_v2.load_checkpoint = assign_checkpoint
        tts = infer_v2.IndexTTS2(cfg_path=str(Path(folder)/'config.yaml'), model_dir=folder,
                                 device='cuda:0' if gpu else 'cpu', use_fp16=gpu, use_cuda_kernel=False,
                                 use_deepspeed=False, use_qwen_emo=False)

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
