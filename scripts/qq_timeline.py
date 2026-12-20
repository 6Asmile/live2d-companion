"""Single read-only, on-demand SMTC helper. Idle clients leave no process behind."""
import atexit
import json
import math
import os
from pathlib import Path
import subprocess
import threading
import time

_lock = threading.Lock()
_proc = None
_last = 0


def clean(data):
    state = data.get('state')
    if state not in ('playing', 'paused'):
        return {'state': state if state in ('missing', 'stopped') else 'unavailable'}
    fields = {key: data.get(key) for key in ('positionMs', 'durationMs', 'ageMs', 'rate')}
    if any(type(n) not in (int, float) or not math.isfinite(n) or n < 0 for n in fields.values()):
        return {'state': 'unavailable'}
    if fields['ageMs'] > 86400000 or fields['rate'] > 4:
        return {'state': 'unavailable'}
    return dict(state=state, **fields)


def _close():
    global _proc
    if _proc:
        _proc.kill()
        _proc.wait(timeout=2)
        _proc.stdin.close()
        _proc.stdout.close()
        _proc = None


def _expire(child):
    with _lock:
        if child is not _proc:
            return
        if time.monotonic() - _last >= 5:
            _close()
        else:
            _schedule(child)


def _schedule(child):
    timer = threading.Timer(6, _expire, (child,))
    timer.daemon = True
    timer.start()


def sample():
    global _proc, _last
    if os.name != 'nt':
        return {'state': 'unavailable'}
    with _lock:
        _last = time.monotonic()
        try:
            if _proc is None or _proc.poll() is not None:
                _close()
                exe = Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
                _proc = subprocess.Popen([str(exe), '-NoProfile', '-NonInteractive', '-File',
                                          str(Path(__file__).with_suffix('.ps1').resolve())],
                                         stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
                _schedule(_proc)
            timer = threading.Timer(4, _proc.kill)
            timer.daemon = True
            timer.start()
            try:
                _proc.stdin.write(b'sample\n')
                _proc.stdin.flush()
                return clean(json.loads(_proc.stdout.readline(1024)))
            finally:
                timer.cancel()
        except (ValueError, OSError, TypeError, AttributeError):
            _close()
            return {'state': 'unavailable'}


atexit.register(_close)
