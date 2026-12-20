"""Check stage contact against rendered geometry, not just a button state."""
import json
from preview import browser, launch, shot, sync_playwright


def check(web):
    p=launch(web,1460,928,lock=True,query='scene=atelier&look=celeste&view=bust&focus=0')
    p.set_default_timeout(7000)
    p.evaluate("""()=>{
      const v=avatar;
      window.frames=n=>{
        let st;
        for(let i=0;i<n;i++)st=v.updateSimulation(1/60);
        v.render(st);v.onRoomFrame?.();
        return [v.windowWind,st.wind];
      };
      window.testLeaf=()=>{
        const v=avatar,s=v.stage,layer=s.drawList.find(l=>l.slot==='hand'&&l.pose==='point');
        if(!layer)throw Error('missing point');
        const leaf=document.querySelector('#open-volume [data-leaf]');
        const d=leaf.getAttribute('d').split(' L')[1]||leaf.getAttribute('d').split('L')[1];
        const [x,y]=d.split(' Q')[0].split(' ').map(Number);
        const tip=new DOMPoint(x,y).matrixTransform(leaf.getScreenCTM());
        const {u,v:z}=v.screenToCharUV(tip.x,tip.y);
        const [a,b]=[.668,.041];
        const {baseUV:uv,deformedPos:pos}=layer.mesh;
        let err=999,nearest=0;
        for(let k=0;k<uv.length;k+=2){
          const dist=Math.hypot(uv[k]-a,uv[k+1]-b);
          if(dist<err){err=dist;nearest=k;}
        }
        const error=Math.hypot((pos[nearest]-u)*1024,(pos[nearest+1]-z)*1536);
        return {x,y,error,phase:s.action.t/s.action.duration};
      };
    }""")
    click=p.click
    click('#scene-shortcut')
    click('#window-air')
    assert p.evaluate('frames(100)[0]>.3')
    click('#window-air')
    assert p.evaluate('frames(160)[0]<.01')
    click('#through-lens')
    p.wait_for_selector('.lens-ring')
    pos=p.locator('.lens-ring').evaluate('e=>e.style.backgroundPosition')
    p.locator('.lens-ring').press('ArrowRight')
    assert p.locator('.lens-ring').evaluate('e=>e.style.backgroundPosition')!=pos
    p.locator('#lens-zoom').press('ArrowRight')
    assert p.text_content('#lens-value')=='2.25×'
    shot(p,'scope')
    click('#through-lens')
    p.evaluate('frames(220)')
    click('[data-detail=reading]')
    traces=[]
    for btn in ('next','prev'):
        click('#book-'+btn)
        p.wait_for_timeout(300)
        p.evaluate('frames(62)')
        seen=[]
        for i in range(9):
            sample=p.evaluate("()=>{frames(5);return testLeaf()}")
            seen.append(sample)
            assert sample['error']<.1 and 5<sample['x']<315 and 2<sample['y']<155,sample
            if i==4:shot(p,'contact-'+btn)
        traces.append(seen[-1]['x']-seen[0]['x'])
        p.evaluate('frames(130)')
        assert not p.locator('#open-volume').count()
    assert traces[0]<-60 and traces[1]>60,traces
    click('#book-carry')
    p.evaluate('frames(195)')
    assert p.evaluate("avatar.stage.action?.hold&&document.getElementById('open-volume')!==null")
    shot(p,'carry')
    click('#book-carry')
    p.evaluate('frames(130)')
    assert p.evaluate("!avatar.stage.action&&!document.getElementById('open-volume')")
    click('#book-carry')
    p.evaluate('frames(96)')
    p.evaluate("document.getElementById('companion-chat').dataset.state='speaking'")
    p.wait_for_selector('#open-volume',state='detached')
    assert not p.evaluate('avatar.stage.action?.carryBook')
    assert not p.audit and p.evaluate('avatar.gl.getError()')==0,p.audit
    print('open, close, zoom, pan, 18 fingertip anchors, both page directions, lift, return and interrupt OK',traces)
    p.close()


def check_tools(web):
    p=launch(web,1460,928,query='scene=atelier&look=celeste&view=bust&focus=0')
    receipts=[]
    def receipt(route):
        receipts.append(route.request.post_data_json)
        route.fulfill(json={'ok':True})
    p.route('**/api/scene-receipt',receipt)
    def dispatch(words, *targets):
        steps=[dict(tool='change_scene' if cmd.startswith('scene:') else 'use_object',
                    target=cmd.split(':')[-1]) for cmd in targets]
        item=steps[0] if len(steps)==1 else dict(tool='play_sequence',steps=steps,target='')
        def respond(route):
            msg=dict(item,ticket='local-only',turnId=route.request.post_data_json['turnId'])
            route.fulfill(content_type='application/x-ndjson',body=json.dumps(msg)+'\n{"completed":true}\n')
        p.route('**/api/studio/agent',respond,times=1)
        result=p.evaluate("""async text=>{
          const {piPackets}=await import('/daily/agent.mjs');
          const run=piPackets({text},new AbortController().signal,{delegated:true});
          for await(const event of run)if(event.receipt)return event.receipt;
        }""",words)
        assert result and receipts[-1]['ok']==result['ok']
        return result
    for query in ('窗户开着吗？','重复一遍，打开窗户','别开窗','如果开窗会怎么样'):
        assert dispatch(query,'open_window')['reason']=='not_requested'
    assert dispatch('请打开窗户','open_window')['windowOpen']
    assert not dispatch('请把窗关上','close_window')['windowOpen']
    wrong=dispatch('去观星台再翻一页','scene:observatory','next_page')
    assert not wrong['ok'] and wrong['scene']=='atelier' and wrong['failedStep']==2,wrong
    ok=dispatch('去观星台，用一下望远镜','scene:observatory','use_telescope')
    assert ok['ok'] and ok['telescopeOpen'] and ok['completedSteps']==2,ok
    assert not dispatch('收起望远镜','close_telescope')['telescopeOpen']
    ok=dispatch('去雨夜书房翻开书，往后翻一页','scene:rain_study','open_book','next_page')
    assert ok['ok'] and ok['bookPage']==2 and p.is_visible('#book-page'),ok
    assert dispatch('翻回上一页','previous_page')['bookPage']==1
    assert not dispatch('翻到上一页','previous_page')['ok']
    assert not p.audit and p.evaluate('avatar.gl.getError()')==0,p.audit
    print('browser bridge with scripted tool decisions, scenes, page boundaries, veto and receipt OK',len(receipts))
    p.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        web=browser(pw)
        check(web)
        check_tools(web)
        web.close()
