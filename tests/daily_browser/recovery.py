"""Offline checks. A synthetic configuration and local routes replace every API call."""
from preview import launch, shot


def check(browser):
    p = launch(browser)
    sent = []
    looked_up = []
    p.set_default_timeout(5000)

    def api(route):
        request = route.request
        method = request.url.split('/api/')[-1]
        if method == 'config' and request.method == 'GET':
            route.fulfill(json=dict(provider='openai', model='sample-chat', linkedKey=True,
                                    baseUrl='https://api.openai.com/v1', hasKey=True,
                                    voices={}, speechProvider='browser'))
        elif method == 'chat':
            sent.append(request.post_data_json)
            if len(sent) == 1:
                route.fulfill(status=400, json=dict(kind='timeout', error='等待服务响应超时。请检查网络或稍后再试。'))
            elif len(sent) == 2:
                route.fulfill(json=dict(mode='model', segments=[dict(text='可以听到。', emotion='happy')]))
            elif len(sent) == 3:
                route.abort('connectionrefused')
            else:
                raise RuntimeError('unexpected message submission')
        elif method == 'model-check':
            looked_up.append(request.post_data_json)
            route.fulfill(json=dict(state='visible', detail='模型名称可用。'))
        else:
            raise RuntimeError('blocked unexpected endpoint')

    p.route('**/api/**', api)
    p.add_init_script("localStorage.setItem('companion-voice','off')")
    try:
        p.reload()
        p.wait_for_function("window.avatar?.stage?.drawList && !document.querySelector('#open-settings').disabled")
        field = p.locator('#chat-input')
        text = '能听到我说话吗？'
        field.fill(text)
        field.press('Enter')
        p.locator('#chat-retry').wait_for()
        assert field.input_value() == text and '超时' in p.locator('#chat-error').inner_text()
        assert len(sent) == 1 and not sent[0]['history']
        assert p.locator('.chat-message.user.unanswered').count() == 1
        shot(p, 'local-mock-timeout')
        p.locator('#chat-diagnose').click()
        p.wait_for_function("document.querySelector('#check-result').innerText.includes('可用')")
        assert len(looked_up) == 1 and looked_up[0]['confirm'] is False and len(sent) == 1
        p.locator('#close-settings').click()
        field.fill('换个问题')
        assert not p.locator('#chat-retry').is_visible()
        field.fill(text)
        p.locator('#chat-retry').click()
        p.locator('.chat-message.assistant').wait_for()
        assert len(sent) == 2 and sent[0] == sent[1]
        assert p.locator('.chat-message.user').count() == 1
        assert not p.locator('.unanswered').count() and not p.locator('#chat-recover').is_visible()
        p.wait_for_function("document.querySelector('#companion-chat').dataset.state==='idle'")
        field.fill('再试一下')
        field.press('Enter')
        p.locator('#chat-retry').wait_for()
        assert len(sent) == 3 and len(sent[2]['history']) == 2, len(sent)
        assert '本机' in p.locator('#chat-error').inner_text()
        assert not p.locator('#chat-diagnose').is_visible()
        assert field.input_value() == '再试一下'
        p.locator('#clear-chat').click()
        assert not p.locator('.chat-message').count() and not field.input_value()
        assert not p.locator('#chat-recover').is_visible()
        assert not [s for s in p.audit if s.startswith('error ') and 'Failed to load resource' not in s], p.audit
        return {'upstreamError': 'mock timeout', 'localError': 'mock connection refused',
                'manualRetries': 1, 'automaticRetries': 0, 'visibleUserBubblesAfterRetry': 1}
    finally:
        p.close()
