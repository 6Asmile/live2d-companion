"""Local provider diagnostics. Model probes never submit prompts or follow redirects."""
import difflib
import http.client
import json
import socket
import ssl
import re
import urllib.error
import urllib.parse
import urllib.request

OPENAI = 'https://api.openai.com/v1'
MODEL_RE = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}\Z')
QUOTA = {'insufficient_quota', 'billing_hard_limit_reached', 'credit_balance_exhausted',
         'organization_spend_limit_exceeded', 'project_spend_limit_exceeded', 'api_key_spend_limit_exceeded'}


class ServiceError(ValueError):
    def __init__(self, message, kind, status=None, request_id=None):
        super().__init__(message)
        self.kind, self.status = kind, status
        self.request_id = request_id if re.fullmatch(r'req_[a-zA-Z0-9_-]{4,80}', request_id or '') else None

    def response(self):
        return {k: v for k, v in {'error': str(self), 'kind': self.kind, 'upstreamStatus': self.status,
                                   'requestId': self.request_id}.items() if v is not None}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def open_service(request, timeout):
    return urllib.request.build_opener(_NoRedirect()).open(request, timeout=timeout)


def transport_failure(exc):
    """Map Python and Windows transport errors to a small, safe vocabulary.

    Never include an exception message, URL, proxy, token or provider body.
    A dropped POST may already have been consumed upstream. The user, not
    the transport, decides whether to send it again.
    """
    err = exc.reason if isinstance(exc, urllib.error.URLError) else exc
    code = getattr(err, 'winerror', None) or getattr(err, 'errno', None)
    if isinstance(err, socket.gaierror) or code in (11001, 11002, 11004):
        kind, msg = 'dns', '无法解析服务或代理的域名。请检查网络、DNS 和代理地址。'
    elif isinstance(err, ssl.SSLCertVerificationError):
        kind, msg = 'certificate', '无法验证服务证书。请检查系统时间和 HTTPS 代理的证书设置。'
    elif isinstance(err, ssl.SSLError):
        kind, msg = 'tls', '安全连接中断。请检查 HTTPS 代理或切换网络后重试。'
    elif isinstance(err, TimeoutError) or code in (10060, 110):
        kind, msg = 'timeout', '等待服务响应超时。请检查网络或稍后再试。'
    elif str(err).startswith('Tunnel connection failed') or code == 407:
        kind, msg = 'proxy', '代理无法建立连接。请检查系统代理的端口和登录状态。'
    elif isinstance(err, ConnectionRefusedError) or code in (10061, 111, 61):
        kind, msg = 'refused', '连接被拒绝。请确认模型服务或系统代理正在运行，并检查端口。'
    elif isinstance(err, (ConnectionError, http.client.IncompleteRead, http.client.BadStatusLine)) or code in (10053, 10054, 54, 104):
        kind, msg = 'disconnected', '连接中途断开，回复未收完整。请检查网络或代理后重试。'
    elif code in (10051, 10065, 101, 113):
        kind, msg = 'unreachable', '网络无法到达服务，请检查网络或代理。'
    else:
        kind, msg = 'network', '无法连接服务，请检查网络、代理或接口地址。'
    return ServiceError(msg, kind)


def classify(status, code, request_id=None):
    if status == 401:
        kind, detail = 'auth', '密钥无效或组织限制了访问。请检查密钥和项目。'
    elif status == 403:
        kind, detail = 'forbidden', '当前项目没有访问权限，或服务在当前地区不可用。'
    elif status == 404 and code == 'model_not_found':
        kind, detail = 'model_not_found', '模型名称不存在或无权限。请在“连接模型”中核对可用名称。'
    elif status == 404:
        kind, detail = 'endpoint', '找不到接口。检查地址是否多写了 /v1 或 /chat/completions。'
    elif status == 407:
        kind, detail = 'proxy', '代理要求登录。请检查代理设置。'
    elif status in (408, 504):
        kind, detail = 'timeout', '服务响应超时，请稍后重试。'
    elif status == 429 and code in QUOTA:
        kind = 'quota'
        detail = {'organization_spend_limit_exceeded': '组织已达到支出上限。',
                  'project_spend_limit_exceeded': '项目已达到支出上限。',
                  'api_key_spend_limit_exceeded': '这把密钥已达到支出上限。'}.get(code, '可用额度不足，请检查 API 余额和预算。')
    elif status == 429:
        kind, detail = 'rate', '请求过于频繁，请稍后再试。'
    elif 300 <= status < 400:
        kind, detail = 'redirect', '服务要求跳转。为保护密钥，请直接填入最终接口地址。'
    elif status >= 500:
        kind, detail = 'service', '模型服务暂时不可用，请稍后再试。'
    else:
        kind, detail = 'request', '服务未接受本次请求，请核对模型与对话接口是否兼容。'
    return ServiceError(f'HTTP {status} · {detail}', kind, status, request_id)


def http_failure(error):
    # Return bounded, known metadata only. Never forward provider text or authentication values.
    code = ''
    try:
        obj = json.loads(error.read(8192)).get('error', {})
        value = obj.get('code') or obj.get('type')
        if isinstance(value, str):
            code = value
    except (ValueError, TypeError, AttributeError, OSError):
        pass
    finally:
        error.close()
    return classify(error.code, code, (error.headers or {}).get('x-request-id'))


def check_visible(config):
    if config['provider'] != 'openai' or config['baseUrl'] != OPENAI:
        return {'state': 'unknown', 'detail': '此接口允许手填模型名，可通过正常对话确认。'}
    if not config['apiKey']:
        raise ServiceError('请先填写 OpenAI API Key。', 'missing_key')
    name = config['model']
    if not MODEL_RE.fullmatch(name):
        raise ServiceError('请填写有效的官方模型名称。', 'model_name')

    def get(path):
        request = urllib.request.Request(OPENAI+'/models'+path, headers={
            'Authorization': 'Bearer '+config['apiKey'], 'Accept': 'application/json'})
        try:
            with open_service(request, 9) as res:
                return json.loads(res.read(1_000_000))
        except urllib.error.HTTPError as error:
            raise http_failure(error) from None
        except (OSError, http.client.HTTPException) as error:
            raise transport_failure(error) from None
        except ValueError:
            raise ServiceError('模型查询未返回有效数据。请检查服务或网关。', 'response') from None

    try:
        item = get('/'+urllib.parse.quote(name, safe=''))
    except ServiceError as error:
        if error.kind != 'model_not_found':
            raise
        suggestion = None
        try:
            listing = get('')
            ids = [v['id'] for v in listing.get('data', []) if isinstance(v, dict)
                   and isinstance(v.get('id'), str) and MODEL_RE.fullmatch(v['id'])]
            flat = lambda s: re.sub(r'[-_.]', '', s.lower())
            options = [m for m in ids if flat(m) == flat(name)] or difflib.get_close_matches(name, ids, 1, .8)
            suggestion = options[0] if options else None
        except (ServiceError, AttributeError, TypeError):
            pass
        return {'state': 'unavailable', 'detail': str(error), 'suggestion': suggestion}
    if not isinstance(item, dict) or item.get('id') != name:
        raise ServiceError('服务返回的模型名称不匹配，暂时无法确认。', 'model_name')
    return {'state': 'visible', 'detail': '模型可见，尚未试发对话。', 'model': name}

