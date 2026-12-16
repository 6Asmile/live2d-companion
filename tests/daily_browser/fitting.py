from preview import *
from pathlib import Path
import json,zipfile

def check(page):
 p=page
 p.locator('button[data-page=clothes]').click()
 p.locator('#fit-check').check()
 p.wait_for_function("avatar.stage.fitCheck && avatar.stage.baseOnly")
 assert not p.locator('#base-only').is_checked()
 p.locator('#base-only').check()
 assert not p.locator('#fit-check').is_checked()
 p.locator('#daily-joints').check()
 p.wait_for_function("avatar.inspector&&avatar.stage.drawList.some(l=>l.part==='practice_sock')")
 assert p.evaluate("!avatar.stage.drawList.some(l=>l.part==='boot_front'||l.id==='body_base')")
 shot(p,'base-joints')
 p.locator('button[data-outfit=knight]').click()
 p.wait_for_function("!avatar.stage.baseOnly&&avatar.stage.drawList.some(l=>l.part==='boot_front')")
 assert not p.locator('#base-only').is_checked()
 p.locator('#daily-joints').uncheck()
 p.wait_for_function("!avatar.inspector")
 p.locator('#btn-parameters').click()
 p.locator('[data-detail=layers]').click()
 p.locator('.daily-layer-group [data-part=base_thigh] input').uncheck()
 p.wait_for_function("!avatar.stage.drawList.some(l=>l.part==='base_thigh') && avatar.stage.drawList.some(l=>l.part==='boot_thigh')")
 p.locator('.daily-layer-group .mini-btn').click()
 p.wait_for_function("avatar.stage.drawList.some(l=>l.part==='base_thigh')")
 p.locator('[data-page=clothes]').click()
 p.locator('[data-detail=files]').click()
 parts=p.evaluate('DailyPatterns')
 counts=p.evaluate('''()=>Object.entries(DailyPatterns).map(([id,m])=>[id,[...avatar.layers,...avatar.stage.extras].filter(l=>l.src===m.src).length])''')
 assert all(n>0 for (_,n) in counts),counts
 assert dict(counts)['celeste_panels']==2
 print('Registered PNG patterns',len(counts),'on',sum(n for (_,n) in counts),'live meshes')
 with p.expect_download() as downloaded:
  p.locator('#pieces-patterns').click()
 with zipfile.ZipFile(downloaded.value.path()) as z:
  assert len(z.namelist())==len(parts)+1 and z.testzip() is None
  assert sorted(Path(x).stem for x in z.namelist() if x.endswith('.png'))==sorted(parts)
 root=Path('viewer')
 def loaded(): return p.evaluate('''()=>[!!avatar.fitted,avatar.fitted?.originals.size||0,avatar.stage.outfit,avatar.gl.getError(),document.getElementById('dress-msg').textContent]''')
 def read(msg):p.wait_for_function("t=>document.querySelector('#dress-msg').textContent.includes(t)",arg=msg,timeout=6000)
 custom={d['family'] for d in parts.values()}-{'骑士','学院','长裤','内衬','训练','运动'}
 for family in [*sorted(custom),'骑士','学院','长裤','内衬','训练','运动']:
  files=[root/d['src'] for d in parts.values() if d['family']==family]
  p.locator('#pieces-files').set_input_files(files)
  try: read('已载入')
  except:print('could not load',family,loaded());raise
  q=loaded();print(family,q,flush=True);assert q[0] and q[1]>=len(files) and q[3]==0
  if family==parts['celeste_panels']['family']:
   assert p.evaluate("""()=>{
     const v=avatar,q=v.stage.byId,L=q.celeste_panel_L,R=q.celeste_panel_R;
     return v.fitted.originals.has(L)&&v.fitted.originals.has(R)&&L.texture===R.texture&&
       L.texture!==v.fitted.originals.get(L).texture&&L.mesh!==R.mesh;
   }""")
  if family in custom:
   assert q[2] in p.evaluate('Object.keys(DailyWardrobe.presets)'),(family,q)
   p.locator('#pieces-remove').click();p.locator('#pieces-remove').click();read('已从本机移除')
   assert not loaded()[0]
 p.locator('#pieces-name').fill('试穿 • 运动')
 p.locator('#pieces-name-save').click();read('已更新')
 assert p.locator('#pieces-select').evaluate('e=>e.options[e.selectedIndex].text')=='试穿 • 运动'
 p.locator('#drawer-back').click()
 p.locator('[data-detail=separates]').click()
 p.locator('#wear-thigh').select_option('tights')
 p.locator('#wear-knee').select_option('knight')
 p.locator('#wear-shoes').select_option('boot')
 p.wait_for_function("avatar.stage.legwear.thigh==='tights' && avatar.stage.legwear.knee==='knight'")
 p.locator('#drawer-back').click()
 p.locator('[data-detail=files]').click()
 with p.expect_download() as event:p.locator('#outfit-save').click()
 f=event.value.path();data=json.loads(f.read_text(encoding='utf8'));assert data['wear']['shoes']=='boot' and len(data['pieces'])==7
 shot(p,'fitted')
 p.reload();p.wait_for_function("!!window.avatar?.fitted");assert p.evaluate("avatar.stage.gear.shoes")== 'boot'
 assert p.evaluate("avatar.stage.legwear.thigh==='tights' && avatar.stage.legwear.knee==='knight'")
 p.locator('button[data-page=clothes]').click()
 current=p.evaluate("DailyFitting.active")
 p.locator('#pieces-files').set_input_files(dict(name='sport_top.png',mimeType='image/png',buffer=b'corrupt'))
 read('透明 PNG')
 assert current==p.evaluate("DailyFitting.active")
 p.locator('#pieces-files').set_input_files([root/parts[k]['src'] for k in ['sailor_top','sport_top']]);read('同一个部位')
 assert current==p.evaluate("DailyFitting.active")
 p.locator('[data-outfit=knight]').first.click()
 assert loaded()[:3]==[False,0,'knight'],loaded()
 p.locator('#daily-import').set_input_files(dict(name='复现.json',mimeType='application/json',buffer=f.read_bytes()));read('已载入')
 assert loaded()[0] and p.evaluate('avatar.stage.gear.shoes')=='boot'
 p.locator('[data-detail=files]').click()
 p.locator('#pieces-remove').click();p.locator('#pieces-remove').click();read('已从本机移除')
 assert not loaded()[0] and not p.audit
 p.locator('#drawer-back').click()
 for key in p.evaluate('Object.keys(DailyWardrobe.presets)'):
  btn=p.locator('button[data-outfit='+key+']')
  btn.click()
  p.wait_for_function("key=>avatar.stage.outfit===key",arg=key)
  assert btn.get_attribute('aria-pressed')=='true',key
  assert p.locator('.daily-outfits [aria-pressed=true]').count()==1
  assert btn.locator('img').evaluate('img=>img.complete&&img.naturalWidth>100'),key
 p.locator('#pieces-demo').click()
 p.wait_for_function("DailyFitting.active==='sample-tartan'")
 assert loaded()[1]==12
 p.locator('button[data-outfit=sailor]').click();assert not loaded()[0]
 p.locator('#pieces-demo').click()
 p.wait_for_function("DailyFitting.active==='sample-tartan'")
 assert loaded()[1]==12
 shot(p,'sample-import')
 memory=p.evaluate("JSON.stringify([localStorage['live2d.daily.outfit.v1'],localStorage['companion.daily.fitting.v1']])")
 root_url=p.url.split('?')[0]
 p.goto(root_url+'?view=fabric&look=satin')
 p.wait_for_function("window.avatar?.stage?.outfit==='satin' && avatar.stage.drawList?.some(l=>l.id==='satin_skirt')")
 assert p.evaluate("avatar.cameraMode==='fabric' && !avatar.fitted && !location.search.includes('look=')")
 assert memory==p.evaluate("JSON.stringify([localStorage['live2d.daily.outfit.v1'],localStorage['companion.daily.fitting.v1']])")
 p.reload();p.wait_for_function("!!window.avatar?.fitted && DailyFitting.active==='sample-tartan'")
 p.goto(root_url+'?view=fabric&look=jade')
 p.wait_for_function("window.avatar?.stage?.outfit==='jade'")
 p.locator('[data-page=clothes]').click()
 p.locator('[data-detail=separates]').click()
 p.locator('#wear-socks').select_option('sun')
 p.reload()
 p.wait_for_function("window.avatar?.stage?.gear.top==='jade' && avatar.stage.gear.socks==='sun'")
 assert p.evaluate("!avatar.fitted && !localStorage.getItem('companion.daily.fitting.v1')")
 assert not p.audit,p.audit
 print('export/reload/invalid file/restore/import/remove passed')
