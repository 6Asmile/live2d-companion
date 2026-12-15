"""Deterministic pose checks in the same daily stage. No external services."""
from base64 import b64decode
from preview import launch


SETUP = """()=>{
  const v=avatar,s=v.stage;
  if(!s.daily||v.currentChar.id!=='asuna')throw Error('unexpected stage');
  s.quiet=true;s.settings.idle=false;s.settings.hold=true;
  v.toggles.autoBlink=false;
  for(const k of ['eyeL','eyeR','gazeX','gazeY','faceX','faceY','faceZ','bodyX','bodyZ'])v.manualOverride.add(k);
  v.applyCameraMode('bust',true);v.autoBust=false;
  const screen=v.canvas;
  window.samplePose=([gear,name,side,yaw,pitch,eye,smile,view])=>{
    s.stopGesture();s.locomotion.reset();s.equip(gear,false);
    s.stance.face('front');
    Object.assign(v.params,{faceX:yaw,faceY:pitch,faceZ:0,eyeL:eye,eyeR:eye,gazeX:-yaw/105,gazeY:0,bodyX:yaw*.25,bodyZ:0});
    s.performance.light='dusk';s.performance.autoLight=false;s.performance.lux=.53;
    v.time=1;
    for(let k=0;k<54;k++)v.updateSimulation(1/40);
    if(name)s.gesture(name,side);
    let state;
    for(let k=0;k<94;k++)state=v.updateSimulation(1/40);
    if(name&&s.action?.name!==name)throw Error('lost gesture '+name);
    if(smile!==null)state.smile=smile;
    const close=view==='face',z=screen.height/(close?549:1280);
    const cam={zoom:1536*z/screen.height,x:-(s.shift[0]+yaw*1.7)*z/screen.height,
      y:((close?450:755)-768+s.shift[1])*z/screen.height};
    Object.assign(v.cam,cam); Object.assign(v.camTarget,cam);
    v.render(state);
    const bad=[];
    for(const l of s.drawList){
      if(!l.visible||l.opacity<.01)continue;
      const {cols,rows,deformedPos:p}=l.mesh;
      if(!p.every(Number.isFinite))throw Error(l.id+' non-finite coordinates');
      if(!['head_base','eye_lash','eye_sclera','mouth_open'].includes(l.deformType)
        &&!l.part?.match(/^celeste_(upper|lower)/))continue;
      const stride=2*(cols+1);
      const det=(a,b,c)=>(p[b]-p[a])*(p[c+1]-p[a+1])-(p[c]-p[a])*(p[b+1]-p[a+1]);
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const k=j*stride+2*i;
        if(det(k,k+2,k+stride)<=0||det(k+stride+2,k+stride,k+2)<=0)
          bad.push([l.id,i,j]);
      }
    }
    const capture=document.createElement('canvas');
    capture.width=Math.min(screen.width,close?840:1140);capture.height=screen.height;
    const g=capture.getContext('2d');
    g.drawImage(screen,(capture.width-screen.width)*.5,0);
    const pixels=g.getImageData(0,0,capture.width,capture.height).data;
    let solid=0;
    for(let k=3;k<pixels.length;k+=4)if(pixels[k]>200)solid++;
    return {gl:v.gl.getError(),bad:bad.slice(0,5),solid,data:capture.toDataURL()};
  };
}"""


def check(browser, out):
    page = launch(browser, 2000, 820, lock=True)
    try:
        page.evaluate(SETUP)
        shots = []

        def frame(filename, *args):
            row = page.evaluate('args=>samplePose(args)', args)
            data = b64decode(row.pop('data').split(',')[1])
            (out / (filename + '.png')).write_bytes(data)
            assert not row['gl'] and not row['bad'] and row['solid'] > 48000, (filename, row)
            shots.append(filename)

        for yaw, label in [(-25, 'left'), (0, 'front'), (25, 'right')]:
            frame(label, 'knight', '', 'R', yaw, 0, 1, 0, 'face')
        for pitch, eye in [(-22, .46), (20, .22), (0, 0)]:
            frame('lids-' + str(eye), 'celeste', '', 'R', 27, pitch, eye, .56, 'face')
        for outfit in ['celeste', 'silk', 'knight']:
            for side in ['L', 'R']:
                for name in ['wave', 'salute', 'stretch', 'hand_to_heart']:
                    frame(f'{outfit}-{side}-{name}', outfit, name, side, -22 if side == 'R' else 22, 0, 1, None, 'bust')
        assert not page.audit, page.audit
        return dict(frames=len(shots), poses=shots)
    finally:
        page.close()
