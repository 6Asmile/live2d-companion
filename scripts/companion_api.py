"""Local conversation and speech endpoints. Credentials never enter the viewer."""
import array
import base64
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
import wave

ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = Path(os.environ.get('COMPANION_CONFIG', ROOT/'.local/config.json'))
CONFIG_LOCK = threading.Lock()
TTS_LIMIT = threading.BoundedSemaphore(2)
EMOTIONS = {'neutral', 'happy', 'caring', 'sad', 'curious', 'surprised', 'shy'}
SYSTEM = '''你是一个温柔、自然、有边界的中文数字人伙伴。先认真回应用户，避免机械附和，不自称真人。
通常回复 1-3 句，除非用户要求详细；沿用对话上下文。每句话的情绪来自当前回复的含义。
只输出 JSON：{"segments":[{"text":"自然的口语句子","emotion":"neutral|happy|caring|sad|curious|surprised|shy","gesture":"none|nod|tilt","intensity":0.5}]}。
最多 6 段。多数段落 gesture 为 none；赞许可 nod，好奇可 tilt；不要每句话都做动作。
安慰时用 caring，不能兴高采烈；意外才用 surprised。不要把这些字段或动作指令念出来。'''


def load_config():
    with CONFIG_LOCK:
        if CONFIG_PATH.exists():
            return json.loads(CONFIG_PATH.read_text())
    return {'provider': 'demo', 'baseUrl': 'https://api.openai.com/v1', 'model': '', 'apiKey': ''}


def validate_config(data, previous):
    provider = data.get('provider', 'demo')
    if provider not in {'demo', 'openai', 'gemini', 'ollama'}:
        raise ValueError('请选择支持的模型接口。')
    base = str(data.get('baseUrl', '')).strip().rstrip('/')
    if provider == 'gemini':
        base = 'https://generativelanguage.googleapis.com/v1beta'
    if provider == 'ollama' and not base:
        base = 'http://127.0.0.1:11434/v1'
    parsed = urllib.parse.urlparse(base)
    if provider != 'demo' and (parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment):
        raise ValueError('接口地址应为完整的 http(s) URL，不要在地址中填写密钥。')
    model = str(data.get('model', '')).strip()[:160]
    if provider != 'demo' and not model:
        raise ValueError('请填写接口实际提供的模型名称。')
    # A retained key may only be used with the same provider AND destination.
    same = provider == previous.get('provider') and base == previous.get('baseUrl')
    key = str(data.get('apiKey', '')).strip()
    if not key and same and not data.get('clearKey'):
        key = previous.get('apiKey', '')
    if data.get('clearKey'):
        key = ''
    if len(key) > 4096:
        raise ValueError('密钥过长。')
    if provider == 'gemini' and not key:
        raise ValueError('请填写 Gemini API Key。')
    return {'provider': provider, 'baseUrl': base, 'model': model, 'apiKey': key}


def save_config(data):
    config = validate_config(data, load_config())
    with CONFIG_LOCK:
        CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd, tmp = tempfile.mkstemp(dir=CONFIG_PATH.parent)
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, 'w') as f:
                json.dump(config, f, ensure_ascii=False)
            os.replace(tmp, CONFIG_PATH)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
    return config


def public_config(config):
    return {k: v for k, v in config.items() if k != 'apiKey'} | {
        'hasKey': bool(config.get('apiKey')), 'configured': config.get('provider') != 'demo',
        'systemSpeech': sys.platform == 'darwin' and bool(shutil.which('say') and shutil.which('afconvert')),
    }


def infer_emotion(text):
    for pattern, emotion in [(r'难过|伤心|失落|累了|陪着|抱抱|慢慢来', 'caring'), (r'谢谢|夸|可爱|脸红', 'shy'), (r'太好了|开心|成功|恭喜|好消息|太棒', 'happy'), (r'竟然|真的吗|没想到|惊喜', 'surprised'), (r'为什么|怎么|好奇|[?？]', 'curious')]:
        if re.search(pattern, text):
            return emotion
    return 'neutral'


def normalize_reply(value):
    if isinstance(value, str):
        raw = re.sub(r'^```(?:json)?\s*|\s*```$', '', value.strip())
        try:
            value = json.loads(raw)
        except json.JSONDecodeError:
            # Preserve a plain-language provider reply; never read broken JSON aloud.
            if raw.startswith(('{', '[')):
                raise ValueError('模型返回的动作数据不完整，请重试。')
            value = {'segments': [{'text': t} for t in re.findall(r'[^。！？!?\n]+[。！？!?]?', raw) if t.strip()]}
    if not isinstance(value, dict) or not isinstance(value.get('segments'), list):
        raise ValueError('模型回复格式不正确，请重试。')
    result = []
    budget = 1800
    for segment in value['segments'][:6]:
        if not isinstance(segment, dict) or not isinstance(segment.get('text'), str):
            continue
        text = segment['text'].strip()[:min(350, budget)]
        if not text:
            continue
        emotion = segment.get('emotion')
        if emotion not in EMOTIONS:
            emotion = infer_emotion(text)
        try:
            intensity = float(segment.get('intensity', .5))
            if not math.isfinite(intensity):
                intensity = .5
        except (ValueError, TypeError):
            intensity = .5
        gesture = segment.get('gesture', 'none')
        result.append({'text': text, 'emotion': emotion, 'gesture': gesture if gesture in {'none', 'nod', 'tilt'} else 'none', 'intensity': max(.15, min(.85, intensity))})
        budget -= len(text)
        if budget <= 0:
            break
    if not result:
        raise ValueError('模型没有返回可显示的内容。')
    return {'segments': result, 'text': ''.join(s['text'] for s in result)}


def demo_reply(message):
    """Explicitly labeled choreography samples; these are not model responses."""
    if re.search(r'累|难过|伤心|不开心|失败|压力', message):
        rows = [('听起来今天真的很累。', 'caring', 'none'), ('先缓一缓吧，我陪你慢慢说。', 'caring', 'nod')]
    elif re.search(r'可爱|漂亮|喜欢你|夸', message):
        rows = [('谢谢你这么说，我有一点不好意思。', 'shy', 'none'), ('能让你开心，我也很高兴。', 'happy', 'nod')]
    elif re.search(r'成功|开心|完成|好消息|通过', message):
        rows = [('太好了，替你开心！', 'happy', 'nod'), ('最让你有成就感的是哪一部分呢？', 'curious', 'tilt')]
    elif re.search(r'惊|竟然|没想到', message):
        rows = [('真的吗？这还真让人意外。', 'surprised', 'none'), ('后来怎么样了？', 'curious', 'tilt')]
    else:
        rows = [('你好，很高兴见到你。', 'happy', 'nod'), ('想聊聊今天发生的事吗？', 'curious', 'tilt')]
    reply = normalize_reply({'segments': [{'text': t, 'emotion': e, 'gesture': g, 'intensity': .6} for t, e, g in rows]})
    return reply | {'mode': 'demo'}


def model_reply(config, history, message):
    if config['provider'] == 'demo':
        return demo_reply(message)
    messages = [{'role': 'system', 'content': SYSTEM}]
    for item in history[-12:]:
        if isinstance(item, dict) and item.get('role') in {'user', 'assistant'} and isinstance(item.get('content'), str):
            messages.append({'role': item['role'], 'content': item['content'][:2000]})
    messages.append({'role': 'user', 'content': message})
    headers = {'Content-Type': 'application/json', 'Accept': 'application/json'}
    if config['provider'] == 'gemini':
        url = f"{config['baseUrl']}/models/{urllib.parse.quote(config['model'], safe='')}:generateContent"
        headers['x-goog-api-key'] = config['apiKey']
        payload = {'systemInstruction': {'parts': [{'text': SYSTEM}]}, 'contents': [{'role': 'model' if m['role'] == 'assistant' else 'user', 'parts': [{'text': m['content']}]} for m in messages[1:]], 'generationConfig': {'responseMimeType': 'application/json'}}
    else:
        url = config['baseUrl']+'/chat/completions'
        if config.get('apiKey'):
            headers['Authorization'] = 'Bearer '+config['apiKey']
        payload = {'model': config['model'], 'messages': messages, 'stream': False}
    request = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=50) as response:
            body = response.read(2_000_001)
        if len(body) > 2_000_000:
            raise ValueError('模型回复过大，请缩短问题。')
        data = json.loads(body)
        if config['provider'] == 'gemini':
            content = ''.join(p.get('text', '') for p in data['candidates'][0]['content']['parts'] if not p.get('thought'))
        else:
            content = data['choices'][0]['message']['content']
        return normalize_reply(content) | {'mode': 'model'}
    except urllib.error.HTTPError as error:
        raise ValueError(f'模型服务返回 HTTP {error.code}，请检查接口地址、模型名称和密钥。') from None
    except (urllib.error.URLError, TimeoutError):
        raise ValueError('暂时无法连接模型服务，请检查网络和接口地址后重试。') from None
    except (KeyError, IndexError, TypeError, json.JSONDecodeError):
        raise ValueError('模型服务没有返回可用的回复，请检查接口是否兼容。') from None


def system_speech(text):
    if sys.platform != 'darwin' or not shutil.which('say') or not shutil.which('afconvert'):
        raise ValueError('系统语音不可用，请使用浏览器语音。')
    if not TTS_LIMIT.acquire(timeout=1):
        raise ValueError('语音正在准备中，请稍后重试。')
    try:
        with tempfile.TemporaryDirectory(prefix='companion-speech-') as tmp:
            p = Path(tmp);(p/'text.txt').write_text(text)
            voice = 'Tingting' if re.search(r'[\u3400-\u9fff]', text) else 'Samantha'
            subprocess.run(['say', '-v', voice, '-r', '185', '-o', str(p/'voice.aiff'), '-f', str(p/'text.txt')], check=True, capture_output=True, timeout=25)
            subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16', str(p/'voice.aiff'), str(p/'voice.wav')], check=True, capture_output=True, timeout=10)
            with wave.open(str(p/'voice.wav')) as wav:
                rate = wav.getframerate();channels = wav.getnchannels();n = wav.getnframes();samples = array.array('h', wav.readframes(n))
            if n == 0:
                raise ValueError('系统语音没有生成音频，请使用浏览器语音。')
            if sys.byteorder != 'little':
                samples.byteswap()
            step = max(1, round(rate/50))*channels
            rms = [math.sqrt(sum(v*v for v in samples[i:i+step])/max(1, len(samples[i:i+step]))) for i in range(0, len(samples), step)]
            scale = max(100, sorted(rms)[int(len(rms)*.94)] if rms else 100)
            envelope = [round(max(0, min(1, (v/scale-.035)*1.15)), 4) for v in rms]
            return {'audio': base64.b64encode((p/'voice.wav').read_bytes()).decode(), 'mime': 'audio/wav', 'duration': n/rate, 'rate': 50, 'frames': envelope}
    except (subprocess.SubprocessError, OSError, wave.Error):
        raise ValueError('系统语音生成失败，可以改用浏览器语音。') from None
    finally:
        TTS_LIMIT.release()


class CompanionAPI:
    def api_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status);self.send_header('Content-Type', 'application/json; charset=utf-8');self.send_header('Content-Length', str(len(body)));self.end_headers();self.wfile.write(body)

    def api_allowed(self):
        expected = {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}
        origin = self.headers.get('Origin')
        return self.headers.get('Host') in expected and (not origin or origin in {'http://'+x for x in expected})

    def do_POST(self):
        if not self.path.startswith('/api/'):
            self.api_json({'error': '接口不存在。'}, 404);return
        if not self.api_allowed():
            self.api_json({'error': '只接受本机同源请求。'}, 403);return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if size < 1 or size > 65536:
                self.api_json({'error': '请求过大或为空。'}, 413);return
            if self.headers.get_content_type() != 'application/json':
                self.api_json({'error': '需要 JSON 请求。'}, 415);return
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError('请求格式不正确。')
            if self.path == '/api/config':
                self.api_json(public_config(save_config(data)));return
            text = data.get('text', '')
            if not isinstance(text, str) or not text.strip() or len(text) > 2000:
                raise ValueError('请输入 1–2000 字的内容。')
            if self.path == '/api/chat':
                history = data.get('history', [])
                if not isinstance(history, list):
                    raise ValueError('对话记录格式不正确。')
                self.api_json(model_reply(load_config(), history, text.strip()));return
            if self.path == '/api/tts':
                if len(text) > 350:
                    raise ValueError('每段语音最多 350 字。')
                self.api_json(system_speech(text));return
            self.api_json({'error': '接口不存在。'}, 404)
        except (ValueError, json.JSONDecodeError) as error:
            self.api_json({'error': str(error)}, 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
