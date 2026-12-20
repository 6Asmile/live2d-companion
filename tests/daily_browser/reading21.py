"""Real page, real rig, local assets, no requests to a provider."""
from preview import browser, launch, shot, sync_playwright


def check(web):
    p=launch(web,1460,928,query='scene=atelier&look=celeste&view=bust&focus=0')
    p.set_default_timeout(12000)
    click=p.click
    link='[data-detail=reading]'
    click('#scene-shortcut')
    click(link)
    p.wait_for_function("document.querySelector('#book-plate').naturalWidth>0")
    assert '1 / 4' in p.inner_text('#book-position')
    click('#book-next')
    p.wait_for_function("avatar.stage.action?.name==='present'&&avatar.stage.action.weight>.45")
    assert p.evaluate('avatar.roomInterest?.y<0')
    assert '2 / 4' in p.inner_text('#book-position')
    shot(p,'reading21')
    click('#book-auto')
    assert p.get_attribute('#book-auto','aria-pressed')=='true'
    p.evaluate("document.querySelector('#companion-chat').dataset.state='speaking'")
    p.wait_for_function("document.querySelector('#book-auto').getAttribute('aria-pressed')==='false'")
    assert p.evaluate("!avatar.roomInterest&&avatar.stage.action?.name!=='present'")
    p.evaluate("document.querySelector('#companion-chat').dataset.state='idle'")
    click('#drawer-back')
    click('[data-scene=rain_study]')
    p.wait_for_function("document.querySelector('#app').dataset.environment==='rain_study'")
    click(link)
    assert '1 / 4' in p.inner_text('#book-position')
    click('#book-auto')
    p.wait_for_function("document.querySelector('#book-position').textContent==='2 / 4'")
    click('#book-auto')
    p.locator('#book-page').press('ArrowRight')
    assert '3 / 4' in p.inner_text('#book-position')
    click('#drawer-back')
    click('[data-scene=classroom]')
    p.wait_for_function("document.querySelector('#app').dataset.environment==='classroom'")
    assert not p.is_visible(link)
    p.reload()
    p.wait_for_function("avatar?.stage?.drawList")
    click('#scene-shortcut')
    click(link)
    assert '2 / 4' in p.inner_text('#book-position')
    assert p.evaluate('avatar.gl.getError()')==0 and not p.audit,p.audit
    print('reading: glance, turn, automatic pause, two bookmarks, keyboard, reload and scene isolation OK')
    p.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        web=browser(pw)
        check(web)
        web.close()
