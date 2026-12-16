/* A live view of the same draw and joint data used by pointer picking. */
((root)=>{
  'use strict';
  const $=id=>document.getElementById(id);
  function controls(viewer,list){
    const stage=viewer.stage,all=viewer.layers.concat(stage.extras);
    const hidden=stage.hiddenParts=new Set();
    const group=document.createElement('details');
    group.className='daily-layer-group';group.open=true;
    const title=document.createElement('summary');title.textContent='身体与衣片';group.append(title);
    const add=(name,match)=>{
      const layers=all.filter(match);
      if(!layers.length)return;
      const row=document.createElement('label');row.className='layer-item';
      row.dataset.part=layers[0].part||layers[0].id;
      const left=document.createElement('span');left.className='layer-left';
      const input=document.createElement('input');input.type='checkbox';input.checked=true;
      input.onchange=()=>{
        for(const l of layers){if(input.checked)hidden.delete(l.id);else hidden.add(l.id);}
      };
      left.append(input,document.createTextNode(name));
      const count=document.createElement('span');count.className='layer-mesh-tag';
      count.textContent=layers.length+' 层';count.title='含左右侧、备用手型与衣片';
      row.append(left,count);group.append(row);
    };
    const is=(...ids)=>l=>ids.includes(l.part||l.id);
    add('肩与上臂',is('base_upper'));
    add('前臂',is('base_lower'));
    add('右手 · 画面左',l=>l.slot==='hand'&&l.side==='L');
    add('左手 · 画面右',l=>l.slot==='hand'&&l.side==='R');
    add('大腿',is('base_thigh'));add('膝盖',is('base_knee'));
    add('小腿',is('base_shin'));add('脚掌',is('base_foot'));
    add('上装',l=>l.id==='body_base'||l.part?.endsWith('_top'));
    add('月白 · 领结和项链',is('celeste_bow','celeste_necklace'));
    add('月白 · 耳坠和发饰',l=>l.slot==='jewel');
    add('针织前襟',is('celeste_left','celeste_right'));
    add('针织侧片',is('celeste_panels'));
    add('肩饰',l=>l.material==='shoulder');
    add('衣袖与护臂',l=>['cap','fore','sleeve'].includes(l.slot)&&!l.part?.startsWith('base_')||l.role==='knightUpper');
    add('外裙与短裤',l=>l.slot==='skirt'&&l.part!=='cover'||l.part==='practice_shorts');
    add('大腿衣片',is('boot_thigh','sock_thigh'));
    add('护膝',is('knee'));
    add('小腿衣片',l=>l.slot==='shin'&&l.part!=='base_shin');
    add('脚背与训练袜',is('practice_sock','practice_turn','instep_dark','instep_white'));
    add('各角度鞋面',l=>l.slot==='shoe'&&l.role==='shoe'&&!l.part?.startsWith('practice_'));
    add('后摆',l=>l.slot==='tail');add('脚下阴影',l=>l.slot==='shadow');
    const undo=document.createElement('button');undo.type='button';undo.className='mini-btn';undo.textContent='显示全部部件';
    undo.onclick=()=>{hidden.clear();for(const cb of group.querySelectorAll('input'))cb.checked=true;};
    group.append(undo);list.append(group);
    $('daily-joints').checked=$('base-only').checked=$('fit-check').checked=false;
  }
  function reset(stage){
    stage.showJoints=stage.baseOnly=stage.fitCheck=false;
    stage.hiddenParts?.clear();
    $('daily-joints').checked=$('base-only').checked=$('fit-check').checked=false;
    for(const cb of document.querySelectorAll('.daily-layer-group input'))cb.checked=true;
    $('dress-msg').textContent='';
  }
  function paint(viewer,g,ox,oy,z){
    const s=viewer.stage,width=g.canvas.width,height=g.canvas.height;
    const line='#201c2dbe',arms='#ffb6a0',stance='#75e3c4',swing='#f7cb81';
    const point=([x,y])=>[ox+x*z,oy+y*z];
    const active=viewer.contact&&viewer.contact.phase!=='release'?viewer.contact:null;
    const radius=Math.max(3.2,Math.min(6.5,z*11.7));
    function trace(coords,color,alpha=1){
      g.globalAlpha=alpha;
      g.beginPath();
      for(const p of coords)g.lineTo(...point(p));
      g.lineWidth=5;g.strokeStyle=line;g.stroke();g.strokeStyle=color;g.lineWidth=2.3;g.stroke();
      for(const a of coords){
        g.beginPath();g.arc(...point(a),radius,0,Math.PI*2);
        g.fillStyle=color;g.fill();g.lineWidth=2;g.strokeStyle='#2b2435';g.stroke();
      }
      g.globalAlpha=1;
    }
    function pill(x,y,text,ink){
      const w=Math.ceil(g.measureText(text).width)+18;
      if(y<28||y>height-37||x<0||x>width)return;
      x=Math.max(4,Math.min(width-w-5,x-w/2));
      g.beginPath();g.roundRect(x,y-12,w,24,8);g.fillStyle='#191722e8';g.fill();
      g.fillStyle=ink;g.fillText(text,x+9,y+4);
    }
    g.save();g.lineJoin=g.lineCap='round';g.font='600 12px "Microsoft YaHei UI", sans-serif';
    const hips=s.legs.sides.map(leg=>leg.H);
    trace([s.arms.L.S,s.arms.R.S,hips[1],hips[0],s.arms.L.S],'#cfbfde',.56);
    for(const leg of s.legs.sides){
      const a=s.arms[leg.id];
      const current=active&&active.side===leg.id;
      const color=leg.plant?stance:swing;
      trace([leg.H,leg.K,leg.A],color);
      const toe=[leg.toe[0]-s.shift[0],leg.toe[1]-s.shift[1]];
      trace([leg.A,toe],color);
      const floor=oy+(leg.floor-s.shift[1])*z;
      const [x]=point(leg.A);
      g.strokeStyle=color;g.lineWidth=3;
      g.beginPath();g.moveTo(x-15,floor);g.lineTo(x+15,floor);g.stroke();
      trace([a.S,a.E,a.W,a.palm],arms);
      if(current||width>484){
        const [x,y]=point(a.S),ang=Math.round(a.shoulderAngle*180/Math.PI);
        const side=leg.id==='L'?'右':'左';
        pill(x+leg.sign*58,y-21,side+'肩 '+ang+'°',arms);
        if(current&&['hand','elbow','upper','shoulder','wrist','forearm'].includes(active.part)){
          const [u,v]=point(a.E);pill(u+leg.sign*47,v+12,'肘 '+Math.round(a.bend*180/Math.PI)+'°',arms);
        }
      }
      if(current||width>500){
        const [x,y]=point(leg.A);
        pill(x+leg.sign*60,y+9,leg.plant?'支撑':'抬起',color);
      }
    }
    g.restore();
  }
  for(const id of ['base-only','fit-check'])$(id).onchange=e=>{
    const s=root.avatar.stage;if(!s?.daily)return;
    s.baseOnly=e.target.checked;s.fitCheck=s.baseOnly&&id==='fit-check';
    $('base-only').checked=s.baseOnly&&!s.fitCheck;
    $('fit-check').checked=s.fitCheck;
    $('dress-msg').textContent=!s.baseOnly?'':s.fitCheck?'查看缝线与髋膝位置，再点一次换回外装':'拖动短裤一侧的裤脚，松开会复位';
  };
  $('daily-joints').onchange=e=>{if(root.avatar.stage)root.avatar.stage.showJoints=e.target.checked;};
  root.DailyLayers={reset,controls,paint};
})(globalThis);
