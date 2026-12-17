"""Exercise real WebGL resource restoration in an isolated daily tab."""
from preview import launch


CAPTURE = """()=>{
  const v=avatar,s=v.stage;
  v.toggles.autoBlink=v.toggles.dragFollow=s.settings.idle=false;
  s.settings.hold=true;s.settings.tempo=1;
  s.stance.face('profile-right');
  for(let n=0;n<255;n++)v.updateSimulation(1/120);
  s.gesture('braid','L');
  for(let n=0;n<255;n++)window.held=v.updateSimulation(1/120);
  document.getElementById('chat-input').value='local unsent draft';
  window.inspectFrame=async st=>{
    const g=v.gl,pixels=new Uint8Array(g.drawingBufferWidth*g.drawingBufferHeight*4);
    v.render(st);
    g.readPixels(0,0,g.drawingBufferWidth,g.drawingBufferHeight,g.RGBA,g.UNSIGNED_BYTE,pixels);
    if(g.getError()||g.isContextLost()||!pixels.some(x=>x))throw Error('missing frame');
    const hash=await crypto.subtle.digest('SHA-256',pixels);
    return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
  };
  const ext=v.gl.getExtension('WEBGL_lose_context');
  if(!ext)throw Error('WebGL loss simulation unavailable');
  window.graphics={ext,stage:s,arm:s.arms.L,voice:v.voice,first:v.layers[0],loaded:0};
  addEventListener('avatar-loaded',()=>++graphics.loaded);
  return inspectFrame(held);
}"""

RESULT = """async ()=>{
  const v=avatar,g=graphics;
  if(g.stage!==v.stage||g.first!==v.layers[0]||g.voice!==v.voice||g.arm!==v.stage.arms.L||
      g.loaded||document.getElementById('chat-input').value!=='local unsent draft')
    throw Error('Graphics reset replaced application state');
  const hash=await inspectFrame(held);
  const ctl=v.stage;
  if(ctl.action?.name!=='braid'||ctl.arms.L.templeDistance>15)throw Error('Lost the active gesture');
  if(!v.fitted||!v.fitted.textures.size||![...v.fitted.textures].every(t=>v.gl.isTexture(t)))
    throw Error('Imported garment was not restored');
  const n=v.fitted.textures.size;
  ctl.stopGesture();
  v.restoreGarments();ctl.equip('celeste',false);
  ctl.stance.face('front');
  let state;
  for(let i=0;i<288;i++)state=v.updateSimulation(1/120);
  const after=await inspectFrame(state);
  if(hash===after||ctl.stance.yaw!==0)throw Error('Could not resume');
  return {hash,customTextures:n,resumed:true};
}"""


def check(browser):
    # Reject a single WebGL request at startup, leaving 2D art decoders
    # unaffected. A retry must start exactly one working viewer in place.
    reject_once = """(()=>{
      const canvas=HTMLCanvasElement.prototype,get=canvas.getContext;
      window.readyCount=0;
      addEventListener('avatar-ready',()=>++readyCount);
      canvas.getContext=function(type,...args){
        if(type==='webgl2'&&this.id==='gl-canvas'){
          canvas.getContext=get;
          return null;
        }
        return get.call(this,type,...args);
      };
    })()"""
    p = launch(browser, 1160, 800, lock=True, wait=False, init=reject_once,
               query='scene=atelier&look=celeste&view=bust')
    try:
        assert p.evaluate('readyCount===0 && !window.avatar')
        # launch(lock=True) pauses the app clock. Let the first successful
        # retry render normally before freezing the comparison pose.
        p.evaluate('window.freeze=false')
        p.locator('#loading-overlay button').click()
        p.wait_for_function('window.avatar?.canvas?.dataset.pose && avatar.stage?.drawList', timeout=15000)
        p.evaluate('window.freeze=true')
        assert p.evaluate('readyCount===1')
        p.wait_for_timeout(140)
        p.evaluate("document.getElementById('pieces-demo').click()")
        p.wait_for_function("DailyFitting.active==='sample-tartan' && !!avatar.fitted")
        before = p.evaluate(CAPTURE)
        p.evaluate('graphics.ext.loseContext()')
        p.wait_for_function('avatar.graphicsPaused && avatar.gl.isContextLost()')
        p.evaluate('graphics.ext.restoreContext()')
        p.wait_for_function('!avatar.graphicsPaused && !avatar.gl.isContextLost()', timeout=20000)
        result = p.evaluate(RESULT)
        assert result['hash'] == before, (result, before)
        # A second loss occurs during a real model load. The unfinished
        # request must not publish stale WebGL handles after restoration.
        p.evaluate("""()=>{
          graphics.ext=avatar.gl.getExtension('WEBGL_lose_context');
          graphics.pending=avatar.loadCharacter(avatar.currentChar.id);
          graphics.ext.loseContext();
        }""")
        p.wait_for_function('avatar.graphicsPaused && avatar.gl.isContextLost()')
        p.evaluate('graphics.ext.restoreContext()')
        p.wait_for_function('!avatar.graphicsPaused && graphics.loaded===1', timeout=20000)
        result['loads'] = p.evaluate("""async ()=>{
          await graphics.pending;
          let state;
          for(let n=0;n<90;n++)state=avatar.updateSimulation(1/60);
          await inspectFrame(state);
          return graphics.loaded;
        }""")
        assert result['loads'] == 1
        result['readyCount'] = p.evaluate('readyCount')
        assert result['readyCount'] == 1
        assert not p.audit, p.audit
        return result
    finally:
        p.close()
