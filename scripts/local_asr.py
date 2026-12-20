"""Optional, loopback-only Windows or Paraformer dictation. No cloud fallback or audio files."""
import functools
import importlib.util
import subprocess
import sys
import os
from pathlib import Path
import threading

RATE = 16000
LIMIT = 61 * RATE * 2
_lock = threading.Lock()
_loaded = None


def files():
    root = Path(os.environ.get('DAILY_ASR_DIR') or Path(__file__).resolve().parents[1] / '.local' / 'asr')
    return next((root / name for name in ('model.int8.onnx', 'model.onnx')
                 if (root / name).is_file()), None), root / 'tokens.txt'


def windows_decode(raw=None):
    shell = Path(os.environ.get('SystemRoot', r'C:\Windows')) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    args = [str(shell), '-NoProfile', '-NonInteractive', '-File', str(Path(__file__).with_name('recognize_pcm.ps1'))]
    if raw is None:
        args.append('-Probe')
    return subprocess.run(args, input=raw or b'', check=True, capture_output=True,
                          creationflags=subprocess.CREATE_NO_WINDOW, timeout=6 if raw is None else 35
                          ).stdout.decode('utf8').strip()


@functools.lru_cache(maxsize=1)
def has_windows_speech():
    if sys.platform != 'win32':
        return False
    try:
        windows_decode()
        return True
    except (OSError, subprocess.SubprocessError):
        return False


def local_status():
    model, vocab = files()
    if not model or not vocab.is_file():
        if has_windows_speech():
            return dict(ready=True, engine='windows', message='使用 Windows 本机中文听写。')
        return dict(ready=False, message='请先安装中文语音识别或本机转写模型，详见使用说明。')
    if importlib.util.find_spec('sherpa_onnx') is None or importlib.util.find_spec('numpy') is None:
        return dict(ready=False, message='请在启动服务的 Python 环境中安装 sherpa-onnx 和 numpy。')
    return dict(ready=True, engine='paraformer', message='本机 Paraformer 已就绪，首次使用需要加载模型。')


def decode(raw):
    global _loaded
    import sherpa_onnx
    import numpy as np
    model, vocab = files()
    if not model:
        raise ValueError('Missing model')
    key = (model, vocab, model.stat().st_mtime_ns, vocab.stat().st_mtime_ns)
    if not _loaded or _loaded[0] != key:
        engine = sherpa_onnx.OfflineRecognizer.from_paraformer(
            paraformer=str(model), tokens=str(vocab), num_threads=2,
            sample_rate=RATE, feature_dim=80, decoding_method='greedy_search')
        _loaded = key, engine
    recognizer = _loaded[1]
    stream = recognizer.create_stream()
    samples = np.frombuffer(raw, dtype='<i2').astype('float32') / 32768.0
    stream.accept_waveform(RATE, samples)
    recognizer.decode_stream(stream)
    return stream.result.text.strip()


def handle_local_asr(handler):
    send, h = handler.api_json, handler.headers
    if (not handler.api_allowed() or h.get('Sec-Fetch-Site') in {'cross-site', 'same-site'}
            or h.get('X-Studio-Voice') != 'local'):
        return send({'error': '仅本机确认过的录音可转写。'}, 403)
    if h.get('Content-Type') != 'audio/pcm' or h.get('Transfer-Encoding'):
        return send({'error': '请使用 16 kHz 单声道 PCM。'}, 415)
    try:
        size = int(h.get('Content-Length', ''))
    except ValueError:
        size = 0
    if not 0 < size <= LIMIT or size % 2:
        return send({'error': '请录制不超过一分钟的语音。'}, 413)
    status = local_status()
    if not status['ready']:
        return send({'error': status['message']}, 503)
    raw = handler.rfile.read(size)
    if len(raw) != size:
        return send({'error': '录音数据不完整。'}, 400)
    if not _lock.acquire(blocking=False):
        return send({'error': '本机正在转写，请稍后重试。'}, 409)
    try:
        text = windows_decode(raw) if status.get('engine') == 'windows' else decode(raw)
    except Exception:
        return send({'error': '本机转写失败，请检查本机识别器或模型文件。'}, 503)
    finally:
        _lock.release()
    return send({'text': text})
