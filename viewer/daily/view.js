/* Daily view has no transport, audio track or dance control dependency. */
((root)=>{
  const $=id=>document.getElementById(id);
  const hide=()=>root.DailyDrawer.closeIfCompact();
  function focus(enabled){
    const v=root.avatar,on=Boolean(enabled&&v?.stage);
    const changed=document.body.classList.contains('stage-focus')!==on;
    document.body.classList.toggle('stage-focus',on);
    $('stage-focus').setAttribute('aria-pressed',String(on));
    $('stage-focus').textContent=on?'显示对话':'收起对话';
    if(changed)v.resize();
  }
  root.addEventListener('avatar-ready',()=>{
    const v=root.avatar;
    // Only inspect the active context on demand. No adapter data is sent.
    const fps=$('fps-display');
    fps.addEventListener('pointerenter',()=>{
      const gl=v.gl;
      fps.title='WebGL 2 · 浏览器未提供显卡型号';
      if(!gl||gl.isContextLost())return;
      const info=gl.getExtension('WEBGL_debug_renderer_info');
      const model=info&&gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
      if(model)fps.title='WebGL 2 · '+model.replace(/^ANGLE \([^,]*,\s*/,'').replace(/\s*\(0x[\da-f]+\).*/i,'');
    });
    $('stage-dock').addEventListener('click',e=>{
      const btn=e.target.closest('button[data-gesture],button[data-view]');
      if(!btn||btn.disabled)return;
      if(btn.dataset.view)v.applyCameraMode(btn.dataset.view);
      else v.stage?.gesture(btn.dataset.gesture);
      hide();
    });
    $('stage-focus').onclick=()=>{
      const reveal=root.DailyDrawer.exposeChat();
      focus(!reveal&&!document.body.classList.contains('stage-focus'));
    };
    $('stop-gesture').onclick=()=>v.stage?.stopGesture();
    v.canvas.addEventListener('pointerdown',hide,{passive:true});
    $('stage-reduced').onchange=e=>{if(v.stage)v.stage.quiet=e.target.checked;};
    $('hair-feel').onchange=e=>v.setHairProfile(e.target.value);
    for(const key of ['hair-follow','hair-rebound'])$(key).oninput=e=>{
      e.target.nextElementSibling.textContent=Number(e.target.value).toFixed(2);
      v.hairRig?.profile(v.hairProfile,Number($('hair-follow').value),Number($('hair-rebound').value));
    };
    root.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.key!=='Escape'||document.querySelector('dialog[open]'))return;
      if(document.body.classList.contains('acts-open'))hide();
      else if(document.body.classList.contains('stage-focus'))focus(false);
    });
  },{once:true});
  root.addEventListener('avatar-loaded',()=>{
    if(root.avatar.stage)$('stage-reduced').checked=root.avatar.stage.quiet;
    else focus(false);
    hide();
  });
  root.DailyView={focus,hide};
})(globalThis);
