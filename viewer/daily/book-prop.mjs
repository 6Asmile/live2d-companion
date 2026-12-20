// Follow a material point on the articulated index, including finger curl,
// costume offsets and both camera transforms. All distances are CSS pixels.
const clamp=x=>Math.max(0,Math.min(1,x));
const fade=x=>clamp(x)**2*(3-2*clamp(x));
const mix=(a,b,t)=>a+(b-a)*t;
const anchors=new WeakMap();
export function fingertip(layer){
  const m=layer.mesh,uv=m.baseUV,pos=m.deformedPos;
  let i=anchors.get(m);
  if(i===undefined){
    const [,x,y]=window.DailyDigits.joints.point[0];
    let best=Infinity;
    for(let k=0;k<uv.length;k+=2){
      const d=(uv[k]-x)**2+(uv[k+1]-y)**2;
      if(d<best){best=d;i=k;}
    }
    anchors.set(m,i);
  }
  return [pos[i]*1024,pos[i+1]*1536];
}
function screen(v,rect,x,y){
  const {cam,charPos,stage,canvas}=v;
  const scale=rect.width*canvas.height/canvas.width;
  return [
    rect.left+rect.width*.5+scale*(charPos.x+cam.x+(stage.shift[0]/1536+(x/1024-.5)*v.currentChar.aspect)*cam.zoom),
    rect.top+rect.height*(.5-charPos.y-cam.y+(stage.shift[1]+y-768)*cam.zoom/1536)
  ];
}
export class BookProp {
  stop(){
    if(this.viewer&&this.viewer.onRoomFrame===this.tick)this.viewer.onRoomFrame=null;
    if(this.node)this.node.remove();
    this.node=this.viewer=this.contact=null;
    const end=this.end;this.end=null;end?.();
  }
  open(v,hand,spot,image,end){
    this.stop();this.end=end;
    this.viewer=v;
    const node=this.node=document.createElement('div');
    node.setAttribute('aria-hidden','true');
    node.style.cssText='position:absolute;pointer-events:none;left:0;top:0;transform-origin:0 0;opacity:0';
    node.innerHTML=paper;
    const svg=node.firstElementChild;
    const post=svg.querySelector('[data-post]'),base=svg.querySelector('[data-base]');
    const leaf=svg.querySelector('[data-leaf]'),fold=svg.querySelector('[data-fold]');
    const shade=svg.querySelector('[data-shadow]'),tip=svg.querySelector('[data-tip]');
    const ribbon=svg.querySelector('[data-ribbon]'),glaze=svg.querySelector('[data-glaze]');
    const environment=document.getElementById('app').dataset.environment;
    const light=v.stage.performance?.light;
    node.dataset.light=light==='original'&&environment==='rain_study'?'moon':light||'original';
    svg.querySelector('image').setAttribute('href','assets/asuna/daily/scenes/thumb_'+image+'.webp');
    node.id='open-volume';
    if(hand.carryBook){
      svg.querySelector('[data-stand]').remove();
      for(const layer of [leaf,fold,shade,tip,glaze])layer.remove();
    }
    document.getElementById('stage-frame').before(node);
    const side=hand.side,sign=side==='L'?-1:1;
    v.onRoomFrame=this.tick=()=>{
      const stage=v.stage;
      if(!stage||stage.action!==hand||stage.quiet||!['full','bust'].includes(v.cameraMode)){
        if(stage?.action===hand&&hand.carryBook)hand.hold=false;
        return this.stop();
      }
      const p=hand.t/hand.duration;
      const rect=v.canvas.getBoundingClientRect(),k=rect.height*v.cam.zoom/1536;
      const lift=fade((p-.025)/.29)*fade((.953-p)/.27);
      const shoulder=stage.arms[side].S;
      const palm=stage.arms[side].palm;
      const [cx,cy]=hand.carryBook?screen(v,rect,palm[0]-sign*6,palm[1]-15):
        screen(v,rect,shoulder[0]+sign*329,shoulder[1]+392);
      const scale=mix(spot.rx/140,k,lift);
      const x=mix(spot.x,cx,lift),y=mix(spot.y,cy,lift);
      node.style.transform='translate('+(x-160*scale)+'px,'+(y-82*scale)+'px) scale('+scale+')';
      node.style.opacity=String(fade(lift*1.65));
      // Bookmark trails the cover as the hand rises. Lighting treats the
      // pages, cover and stand as one prop throughout the transition.
      ribbon.setAttribute('transform','rotate('+(sign*8*Math.sin(p*Math.PI*2)*lift)+' 111 111)');
      if(hand.carryBook)return;
      const ground=82+2376-shoulder[1]-392;
      post.setAttribute('transform','translate(0 138) scale(1 '+Math.max(.1,(ground-150)/100)+')');
      base.setAttribute('transform','translate(0 '+ground+')');
      const layer=stage.drawList.find(l=>l.slot==='hand'&&l.side===side&&l.pose==='point');
      const u=fade((p-.355)/.274),dir=sign*hand.pageTurn;
      const at=layer&&screen(v,rect,...fingertip(layer));
      const touch=at?fade((p-.31)/.05)*fade((.698-p)/.046):0;
      const a=mix(160+dir*118*(2*u-1),at?160+(at[0]-x)/scale:160,touch);
      const b=mix(87,at?82+(at[1]-y)/scale:87,touch);
      // Keep the top and bottom arcs parallel as the sheet crosses the spine.
      const bend=Math.sin(u*Math.PI);
      const roll=(a+160)*.5+dir*31*bend;
      const crown=Math.min(35,b-46)-14*bend;
      const outline='M160 35 Q'+roll+' '+crown+' '+a+' '+(b-46)+' L'+a+' '+b+' Q'+roll+' '+(b+12)+' 160 124Z';
      leaf.setAttribute('d',outline);
      // One face rolls into shade. Swapping fills at the halfway point
      // used to flash a dark edge across the sheet.
      const turn=fade((u-.2)/.62);
      shade.setAttribute('d',outline);
      glaze.setAttribute('d',outline);
      glaze.setAttribute('opacity',.54*turn);
      shade.setAttribute('transform','translate('+(dir*bend*12)+' '+(bend*11)+')');
      shade.setAttribute('opacity',.12+.23*bend);
      tip.setAttribute('cx',a+2);tip.setAttribute('cy',b+5);
      tip.setAttribute('opacity',.48*touch);
      fold.setAttribute('d','M160 124 Q'+roll+' '+(b+12)+' '+a+' '+b);
      this.contact=touch===1?{x:a,y:b,phase:p,side,tip:at}:null;
    };
  }
}

const paper=`<svg width="320" height="180" viewBox="0 0 320 180" style="overflow:visible;display:block">
  <defs>
    <linearGradient id="paper-lit" x2="0" y2="1"><stop stop-color="#fff3d0"/><stop offset="1" stop-color="#e1bc8c"/></linearGradient>
    <linearGradient id="paper-shade"><stop stop-color="#a47453"/><stop offset=".32" stop-color="#f1cf9e"/><stop offset=".87" stop-color="#fae4bd"/><stop offset="1" stop-color="#c3966d"/></linearGradient>
    <radialGradient id="desk-shade"><stop stop-color="#220f09" stop-opacity=".67"/><stop offset="1" stop-color="#220f09" stop-opacity="0"/></radialGradient>
    <linearGradient id="gutter">
      <stop stop-color="#60341c" stop-opacity="0"/><stop offset=".49" stop-color="#5c351f" stop-opacity=".38"/>
      <stop offset=".56" stop-color="#57311b" stop-opacity=".26"/><stop offset="1" stop-color="#a06533" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="gold-edge" x2="0" y2="1">
      <stop stop-color="#985c2f"/><stop offset=".55" stop-color="#f0cf82"/><stop offset="1" stop-color="#965731"/>
    </linearGradient>
    <pattern id="ink-row" width="100" height="13" patternUnits="userSpaceOnUse"><path d="M4 3h84M4 8h62m4 0h19" stroke="#79543d" stroke-width="1.4" opacity=".62"/></pattern>
  </defs>
  <ellipse fill="url(#desk-shade)" cx="157" cy="126" rx="176" ry="49"/>
  <g data-stand="" stroke="#3b241a" stroke-width="2">
    <g data-post="" stroke="none">
      <rect x="145" width="30" height="100" fill="#312017"/>
      <rect x="149" width="19" height="100" fill="#65422c"/>
      <rect x="152" width="3" height="100" fill="#986945"/>
    </g>
    <g data-base="">
      <ellipse rx="145" ry="26" cx="160" cy="0" fill="url(#desk-shade)" stroke="none"/>
      <path fill="#573422" d="M143 -72H177L180 -34Q184 -20 256 -15L266 -5H54L64 -15Q135 -20 140 -34Z"/>
      <path stroke="#bc8655" fill="none" d="M142 -65H178M144 -56H176M67 -14Q139 -19 145 -34M62 -10H257"/>
    </g>
    <path fill="#563724" d="M74 136L147 210H173L246 136H219L162 181L101 136Z"/>
    <path fill="#9b6740" d="M20 119L300 119L307 133Q302 142 294 142H28Q15 141 13 134Z"/>
    <path stroke="#cb9562" fill="none" d="M21 135H299M90 144L148 201M230 144L173 201"/>
    <circle cx="159" cy="142" r="5" fill="#e1b569"/>
  </g>
  <path fill="#59372b" stroke="#2b1c16" stroke-width="3" d="M31 43L289 43L314 133Q235 126 175 144Q160 152 145 144Q78 128 6 133Z"/>
  <path fill="url(#gold-edge)" stroke="#533a2f" stroke-width="2" d="M10 111L310 111L310 128Q210 121 160 140Q90 119 10 128Z"/>
  <path d="M11 119Q90 111 160 130Q230 111 309 119M11 123Q84 115 160 135Q225 115 309 123" stroke="#693616" fill="none" opacity=".6"/>
  <path fill="url(#paper-lit)" stroke="#876345"  stroke-width="2" d="M12 115L34 25Q110 12 160 35Q211 12 286 25L308 115Q216 103 160 124Q94 103 12 115Z"/>
  <path d="M127 26Q141 28 160 35Q178 28 193 26L199 115Q179 118 160 124Q142 118 121 115Z" fill="url(#gutter)"/>
  <path d="M160 35V124" stroke="#7c4e2b" stroke-width="2"/>
  <path d="M165 35L164 119M17 111Q100 101 153 118M167 118Q250 101 302 111" fill="none" stroke="#fff7df" opacity=".83" stroke-width="2"/>
  <path d="M40 37Q96 28 147 45M175 45Q219 30 278 37" stroke="#a97436" stroke-width="2" fill="none"/>
  <path d="M40 42L139 49L143 102L28 95Z" fill="url(#ink-row)"/>
  <path d="M173 43H279V98H173Z" stroke="#b17a3c" fill="#855335"/>
  <path d="M176 102H272M202 106H246M56 100H114" stroke="#87542f" opacity=".7"/>
  <image x="176"  y="46" width="100" height="49" preserveAspectRatio="xMidYMid slice" opacity=".78"/>
  <g data-ribbon=""><path d="M109 110L104 151L116 144L126 153L124 112Z" fill="#8a2d26" stroke="#551926"/>
    <path d="M112 112L108 146L116 140L123 147L121 113" stroke="#d39c60" fill="none"/>
    <path d="M116 122l3 5-3 5-3-5Z" fill="#f0c67e"/>
  </g>
  <path data-shadow="" fill="#57341d"/>
  <path data-leaf="" fill="url(#paper-lit)" stroke="#936d4c" stroke-width="1.4"/>
  <path data-glaze="" fill="url(#paper-shade)"/>
  <ellipse data-tip="" rx="23" ry="10" fill="url(#desk-shade)"/>
  <path data-fold="" fill="none" stroke="#fff7d4" stroke-width="2"/>
</svg>`;
