import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import rig from '../viewer/head-rig.js';

const definition = fs.readFileSync(new URL('../viewer/asuna.js',import.meta.url),'utf8');
const cfg=JSON.parse(definition.slice(definition.indexOf('(')+1,definition.lastIndexOf(')')));
const {faceCenter:c,faceRx:r,eyeL,eyeR,noseTip,chinTip,mouth}=cfg.landmarks;
function sample(m,x,y,type='head_base',side,config=cfg){
  const b=rig.bind(config,{deformType:type,side,mesh:{vertCount:1,baseUV:[m.x,m.y]}});
  const q=[];
  rig.project(b,rig.pose(config,{faceX:x/30,faceY:y/30}),0,m.x,m.y,q,0);
  return q;
}

test('neutral identity and direction-specific jaw and eye keys',()=>{
  for(const m of [c,noseTip,chinTip,eyeL,eyeR,mouth]){
    assert.deepEqual(sample(m,0,0),[m.x,m.y]);
  }
  for(const sign of [-1,1]){
    const x=sign*22;
    const left=sample(eyeL,x,0,'eye_iris','L')[0],right=sample(eyeR,x,0,'eye_iris','R')[0];
    const tip=sample(noseTip,x,0)[0];
    assert.ok((tip-(left+right)/2)*sign>.09*r);
    assert.ok((tip-sample(mouth,x,0,'mouth_open')[0])*sign>.05*r);
    assert.ok((sample(chinTip,x,0)[0]-c.x)*sign>.16*r);
    const width=side=>Math.abs(sample(cfg.landmarks['eyeOuter'+side],x,0,'eye_sclera',side)[0]
                           -sample(cfg.landmarks['eyeInner'+side],x,0,'eye_sclera',side)[0]);
    const ratio=sign===1?width('R')/width('L'):width('L')/width('R');
    assert.ok(ratio>.59 && ratio<.87);
  }
  const modified=structuredClone(cfg);
  modified.headRig.left.chin=0;
  assert.notEqual(sample(chinTip,-22,0,'head_base',null,modified)[0],sample(chinTip,-22,0)[0]);
  assert.deepEqual(sample(chinTip,22,0,'head_base',null,modified),sample(chinTip,22,0));
});

test('the chin stays near the collar while the features turn and tilt',()=>{
  const h=r*cfg.aspect;
  for(const sign of [-1,1]){
    const x=sign*22, side=sign>0?'L':'R';
    const delta=(m,type)=>{
      const [u,v]=sample(m,x,18,type,side);
      return [sign*(u-m.x)/r,(v-m.y)/h];
    };
    const [chin,lift]=delta(chinTip);
    const [lips]=delta(mouth,'mouth_open');
    const [nose,noseLift]=delta(noseTip);
    assert.ok(chin>.16 && chin<.24 && lift>-.09 && lift<0);
    assert.ok(nose>lips+.08 && lips>chin+.05 && noseLift<lift-.06);
    const [ear]=delta(cfg.landmarks['ear'+side]);
    const [lock]=delta({x:c.x-sign*.61*r,y:c.y+.38*h},'front_hair');
    assert.ok(ear>lock+.04,'the near ear should emerge from behind the lock');
  }
});

test('a deformed pointer round-trips through both halves of a cell',()=>{
  const mesh={cols:1,rows:1,baseUV:[0,0,1,0,0,1,1,1],deformedPos:[.1,0,.9,0,.2,.8,1,.8]};
  for(const [x,y] of [[.1,.25],[.8,.9],[.4,.6],[.5,.5]]){
    const p=rig.pick(mesh,.1+.8*x+.1*y,.8*y);
    assert.ok(Math.hypot(x-p[0],y-p[1])<1e-6);
  }
  assert.equal(rig.pick(mesh,0,0),null);
});

test('surface orientation survives yaw and pitch including combined slider extremes',()=>{
  for(const l of cfg.layers.filter(l=>!['body_base','neck'].includes(l.deformType))){
    const {cols,rows,bbox:[x0,y0,x1,y1]}=l;
    const baseUV=[];
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++)baseUV.push(x0+(x1-x0)*i/cols,y0+(y1-y0)*j/rows);
    const mesh={baseUV,cols,rows,vertCount:baseUV.length/2};
    const b=rig.bind(cfg,{...l,mesh}),pos=new Float32Array(baseUV.length);
    const det=(a,b,c)=>(pos[b]-pos[a])*(pos[c+1]-pos[a+1])-(pos[b+1]-pos[a+1])*(pos[c]-pos[a]);
    const d=2*(cols+1);
    for(let x=-30;x<=30;x+=3)for(let y=-30;y<=30;y+=5){
      const p=rig.pose(cfg,{faceX:x/30,faceY:y/30});
      for(let k=0;k<pos.length;k+=2)rig.project(b,p,k/2,baseUV[k],baseUV[k+1],pos,k);
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const k=j*d+2*i;
        if(!(det(k,k+2,k+d)>0 && det(k+d+2,k+d,k+2)>0)){
          assert.fail(JSON.stringify({id:l.id,x,y,i,j}));
        }
      }
    }
  }
});

test('pitch scales the current eye and lip aperture without reversing vertices',()=>{
  for(const [m,type,side] of [[eyeL,'eye_sclera','L'],[eyeR,'eye_sclera','R'],[mouth,'mouth_open']]){
    const layer={deformType:type,side,mesh:{vertCount:2,baseUV:[m.x,m.y-.02,m.x,m.y+.02]}};
    const b=rig.bind(cfg,layer);
    for(const faceY of [-1,-.6,0,.6,1])for(const faceX of [-1,0,1]){
      const pose=rig.pose(cfg,{faceX,faceY});
      for(const open of [.001,.01,.019,.032,.11,.2,.9,1]){
        const out=[];
        rig.project(b,pose,0,m.x,m.y-.02*open,out,0);
        rig.project(b,pose,1,m.x,m.y+.02*open,out,2);
        const height=out[3]-out[1];
        assert.ok(height>0 && Math.abs(height/(.04*open)-(1+.45*(pose.cy-1)))<1e-9);
      }
    }
  }
});
