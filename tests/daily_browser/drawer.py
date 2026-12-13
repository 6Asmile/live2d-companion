"""Keyboard, pointer, touch, artwork switching and nonoverlap in representative viewports."""
from preview import launch, shot

LAYOUT="""()=>{
  const q=k=>document.querySelector(k),shown=n=>!!n.offsetWidth && getComputedStyle(n).visibility!=='hidden';
  const c=q('#gl-canvas').getBoundingClientRect(), card=q('#daily-drawer');
  const controller=q('#stage-actions').getBoundingClientRect(), visible=shown(card);
  const controls=[...document.querySelectorAll('#stage-dock button,#stage-dock a,#stage-dock input,#stage-dock select,#stage-dock .layer-item')].filter(shown);
  const overflow=controls.filter(n=>{
    const b=n.getBoundingClientRect();
    return b.x<-.5||b.right>innerWidth+.5||n.scrollWidth>n.clientWidth+2;
  }).map(n=>n.id||n.innerText).slice(0,5);
  const overlap=(r,s)=>Math.max(0,Math.min(r.right,s.right)-Math.max(r.left,s.left))*
    Math.max(0,Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top));
  const conflict=overlap(controller,c);
  const close=q('#drawer-close').getBoundingClientRect();
  const clickable=!visible||!!document.elementFromPoint(close.left+close.width*.5,close.top+close.height*.5)?.closest('#drawer-close');
  return {conflict:Math.round(conflict),overflow,clickable,visible,
    backing:[avatar.canvas.width,avatar.canvas.height],canvas:[c.width,c.height],chat:shown(q('#companion-chat')),
    navCount:document.querySelectorAll('.daily-nav button').length,
    activePages:[...card.querySelectorAll('.daily-panel,.drawer-leaf')].filter(shown).map(n=>n.id)}
}"""


def check(browser):
    sizes = [(1910,1094), (1366,768), (1091,667), (932,1034), (768,922), (390,844),
             (320,568), (810,375), (640,360)]
    results = []
    for w,h in sizes:
        p = launch(browser, w, h, touch=w<941)
        p.set_default_timeout(4000)
        def press(key):
            b = p.locator(key)
            if w<941: b.tap()
            else: b.click()

        def measure(panel=None):
            p.wait_for_timeout(215)
            state=p.evaluate(LAYOUT)
            assert not state['overflow'] and state['clickable'] and not state['conflict'], (w,state)
            assert len(state['activePages'])==int(bool(panel)) and state['navCount']==6, (w,state)
            assert not panel or state['activePages']==[panel],(panel,state)
            assert all(abs(a-b)<1.1 for a,b in zip(state['backing'],state['canvas'])),(w,state)
            return state

        try:
            compact=w<=1090 or h<=666
            phone=p.locator('#open-acts').is_visible()
            first=measure(None if compact else 'daily-actions')
            if phone:press('#open-acts')
            elif compact:press('[data-page=actions]')
            active=measure('daily-actions')
            if w in (390,932,810,1910):shot(p,'tools-'+str(w))
            press('[data-group=feet]')
            assert p.locator('#daily-list button:visible').count()>=6
            press('[data-page=clothes]')
            measure('daily-clothes')
            press('[data-outfit=satin]')
            press('[data-outfit=jade]')
            assert p.evaluate("""()=>avatar.stage.outfit==='jade' &&
              [...document.querySelectorAll('#daily-linings button')].every(b=>b.scrollWidth<=b.clientWidth+1)""")
            press('#fit-check')
            press('#daily-joints')
            p.wait_for_function("avatar.stage.fitCheck && avatar.stage.showJoints")
            press('[data-detail=separates]')
            measure('detail-separates')
            if w in (932,390,1910):shot(p,'fit-check-'+str(w))
            if w>940:
                p.keyboard.press('Escape')
                assert p.evaluate("document.activeElement.dataset.detail==='separates'")
            else:
                press('#drawer-back')
            press('[data-outfit=sport]')
            assert not p.evaluate("avatar.stage.baseOnly||avatar.stage.fitCheck")
            press('#daily-joints')
            press('[data-page=parameters]')
            press('[data-detail=physics]')
            measure('detail-physics')
            press('#drawer-back')
            press('[data-detail=layers]')
            measure('detail-layers')
            press('[data-page=faces]')
            press('[data-detail=characters]')
            measure('detail-characters')
            if w==1366:
                # The selector must remain reachable after switching to a legacy bust.
                press('#char-switcher button:nth-child(2)')
                p.wait_for_function("!avatar.stage && !document.body.classList.contains('stage-enabled')")
                assert p.locator('#drawer-close').is_visible()
                press('#char-switcher button:first-child')
                p.wait_for_function("avatar.stage?.daily && document.body.classList.contains('stage-enabled')")
                p.wait_for_timeout(180)
            press('[data-page=actions]')
            press('[data-detail=basics]')
            measure('detail-basics')
            if w==1910:
                p.keyboard.press('Escape')
                p.keyboard.press('Escape')
                assert p.evaluate("document.activeElement.dataset.page==='actions'")
                p.keyboard.press('ArrowDown')
                p.keyboard.press('Enter')
                measure('daily-clothes')
            press('#drawer-close')
            end=measure()
            assert first['chat']==end['chat'],(w,first,end)
            press('[data-view=fabric]')
            p.wait_for_function("avatar.cameraMode==='fabric' && Math.abs(avatar.cam.zoom-avatar.camTarget.zoom)<.003")
            framing=p.evaluate('''()=>{
              const v=avatar,r=v.canvas.getBoundingClientRect(),b=document.querySelector('.view-options').getBoundingClientRect();
              const y=n=>r.top+r.height*(.5-v.camTarget.y+(n-768)*v.camTarget.zoom/1536);
              return [y(586),b.top-y(1937),b.left,innerWidth-b.right];
            }''')
            assert min(framing)>=0,(w,h,framing)
            if w in (1910,390): shot(p,'fabric-'+str(w))
            assert not p.audit, (w,p.audit)
            results.append(dict(viewport=[w,h],toolAreaOverlap=active['conflict'],restoredChat=True,
                                fabricClearance=[round(a,2) for a in framing]))
            print(w,h,'drawer OK',flush=True)
        finally:
            p.close()
    return results
