// Opt-in overlay. Never loads a second renderer or captures pointer input.
(() => {
  const colors={crown:'#f6b35f',cheek:'#ff769c',sideHair:'#40e0ef',backHair:'#909afb',
    shoulder:'#ffaa48',sleeve:'#8bfcaa',belt:'#cd90ff',armor:'#c5d1ff',hem:'#ffacde',waist:'#ffffff'};
  window.inspectRig = function(a,st) {
    if(!a.rigOptions.inspect&&!a.stage?.showJoints) {
      if(a.inspector){ a.inspector.remove();a.inspector=null; }
      return;
    }
    const rect=a.canvas.getBoundingClientRect(),w=rect.width,h=rect.height;
    if(!a.inspector) {
      const el=document.createElement('canvas');
      el.style.cssText='position:fixed;z-index:5;pointer-events:none';
      el.setAttribute('aria-hidden','true');
      document.body.appendChild(el);
      a.inspector=el;
    }
    const el=a.inspector;
    Object.assign(el.style,{left:rect.left+'px',top:rect.top+'px'});
    if(el.width!==Math.round(w)||el.height!==Math.round(h)){el.width=w;el.height=h;}
    const g=el.getContext('2d'),sy=h*a.cam.zoom,sx=sy*a.currentChar.aspect;
    const ox=w/2+h*(a.cam.x+a.charPos.x)-sx/2+(a.stage?.shift[0]||0)*sy/1536,oy=h*(.5-a.cam.y-a.charPos.y)-sy/2+(a.stage?.shift[1]||0)*sy/1536;
    g.clearRect(0,0,w,h);
    if(a.stage?.showJoints){
      DailyLayers.paint(a,g,ox,oy,sy/1536);
      if(!a.rigOptions.inspect)return;
    }
    function dot(u,v,r,color){
      g.beginPath();g.arc(ox+u*sx,oy+v*sy,r,0,Math.PI*2);g.fillStyle=color;g.fill();
    }
    for (const l of a.layers) {
      if(!l.visible||l.opacity<.05) continue;
      const m=l.mesh,b=m.baseUV,p=m.deformedPos;
      // Region samples follow the drawn surface and share the input classifier.
      // Draw rear layers first. Only opaque samples receive a coloured dot.
      if(a.currentChar.garmentRig && l.cropped && l.alphaMap &&
         ['front_hair','back_hair','head_base','body_base','neck'].includes(l.deformType)){
        const [x0,y0,x1,y1]=l.bbox, alpha=l.alphaMap;
        for(let row=0;row<=m.rows;row+=2)for(let col=0;col<=m.cols;col+=2){
          const j=2*(row*(m.cols+1)+col);
          const x=Math.round((b[j]-x0)/(x1-x0)*(alpha.w-1));
          const y=Math.round((b[j+1]-y0)/(y1-y0)*(alpha.h-1));
          if(alpha.alpha[y*alpha.w+x]>26){
            const part=AvatarInput.region(a.currentChar,l,b[j],b[j+1]).part;
            dot(p[j],p[j+1],1.7,(colors[part]||'#ffffff')+'bb');
          }
        }
      }
      if(l.deformType==='body_base'&&a.garmentRig){
        for(let i=0;i<b.length;i+=2){
          const [x0,y0,x1,y1]=l.bbox, alpha=l.alphaMap;
          const x=Math.floor((b[i]-x0)/(x1-x0)*(alpha.w-1));
          const y=Math.floor((b[i+1]-y0)/(y1-y0)*(alpha.h-1));
          if(!(alpha.alpha[y*alpha.w+x]>26))continue;
          const wt=a.garmentRig.weights(l,b[i],b[i+1]);
          const flex=Math.max(wt.sleeve||0,wt.ornament||0,wt.hem||0);
          dot(p[i],p[i+1],1+flex*2,flex>.01?'#7cffbe9a':'#bbbeff4a');
        }
      }
      if(l.material==='shoulder' && a.currentChar.garmentRig){
        const anchor=a.currentChar.garmentRig[l.side].ornament;
        const [u,v,u1,v1]=l.bbox;
        const col=Math.round(m.cols*(anchor.x-u)/(u1-u));
        const row=Math.round(m.rows*(anchor.y-v)/(v1-v));
        const j=2*(row*(m.cols+1)+col);
        dot(p[j],p[j+1],6,'#0a0a20');
        dot(p[j],p[j+1],4,colors.shoulder);
      }
      if(l.deformType==='front_hair'||l.deformType==='back_hair'){
        const marks=a.hairRig?.markers?.[l.id];
        if(!Array.isArray(marks))continue;
        for(const [x,y] of marks){
          let index=0,best=Infinity;
          for(let j=0;j<b.length;j+=2){
            const d=(b[j]-x)**2+(b[j+1]-y)**2;
            if(d<best){index=j;best=d;}
          }
          dot(p[index],p[index+1],3,'#00ffff');
        }
      }
    }
    const c=st.contact;
    if(c)dot(c.liveU,c.liveV,6,colors[c.part]||'#fff');
    const hover=a.pickContact?.((rect.width*(a.pointer.nx+1)*.5-ox)/sx,(rect.height*(a.pointer.ny+1)*.5-oy)/sy);
    const hit=c||hover;
    if(hit && !c)dot(hover.grabU,hover.grabV,5,colors[hit.part]||'#fff');
    g.font='14px monospace';
    const msg=[hit?.layerId,hit?.part,hit?.side,c?.phase].filter(Boolean).join(' / ')||'–';
    g.fillStyle='#0b051cdd';g.fillRect(10,h-89,Math.min(485,w-20),45);
    g.fillStyle='#fff';g.fillText(msg,19,h-71);
    g.fillText('head '+(st.faceX*30).toFixed(1)+'   shoulder '+(st.bodyX*15).toFixed(1)+'   waist '+((st.waistX||0)*15).toFixed(1),19,h-52);
  };
})();
