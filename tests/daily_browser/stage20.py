"""Exercise 0.20 stage commands against the real rig. No remote services or microphone."""
import functools
import os
import tempfile
from pathlib import Path
import sys
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from serve_asuna import Handler, PreviewServer


class Static(Handler):
    def log_message(self,*args):
        pass


def exercise(base):
    from voice import loopback
    with sync_playwright() as pw:
        web=pw.chromium.launch(channel='chrome',args=['--mute-audio','--enable-unsafe-swiftshader',
            '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        page=web.new_page(viewport=dict(width=1460,height=904))
        errors=[]
        def route(req):
            if not req.request.url.startswith(base) or req.request.method!='GET':
                return req.abort()
            if req.request.url==base+'api/config':
                return req.fulfill(json={'provider':'openai','baseUrl':'https://api.openai.com/v1',
                    'speechProvider':'browser','hasKey':True,'model':'test','chatEngine':'direct','voices':{}})
            return req.continue_()
        page.route('**/*',route)
        page.add_init_script(loopback)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(base+'?scene=atelier&look=celeste&view=bust&focus=0&panel=closed')
        page.wait_for_function("window.avatar?.stage?.drawList&&document.querySelector('#app').dataset.environment==='atelier'")
        caps=page.evaluate("""async()=>{
          const {roomState,applyTool}=await import('/daily/room.mjs');
          window.current=roomState;
          window.progress=[];
          window.act=(cmd,snapshot=roomState(),controller=new AbortController())=>
            applyTool(cmd,snapshot,controller.signal,d=>progress.push(d.target));
          return roomState().capabilities;
        }""")
        print({k:len(v) for k,v in caps.items()},flush=True)
        assert len(caps['expressions'])==14 and len(caps['views'])==6 and len(caps['gestures'])==32
        def run(tool,target='',ok=True,**kw):
            result=page.evaluate('cmd=>act(cmd)',dict(tool=tool,target=target,**kw))
            print(tool,target,result['ok'],result.get('reason'),result.get('view'),result.get('completedSteps'),flush=True)
            assert result['ok']==ok,(result,errors)
            return result
        page.evaluate("document.querySelector('#daily-viewLocked').click()")
        assert run('read_scene')['viewLocked']
        assert run('play_gesture','step',ok=False)['reason']=='view_locked'
        assert run('set_view','feet',ok=False)['reason']=='view_locked'
        assert page.evaluate("avatar.cameraMode==='bust'&&!avatar.stage.action")
        page.evaluate("document.querySelector('#daily-viewLocked').click()")
        assert run('play_gesture','step')['view']=='full'
        assert page.evaluate("avatar.stage.action.weight>.75")
        run('stop_performance')
        run('set_view','bust')
        run('set_expression','shy',hold=True)
        assert page.evaluate("""()=>{
          avatar.setConversation({state:'speaking',emotion:'neutral',pose:{eyeL:1,eyeR:1}});
          avatar.setConversationMouth(.41);
          return avatar.activeExpr==='shy'&&avatar.conversation.mouth===.41;
        }""")
        assert run('release_expression')['held'] is False
        assert page.evaluate("avatar.activeExpr==='conversation'&&avatar.conversation.mouth===.41")
        page.evaluate("avatar.setConversation(null)")
        for requested,visible in [('left','R'),('right','L')]:
            r=run('play_gesture','hip',side=requested,expression='joy',hold=True)
            assert r['gestureSide']==requested and 0<r['gestureProgress']<=100
            assert r['held'] and r['expression']=='joy' and page.evaluate("avatar.stage.action.side")==visible
            run('stop_performance')
        r=run('play_sequence',steps=[{'tool':'set_view','target':'full'},
              {'tool':'set_expression','target':'surprised','durationMs':650},{'tool':'play_gesture','target':'hip'}])
        assert r['completedSteps']==3 and not r['held'] and not page.evaluate('!!avatar.stageExpression')
        run('set_view','bust')
        page.click('#call');page.click('#agree')
        page.wait_for_function("window.testChannel?.readyState==='open'&&avatar.conversation?.mouth>.05")
        run('set_facing','profile-right')
        run('set_facing','front')
        assert page.evaluate("testChannel.readyState==='open'&&testTracks.every(t=>t.readyState==='live')")
        page.click('#call')
        page.wait_for_function("window.testClose&&testTracks.every(t=>t.readyState==='ended')")
        run('set_outfit','sport')
        run('set_light','moon')
        assert run('set_light','auto')['autoLight']
        assert run('change_scene','classroom')['objects']==[]
        run('focus_object','window',ok=False)
        run('change_scene','plain')
        run('change_scene','atelier')
        run('focus_object','window')
        run('play_sequence',ok=False,steps=[{'tool':'set_view','target':'full'},{'tool':'end_call','target':'current'}])
        assert page.evaluate("avatar.cameraMode==='bust'")
        page.evaluate("""()=>{
          window.result=act({tool:'play_sequence',steps:[{tool:'set_expression',target:'wink',durationMs:950},{tool:'set_view',target:'feet'}]});
        }""")
        page.wait_for_function("avatar.activeExpr==='wink'")
        page.click('[data-view=full]')
        assert not page.evaluate("async()=>(await result).ok")
        page.wait_for_timeout(1100)
        assert page.evaluate("avatar.cameraMode==='full'&&!avatar.stageExpression")
        page.evaluate("window.progress=[]")
        result=run('set_expression','all')
        assert result['completedSteps']==14 and page.evaluate('progress')==caps['expressions']
        assert page.evaluate("!avatar.stageExpression&&avatar.gl.getError()===0")
        assert not errors,errors
        web.close()


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp,PreviewServer(('127.0.0.1',0),functools.partial(Static,directory=str(ROOT/'viewer'))) as server:
        os.environ['DAILY_QA_OUT']=tmp
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            exercise(f'http://127.0.0.1:{server.server_port}/')
        finally:
            server.shutdown()
