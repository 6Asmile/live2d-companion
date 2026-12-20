"""Exercise the shipped drawer and dictation without external calls."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


def check(base, out):
    errors, posts = [], []
    cfg = dict(hasKey=False, provider='demo', voices={}, speechProvider='browser', scope='qa')
    def handle(route):
        req = route.request
        if not req.url.startswith(base):
            errors.append('external')
            return route.abort()
        path = req.url[len(base):]
        if req.method == 'POST':
            posts.append(path)
            if path == 'api/studio/local-transcribe':
                assert req.headers.get('x-studio-voice') == 'local'
                assert req.headers.get('content-type') == 'audio/pcm'
                assert 8000 < len(req.post_data_buffer) < 160000 and len(req.post_data_buffer)%2 == 0, len(req.post_data_buffer)
                return route.fulfill(json={'text':'本机草稿'})
            if path != 'api/config':
                errors.append(path)
                return route.abort()
        if path == 'api/config':
            return route.fulfill(json=cfg)
        if path == 'api/local-asr':
            return route.fulfill(json={'ready':True,'message':'本机可用'})
        route.continue_()
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio',
            '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        p = b.new_page(viewport=dict(width=1440,height=930))
        p.set_default_timeout(12000)
        p.route('**/*',handle)
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.goto(base+'?scene=atelier&look=celeste&view=bust&focus=0')
        ready="avatar?.stage?.drawList&&!document.querySelector('#open-settings').disabled"
        p.wait_for_function(ready)
        click = p.click
        click('[data-detail=cards]')
        assert p.locator('#card-steps li').count()==3
        assert p.locator('#card-steps select').evaluate_all("els=>els.every(e=>e.selectedOptions[0].text!=='请重新选择')"),p.locator('#card-steps').inner_text()
        click('#card-start')
        p.wait_for_function("document.querySelector('#card-stop').disabled")
        note=lambda:p.inner_text('#card-feedback')
        assert '结束' in note(),(note(),errors)
        assert p.get_attribute('#app','data-environment')=='observatory'
        click('#card-save')
        assert '已保存' in note()
        with p.expect_download() as download:
            click('#card-download')
        path=download.value.path()
        data=json.loads(path.read_text('utf8'))
        assert data['steps'][1]['target']=='moon'
        click('#card-new')
        p.set_input_files('#card-file',str(path))
        p.wait_for_function("document.querySelector('#card-steps').children.length===3")
        assert '载入' in note()
        click('#card-steps li:nth-child(2) [aria-label=前移一步]')
        click('#card-steps li:first-child [aria-label=后移一步]')
        click('#card-add')
        assert p.locator('#card-steps li').count()==4
        click('#card-steps li:last-child [aria-label=移除这一步]')
        p.locator('#card-steps li:first-child [aria-label=动作目标]').select_option('atelier')
        assert p.locator('#card-steps li:nth-child(2) [aria-label=动作目标] option[value=book]').count()==1
        click('#card-start')
        p.wait_for_function("document.querySelector('#card-stop').disabled")
        assert '第 2 步' in note() and p.get_attribute('#app','data-environment')=='observatory',note()
        p.set_input_files('#card-file',dict(name='bad.json',mimeType='application/json',
            buffer=b'{"name":"x","steps":[{"tool":"end_call"}]}'))
        p.wait_for_function("document.querySelector('#card-feedback').textContent.includes('无效')")
        p.select_option('#card-library','demo1')
        click('#card-start')
        click('#card-stop')
        p.wait_for_function("document.querySelector('#card-stop').disabled")
        assert '中止' in note(),note()
        click('[data-page=feel]')
        click('[data-detail=preferences]')
        p.fill('#opening-name','小满')
        p.select_option('#opening-outfit','sport')
        p.select_option('#opening-scene','rain_study')
        p.select_option('#opening-view','full')
        click('#opening-save')
        p.reload()
        p.wait_for_function(ready)
        p.wait_for_function("avatar.stage.outfit==='sport'&&avatar.cameraMode==='full'&&document.querySelector('#app').dataset.environment==='rain_study'")
        assert '小满' in p.inner_text('.chat-header h1')
        click('[data-page=feel]')
        click('[data-detail=preferences]')
        click('#opening-forget')
        assert '小满' not in p.inner_text('.chat-header h1')
        click('#open-settings')
        click('[data-settings=speech]')
        p.select_option('#asr-provider','local')
        click('#save-settings')
        p.wait_for_selector('#settings-dialog',state='hidden')
        click('#ptt')
        assert '本机' in p.inner_text('#consent-title')
        click('#agree')
        p.locator('#ptt').hover()
        p.mouse.down()
        p.wait_for_function("document.querySelector('#daily-voice-note').textContent.includes('录音中')")
        p.wait_for_timeout(2100)
        p.mouse.up()
        p.wait_for_function("document.querySelector('#chat-input').value==='本机草稿'")
        assert posts==['api/config','api/studio/local-transcribe'],posts
        click('[data-page=actions]')
        click('[data-detail=cards]')
        p.select_option('#card-library','local0')
        p.set_viewport_size(dict(width=390,height=844))
        p.wait_for_timeout(360)
        if not p.is_visible('#detail-cards'):
            click('#open-acts')
            if not p.is_visible('#detail-cards'):click('[data-detail=cards]')
        p.evaluate("Promise.all(document.querySelector('#detail-cards').getAnimations().map(a=>a.finished))")
        assert p.evaluate("['drawer-scroll','detail-cards'].every(k=>{const e=document.getElementById(k);return e.scrollWidth<=e.clientWidth+1})")
        p.screenshot(path=out/'mobile-21.png')
        assert not errors,errors
        assert p.evaluate('avatar.gl.getError()')==0
        b.close()
        print('cards, sequence preflight, import/export, preferences, local PCM stub, mobile, WebGL OK')


if __name__=='__main__':
    check('http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/',Path(os.environ.get('DAILY_QA_OUT','.')))
