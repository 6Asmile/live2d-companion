"""Local conversation and speech endpoints. Credentials never enter the viewer."""
import array
import secrets
import pi_bridge
import hmac
import base64
import http.client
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

from model_health import OPENAI, ServiceError, check_visible, http_failure, open_service, transport_failure
from companion_voice import capability, synthesize, voice_options, validate_voice, speech_preferences

ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = Path(os.environ.get('COMPANION_CONFIG', ROOT/'.local/config.json'))
CONFIG_LOCK = threading.RLock()
_SCOPE_SECRET = secrets.token_bytes(32)


def service_scope(cfg):
    identity = [cfg.get(k, '') for k in ('provider', 'baseUrl', 'apiKey', 'linkedKey')]
    return hmac.digest(_SCOPE_SECRET, json.dumps(identity).encode(), 'sha256').hex()


def scoped_config(handler):
    cfg = load_config()
    supplied = handler.headers.get('X-Daily-Scope')
    if supplied is not None or handler.headers.get('Origin') or handler.headers.get('Sec-Fetch-Site'):
        if not supplied or supplied != service_scope(cfg):
            raise ValueError('服务或密钥已更改，未发送内容。请保留草稿，刷新后重新确认。')
    return cfg

# Optional read-only full-body profile. Never write to the sibling deployment.
LINKED_PROFILE = None
TTS_LIMIT = threading.BoundedSemaphore(2)
GESTURE_NAMES = 'none|nod|tilt|wave|peace|heart|thumb|ok|point|present|promise|salute|cheer|hand_to_heart|open_arms|thinking|braid|smile|stretch|bow|sleeve|breath|hip|shift|step|tap|forward|heel|knee|walk|backstep|ankle|shoe'
GESTURES = set(GESTURE_NAMES.split('|'))
EMOTIONS = {'neutral', 'happy', 'caring', 'sad', 'curious', 'surprised', 'shy'}
SYSTEM = '''用自然的中文跟眼前的人聊天。从对方刚说的具体细节接话，听清转折、玩笑和改口。允许只回半句，别总是重复对方、讲道理或在结尾提问。
不要用客服口吻，不做固定自我介绍，不编造亲身经历或声称看到了用户。被问到身份时如实说明。
沿用上下文，尊重对方选用的语言。倾诉时先接住一个具体细节，一两句后留出回应空间。别急着概括整段、解释对方的感受或提建议。对方想要具体办法时再展开。语气和肢体随对方的情绪变化，别在难过时突然兴奋。没有执行结果，不能承诺已操作或记住偏好。
只输出 JSON：{"segments":[{"text":"自然的口语句子","emotion":"neutral|happy|caring|sad|curious|surprised|shy","gesture":"''' + GESTURE_NAMES + '''","intensity":0.5}]}。
最多 6 段。在最有交流感的一处重音配一个自然手势，情绪转折处分段、改变强度，留出安静的段落；赞许可 nod，好奇可 tilt。问候可 wave，解释可 present，道谢可 hand_to_heart，庆祝可 open_arms。不要每句话都做动作。如果对方明确请你演示动作，在第一段用相应的动作。比心 heart、比耶 peace、点赞 thumb、拢头发 braid、整理袖口 sleeve、原地走 walk、踮脚 heel、屈膝抬脚 knee、侧迈 step。
安慰时用 caring，不能兴高采烈；意外才用 surprised。不要把这些字段或动作指令念出来。'''


def load_config():
    with CONFIG_LOCK:
        local = json.loads(CONFIG_PATH.read_text(encoding='utf-8')) if CONFIG_PATH.is_file() else None
        if LINKED_PROFILE and (local is None or local.get('linkedKey')):
            try:
                source = json.loads(LINKED_PROFILE.read_text(encoding='utf-8'))
                if (source.get('provider')=='openai' and source.get('baseUrl')=='https://api.openai.com/v1'
                        and source.get('apiKey') and LINKED_PROFILE.resolve()!=CONFIG_PATH.resolve()):
                    if local is None:
                        local = {k:source[k] for k in ('provider','baseUrl','model')}
                        local.update(speechProvider='system',voiceId='',linkedKey=True)
                    if local['provider']==source['provider'] and local['baseUrl']==source['baseUrl']:
                        local['apiKey']=source['apiKey']
            except (OSError, ValueError, AttributeError, KeyError, TypeError):
                pass
        if local is not None:
            return local
    return {'provider': 'demo', 'baseUrl': 'https://api.openai.com/v1', 'model': '', 'apiKey': ''}


def validate_config(data, previous):
    provider = data.get('provider', 'demo')
    if not isinstance(provider, str) or provider not in {'demo', 'openai', 'gemini', 'ollama'}:
        raise ValueError('请选择支持的模型接口。')
    base = str(data.get('baseUrl', '')).strip().rstrip('/')
    if provider == 'gemini':
        base = 'https://generativelanguage.googleapis.com/v1beta'
    if provider == 'ollama' and not base:
        base = 'http://127.0.0.1:11434/v1'
    try:
        parsed = urllib.parse.urlparse(base)
        parsed.port  # Reject malformed port strings before constructing a request.
    except ValueError:
        raise ValueError('接口的主机或端口格式不正确。') from None
    if any(ord(c) <= 32 or ord(c) == 127 for c in base):
        raise ValueError('接口地址中不能包含空格或控制字符。')
    if provider != 'demo' and (parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment):
        raise ValueError('接口地址应为完整的 http(s) URL，不要在地址中填写密钥。')
    model = str(data.get('model', '')).strip()[:160]
    if provider != 'demo' and not model:
        raise ValueError('请填写接口实际提供的模型名称。')
    # A retained key may only be used with the same provider AND destination.
    same = provider == previous.get('provider') and base == previous.get('baseUrl')
    value = data.get('apiKey', '')
    if not isinstance(value, str):
        raise ValueError('密钥必须是文本。')
    key = value.strip()
    if not key and same and not data.get('clearKey'):
        key = previous.get('apiKey', '')
    if data.get('clearKey'):
        key = ''
    if not isinstance(key, str) or not re.fullmatch(r'[!-~]*', key):
        raise ValueError('密钥包含空格、换行或非英文符号，请重新粘贴。')
    if len(key) > 4096:
        raise ValueError('密钥过长。')
    if provider == 'gemini' and not key:
        raise ValueError('请填写 Gemini API Key。')
    if data.get('chatEngine') == 'pi' and provider == 'openai' and base == OPENAI and not pi_bridge.runtime():
        raise ValueError('Pi 需要 Node 22.19 以上和本地依赖，请先选择直接对话。')
    if provider != 'openai' or base != OPENAI:
        data = {**data, 'chatEngine':'direct'}
    return {'provider': provider, 'baseUrl': base, 'model': model, 'apiKey': key,
            **validate_voice(data, previous if same else {}, provider, base)}


def save_config(data, expected=None):
    with CONFIG_LOCK:
        if expected is not None and service_scope(load_config()) != expected:
            raise ValueError('设置已在其他窗口更改，请刷新后再保存。')
        return _save_config(data)


def _save_config(data):
    previous = load_config()
    config = validate_config(data, previous)
    disk = dict(config)
    if (previous.get('linkedKey') and not data.get('apiKey','').strip() and not data.get('clearKey')
            and config['provider']==previous['provider'] and config['baseUrl']==previous['baseUrl']
            and previous.get('apiKey')):
        disk['linkedKey'] = True
        disk['apiKey'] = ''
    _write_config(disk)
    if disk.get('linkedKey'):
        config['linkedKey'] = True
    return config


def save_voice_style(data, expected):
    if set(data) != {'liveStyle'} or data['liveStyle'] not in ('quiet', 'natural', 'lively'):
        raise ValueError('请只选择一项可用的通话风格。')
    with CONFIG_LOCK:
        current = load_config()
        if not expected or expected != service_scope(current):
            raise ValueError('连接已变更，请刷新后重新确认。')
        # A linked profile may supply a credential in memory only.
        disk = dict(current, liveStyle=data['liveStyle'])
        if current.get('linkedKey'):
            disk['apiKey'] = ''
        _write_config(disk)
    return {'ok': True, 'liveStyle': data['liveStyle']}


def _write_config(disk):
    with CONFIG_LOCK:
        CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd, tmp = tempfile.mkstemp(dir=CONFIG_PATH.parent)
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as f:
                if os.name == 'nt':
                    # Windows mode bits cannot express a private file. Protect
                    # the empty temporary file via OWNER RIGHTS before writing.
                    icacls = Path(os.environ['SystemRoot']) / 'System32' / 'icacls.exe'
                    subprocess.run([str(icacls), tmp, '/inheritance:r', '/grant:r',
                                    '*S-1-3-4:(F)'], check=True, capture_output=True,
                                   creationflags=subprocess.CREATE_NO_WINDOW)
                else:
                    os.fchmod(f.fileno(), 0o600)
                json.dump(disk, f, ensure_ascii=False)
            os.replace(tmp, CONFIG_PATH)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)


def public_config(config):
    return {k: config.get(k, '') for k in ('provider', 'baseUrl', 'model')} | {
        'scope': service_scope(config), 'piAvailable': bool(pi_bridge.runtime()), 'hasKey': bool(config.get('apiKey')), 'configured': config.get('provider') != 'demo',
        'systemSpeech': capability(), 'voices': voice_options(),
        **speech_preferences(config),
        'speechProvider': config.get('speechProvider', 'system'),
        'spokenReply': config.get('speechProvider') == 'realtime' and config.get('provider') == 'openai'
                       and config.get('baseUrl') == OPENAI and bool(config.get('apiKey')),
        'voiceId': config.get('voiceId', ''),
        'linkedKey': bool(config.get('linkedKey') and config.get('apiKey')),
    }


# Shared examples for Chinese draft, live captions and plain-text providers
# live in tests/voice-phrases.json. Never rewrite text shown or spoken.
AMBIGUOUS = re.compile(
    r'(?:没(?:有)?|并不是|不是)(?:不开心|不高兴|很难过|很伤心)'
    r'|(?:没(?:有)?|不算)(?:很|太|真)(?:高兴|开心|棒|好)'
    r'|(?:没(?:有)?|不是|不算)(?:什么|特别的)?好消息')
CONCERN = re.compile(
    r'不(?:是?(?:太|怎么|很))?(?:开心|高兴)|(?:没(?:有)?|未)(?:能)?(?:成功|通过|完成)'
    r'|难过|伤心|失落|委屈|累了|好累|很累|有点累|失败|压力')


def infer_emotion(text):
    text = AMBIGUOUS.sub('', text)
    if CONCERN.search(text):
        return 'caring'
    for pattern, emotion in [(r'陪着|抱抱|慢慢来|慢慢说|我在听|别担心', 'caring'), (r'谢谢|夸|可爱|脸红', 'shy'), (r'太好了|开心|很高兴|成功|恭喜|好消息|太棒', 'happy'), (r'竟然|真的吗|没想到|惊喜', 'surprised'), (r'为什么|怎么|好奇|[?？]', 'curious')]:
        if re.search(pattern, text):
            return emotion
    return 'neutral'


def normalize_reply(value):
    if isinstance(value, str):
        raw = re.sub(r'^```(?:json)?\s*|\s*```$', '', value.strip())
        # Some providers send conversational prose before the envelope.
        # Never pass the envelope itself to speech synthesis.
        marker = re.search(r'\{\s*"segments"\s*:', raw)
        if marker and not raw.startswith(('{','[')):
            raw = raw[marker.start():]
        try:
            value = json.loads(raw)
        except json.JSONDecodeError:
            # Preserve a plain-language provider reply; never read broken JSON aloud.
            if raw.startswith(('{', '[')) or re.search(r'"(?:segments|gesture|intensity)"\s*:',raw):
                raise ValueError('模型返回的动作数据不完整，请重试。')
            value = {'segments': [{'text': raw}]}
    if not isinstance(value, dict) or not isinstance(value.get('segments'), list):
        raise ValueError('模型回复格式不正确，请重试。')
    result = []
    full = []
    budget = 1800
    if len(value['segments']) > 512:
        raise ValueError('回复分段过多，请缩短问题。')
    for segment in value['segments']:
        if not isinstance(segment, dict) or not isinstance(segment.get('text'), str):
            continue
        text = segment['text'].strip()
        if not text:
            continue
        emotion = segment.get('emotion')
        if not isinstance(emotion, str) or emotion not in EMOTIONS:
            emotion = infer_emotion(text)
        try:
            intensity = float(segment.get('intensity', .5))
            if not math.isfinite(intensity):
                intensity = .5
        except (ValueError, TypeError, OverflowError):
            intensity = .5
        gesture = segment.get('gesture', 'none')
        full.append(text)
        gesture = gesture if isinstance(gesture, str) and gesture in GESTURES else 'none'
        strength = max(.15, min(.85, intensity))
        if (result and gesture == 'none' and result[-1]['gesture'] == 'none'
                and result[-1]['emotion'] == emotion and len(result[-1]['text'])+len(text) <= 350
                and len(text) <= budget and result[-1]['intensity'] == strength):
            result[-1]['text'] += text
            budget -= len(text)
            continue
        while text and budget and len(result) < 6:
            n = min(350, budget, len(text))
            if n < len(text):
                boundary = max(text.rfind(c, n//2, n) for c in '。！？；，、.?! ')
                if boundary >= 0:
                    n = boundary+1
            result.append({'text': text[:n], 'emotion': emotion, 'gesture': gesture, 'intensity': strength})
            text = text[n:]
            gesture = 'none'
            budget -= n
    if not result:
        raise ValueError('模型没有返回可显示的内容。')
    body = ''.join(full)
    if len(body) > 32000:
        raise ValueError('回复超过显示上限，请缩短问题。')
    return {'segments': result, 'text': body}


# Short direct requests work offline. Never interpret code or URLs as poses.
EXAMPLES = (
    (r'比个?心|送个?心', 'heart', '这颗心送给你。'),
    (r'点个?赞|竖起?大拇指', 'thumb', '给你一个大大的赞！'),
    (r'比个?[耶叶Vv]|剪刀手', 'peace', '三、二、一，耶！'),
    (r'拉[钩勾]', 'promise', '来，拉钩，说好了。'),
    (r'挥(?:挥|一?次|一下)?手|招招?手|打个?招呼', 'wave', '嗨，在这里！'),
    (r'敬个?礼', 'salute', '收到！'),
    (r'加加?油|打打?气', 'cheer', '加油，我给你鼓劲。'),
    (r'整理袖[口子]|捋袖[口子]', 'sleeve', '袖口有点歪，我理一下。'),
    (r'拢拢?头发|理理?头发', 'braid', '我把这缕头发捋到旁边。'),
    (r'伸个?懒腰', 'stretch', '一起伸个懒腰吧。'),
    (r'踮[一下起踮]*脚', 'heel', '我踮起脚让你看看。'),
    (r'抬抬?[腿脚]|屈膝', 'knee', '一只脚站稳，另一边轻轻抬起来。'),
    (r'原地[走踏]|走两步', 'walk', '一、二，一、二。'),
    (r'侧迈|往旁边[走迈]', 'step', '往旁边挪一步。'),
    (r'叉个?腰', 'hip', '这样站着，还挺精神的吧。'),
    (r'转转?脚踝|脚踝绕环', 'ankle', '脚踝慢慢转一圈，再转一圈。'),
    (r'退一步|后撤', 'backstep', '给你让一点位置。'),
    (r'鞠个?躬|欠身', 'bow', '谢谢你来看我。'),
    (r'做个?没问题|比个?没问题|没问题手势|^没问题[！!。]?$|比个?[oO][kK]', 'ok', '没问题！'),
    (r'指向一旁|指一下旁边|往旁边指', 'point', '看那边。'),
    (r'请看|做个?介绍手势|展示一下', 'present', '请看这里。'),
    (r'抚心|把手放在心口', 'hand_to_heart', '嗯，放在心上了。'),
    (r'展开双臂|张开双臂|张开手臂', 'open_arms', '给你一个大大的拥抱。'),
    (r'思考|想一想|想一会', 'thinking', '嗯，让我想想。'),
    (r'掩笑|捂嘴笑|偷笑', 'smile', '被你逗笑了。'),
    (r'深呼吸|深吸一口气', 'breath', '慢慢吸气，再慢慢呼出来。'),
    (r'换重心|换个重心|挪挪重心', 'shift', '换一边站一会儿。'),
    (r'脚尖轻点|点点脚尖|点脚尖', 'tap', '轻轻点两下，再来一下。'),
    (r'向前迈步|往前[走迈]|上前一步', 'forward', '我往前迈一步。'),
    (r'看[看一]*鞋尖|低头看鞋', 'shoe', '看看鞋尖有没有沾上灰。'),
)


def demo_reply(message):
    """Explicitly labeled choreography samples; these are not model responses."""
    original = message
    message = AMBIGUOUS.sub('', message)
    concerned = CONCERN.search(message)
    cue = next(((motion, text) for regex, motion, text in EXAMPLES if re.search(regex, message)), None)
    if cue and not concerned and len(original) <= 36 and not re.search(r'不要|不用|不想|别|不能|不会|请勿|怎么|不需要|不准|不许|禁止|不可以|停止', original):
        reply = normalize_reply({'segments': [{'text': cue[1], 'emotion': 'happy', 'gesture': cue[0], 'intensity': .65}]})
        return reply | {'mode': 'demo', 'requested': True}
    if concerned or '累' in message:
        rows = [('我在听。', 'caring', 'none'), ('愿意说说发生了什么吗？', 'caring', 'nod')]
    elif re.search(r'可爱|漂亮|喜欢你|夸', message):
        rows = [('谢谢你这么说，我有一点不好意思。', 'shy', 'hand_to_heart'), ('能让你开心，我也很高兴。', 'happy', 'nod')]
    elif re.search(r'成功|开心|很高兴|完成|好消息|通过', message):
        rows = [('太好了，替你开心！', 'happy', 'open_arms'), ('最让你有成就感的是哪一部分呢？', 'curious', 'tilt')]
    elif message != original:
        rows = [('嗯，想听你多说一点。', 'neutral', 'nod')]
    elif re.search(r'介绍|解释|讲讲|举个例|怎么做', message):
        rows = [('可以和我聊聊今天的事，也可以让我挥挥手、比个心。', 'happy', 'present'), ('想从哪里开始呢？', 'curious', 'tilt')]
    elif re.search(r'惊|竟然|没想到', message):
        rows = [('真的吗？这还真让人意外。', 'surprised', 'none'), ('后来怎么样了？', 'curious', 'tilt')]
    else:
        rows = [('你好，很高兴见到你。', 'happy', 'wave'), ('想聊聊今天发生的事吗？', 'curious', 'tilt')]
    reply = normalize_reply({'segments': [{'text': t, 'emotion': e, 'gesture': g, 'intensity': .6} for t, e, g in rows]})
    return reply | {'mode': 'demo'}


def mark_request(reply, text):
    if len(text) <= 48 and not re.search(r'不要|不必|不想|不用|禁止|别|停止|不许|没有|不需要|怎么', text):
        for pattern, gesture, _ in EXAMPLES:
            if re.search(pattern, text) and reply['segments'][0]['gesture'] == gesture:
                reply['requested'] = True
                break
    return reply


def model_reply(config, history, message):
    if config['provider'] == 'demo':
        return demo_reply(message)
    official = config['provider'] == 'openai' and config['baseUrl'] == OPENAI
    if official and not config.get('apiKey'):
        raise ServiceError('未读到官方密钥。请检查原版配置，或在“连接模型”中重新关联。', 'missing_key')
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
        # Short spoken replies use the model's low-latency chat mode.
        # Leave alternative endpoints and other models' contracts alone.
        if official and config['model'] == 'gpt-6-luna':
            payload['reasoning_effort'] = 'none'
    request = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method='POST')
    try:
        with open_service(request, timeout=50) as response:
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
        raise http_failure(error) from None
    except (OSError, http.client.HTTPException) as error:
        raise transport_failure(error) from None
    except (KeyError, IndexError, TypeError, AttributeError, UnicodeError, json.JSONDecodeError):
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
            handler_scope = self.headers.get('X-Daily-Scope')
            if self.path == '/api/voice-style':
                try:
                    result = save_voice_style(data, handler_scope)
                except OSError:
                    self.api_json({'error':'通话风格未能保存，请检查本机设置目录。','kind':'save_failed'},500)
                    return
                self.api_json(result)
                return
            if self.path == '/api/scene-receipt':
                try:
                    accepted = pi_bridge.receive(data, service_scope(scoped_config(self)))
                except ValueError:
                    accepted = False
                if not accepted:
                    self.api_json({'ok':False,'kind':'stale','error':'本次操作的回执已失效。'},409)
                else:
                    self.api_json({'ok':True})
                return
            if self.path == '/api/config':
                self.api_json(public_config(save_config(data, handler_scope)));return
            if self.path == '/api/model-check':
                self.api_json(check_visible(validate_config(data, load_config())));return
            if self.path == '/api/model-test':
                if data.get('confirm') is not True:
                    raise ValueError('请先确认发送测试消息。')
                config = validate_config(data, load_config())
                if config['provider'] == 'demo':
                    raise ValueError('请先选择对话模型。')
                reply = model_reply(config, [], '你好，请只说一句简短的中文问候。')
                if (reply.get('mode') != 'model' or not reply.get('segments') or
                        not re.search(r'[\u3400-\u9fff]', reply.get('text', ''))):
                    raise ValueError('模型返回了数据，但没有按要求给出中文问候。请检查对话模型。')
                self.api_json({'state': 'answered', 'detail': '已收到模型回复。', 'preview': reply['text'][:70]});return
            if self.path == '/api/voice-preview':
                # Audition only a local voice. Never inherit a possibly paid
                # provider, destination or credential from the stored config.
                voice_id = data.get('voiceId', '')
                if voice_id and voice_id not in voice_options()['system']:
                    raise ValueError('此本机音色不可用，请重新选择。')
                voice = {'speechProvider': 'system', 'voiceId': voice_id}
                self.api_json(synthesize('你好，很高兴见到你。今天过得怎么样？', voice, system_speech))
                return
            text = data.get('text', '')
            if not isinstance(text, str) or not text.strip() or len(text) > 2000:
                raise ValueError('请输入 1–2000 字的内容。')
            if self.path == '/api/chat':
                history = data.get('history', [])
                if not isinstance(history, list):
                    raise ValueError('对话记录格式不正确。')
                reply = model_reply(scoped_config(self), history, text.strip())
                self.api_json(mark_request(reply, text));return
            if self.path == '/api/tts':
                if len(text) > 350:
                    raise ValueError('每段语音最多 350 字。')
                self.api_json(synthesize(text, scoped_config(self), system_speech));return
            self.api_json({'error': '接口不存在。'}, 404)
        except ServiceError as error:
            self.api_json(error.response(), 400)
        except (UnicodeError, json.JSONDecodeError):
            self.api_json({'error': '请求格式或编码不正确。'}, 400)
        except ValueError as error:
            self.api_json({'error': str(error)}, 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
