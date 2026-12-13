"""Browser settings and conversation test with a local simulated model and an optional real offline voice."""
from __future__ import annotations

import argparse
from contextlib import ExitStack
import functools
import io
import json
import os
from pathlib import Path
import tempfile
import urllib.error
from unittest.mock import patch

from playwright.sync_api import sync_playwright

from check_viewer import Quiet, serve, ROOT, save
import companion_api as api
import companion_voice as speech
import model_health as health


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--system-voice',action='store_true',help='Exercise the installed offline synthesizer')
    options=parser.parse_args()
    out=options.out
    out.mkdir(parents=True,exist_ok=True)
    paths=[]
    errors=[]

    def provider(req,timeout):
        assert req.get_header('Authorization')=='Bearer fixture'
        url=req.full_url
        paths.append((req.get_method(),url.split('/v1/')[-1]))
        if url.endswith('gpt6-luna'):
            raise urllib.error.HTTPError(url,404,'',{},io.BytesIO(b'{"error":{"code":"model_not_found"}}'))
        if url.endswith('/models'):
            return io.BytesIO(b'{"data":[{"id":"gpt-6-luna"}]}')
        if url.endswith('gpt-6-luna'):
            return io.BytesIO(b'{"id":"gpt-6-luna"}')
        assert url.endswith('chat/completions')
        greeting={'segments':[{'text':'你好，见到你真开心。','gesture':'wave','emotion':'happy'}]}
        obj={'choices':[{'message':{'content':json.dumps(greeting)}}]}
        return io.BytesIO(json.dumps(obj).encode())

    post_count=lambda:sum(kind=='POST' for kind,_ in paths)
    with ExitStack() as stack:
        tmp=stack.enter_context(tempfile.TemporaryDirectory())
        stack.enter_context(patch.object(api,'CONFIG_PATH',Path(tmp)/'settings.json'))
        stack.enter_context(patch.object(api,'open_service',provider))
        stack.enter_context(patch.object(health,'open_service',provider))
        server=stack.enter_context(serve(functools.partial(Quiet,directory=str(ROOT/'viewer'))))
        w=stack.enter_context(sync_playwright())
        api.save_config(dict(provider='openai',model='gpt6-luna',apiKey='fixture',baseUrl=health.OPENAI))
        b=w.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
                            args=['--mute-audio','--enable-unsafe-swiftshader'])
        p=b.new_page(viewport=dict(width=1480,height=900))
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.set_default_timeout(12000)
        p.goto(f'http://127.0.0.1:{server.server_port}/')
        p.click('#open-settings')
        assert not p.input_value('#model-key')
        if options.system_voice:
            p.click('#listen-local')
            p.wait_for_function('document.querySelector("#listen-local").textContent==="停止试听"')
            p.click('#listen-local')
            assert p.inner_text('#listen-local')=='试听音色' and not paths
        # A stale response must never reinstate the old diagnostic or key reuse.
        p.evaluate("""()=>{
          const fetch0=window.fetch;
          window.fetch=(...args)=>{
            if(args[0]!=='/api/model-check')return fetch0(...args);
            window.fetch=fetch0;
            return new Promise(resolve=>window.finishStale=()=>resolve(new Response(
              JSON.stringify({state:'visible',detail:'expired metadata'}),{status:200})));
          };
        }""")
        p.click('#check-model')
        p.fill('#model-name','new-id')
        p.evaluate('window.finishStale()')
        p.wait_for_timeout(80)
        assert not p.inner_text('#check-result')
        p.fill('#model-name','gpt6-luna')
        p.click('#check-model')
        p.wait_for_selector('#suggest-model:visible')
        assert 'fixture' not in p.inner_text('#settings-dialog')
        p.locator('#settings-dialog').screenshot(path=out/'name-fix.png')
        p.click('#suggest-model')
        p.wait_for_function('document.querySelector("#check-result").textContent.includes("模型可见")')
        assert p.input_value('#model-name')=='gpt-6-luna' and not p.input_value('#model-key')
        assert not post_count()
        p.once('dialog',lambda d:d.dismiss())
        p.click('#test-model')
        assert not post_count()
        p.once('dialog',lambda d:d.accept())
        p.click('#test-model')
        p.wait_for_function('document.querySelector("#check-result").textContent.includes("收到模型回复")')
        assert post_count()==1
        p.click('#save-settings')
        p.wait_for_selector('#settings-dialog',state='hidden')
        assert api.load_config()['apiKey']=='fixture' and api.load_config()['model']=='gpt-6-luna'
        if options.system_voice:
            assert speech.capability(),'No installed offline voice'
        else:
            p.click('#voice-toggle')
        p.fill('#chat-input','测试')
        p.click('#chat-form button[type=submit]')
        if options.system_voice:
            p.wait_for_function('document.querySelector("#companion-chat").dataset.audioPlaying==="true"',timeout=24000)
        p.wait_for_function("window.avatar?.stage?.action?.name==='wave'")
        p.wait_for_timeout(190)
        if options.system_voice:
            assert float(p.evaluate('document.querySelector("#companion-chat").dataset.audioTime'))>0
        assert '你好' in p.inner_text('#chat-messages') and post_count()==2
        assert 'fixture' not in p.inner_text('body')
        assert not p.evaluate("""Object.values(localStorage).concat(Object.values(sessionStorage))
                               .some(s=>s.includes('fixture'))""")
        report=dict(provider='simulated',requests=paths,realPaidRequests=0,keyRetained=True,staleIgnored=True,
                    gesture=p.evaluate('window.avatar.stage.action?.name'),systemVoice=options.system_voice,
                    status=p.inner_text('#model-status'),voiceStatus=p.inner_text('#voice-detail'))
        p.click('#stop-reply')
        p.wait_for_timeout(140)
        report.update(stopJaw=p.evaluate('avatar.articulation.aperture'),errors=errors)
        assert report['stopJaw']<.01 and not errors
        p.click('#open-settings')
        p.fill('#model-base','https://example.org/v1')
        assert p.locator('#clear-key').is_hidden() and p.locator('#check-model').is_hidden()
        assert not p.input_value('#model-key')
        p.click('#close-settings')
        b.close()
        save(out/'connection.json',report)
        print(report)


if __name__=='__main__':
    main()
