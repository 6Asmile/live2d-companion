// Register ImageGen cutting sheets to the existing stage joint coordinates.
// Coordinates below are measured on the original transparent sources, not
// on a screenshot. A change of artwork must also update these landmarks.
'use strict';
const path=require('node:path');
module.exports=async function pack({canvas,loadImage,src,record,scaleTo,measure,handSpecs,Path2D,images,paint}){
  const file=name=>loadImage(path.join(src,'atelier',name+'.png'));
  // Overlapping rectangular cell bounds are normal in a tightly packed
  // atlas. Retain only the principal ink island and its antialias pixels.
  function island(cv){
    const g=cv.getContext('2d'),w=cv.width,h=cv.height,n=w*h;
    const raw=g.getImageData(0,0,w,h),d=raw.data;
    const mask=new Int32Array(n),queue=new Int32Array(n);
    let count=0,largest=0,ink=0;
    for(let i=0;i<n;i++){
      if(mask[i]||d[4*i+3]<67)continue;
      queue[0]=i;mask[i]=++count;
      let r=1;
      for(let j=0;j<r;j++){
        const v=queue[j];
        for(const k of [v-1,v+1,v-w,v+w]){
          if(!mask[k]&&d[4*k+3]>=67){mask[k]=count;queue[r++]=k;}
        }
      }
      if(r>largest){largest=r;ink=count;}
    }
    if(largest<500)throw Error('Missing cut');
    for(let i=0;i<n;i++){
      if(d[4*i+3]&&mask[i]!==ink&&mask[i-1]!==ink&&mask[i+1]!==ink&&
         mask[i-w]!==ink&&mask[i+w]!==ink)d[4*i+3]=0;
    }
    g.putImageData(raw,0,0);
  }
  const cell=(img,box,turn=false,clip)=>{
    const [x,y,r,b]=box,w=r-x,h=b-y;
    const cv=canvas(w,h),ctx=cv.getContext('2d');
    ctx.save();
    if(turn){ctx.translate(w,h);ctx.scale(-1,-1);}
    ctx.translate(-x,-y);
    if(clip)ctx.clip(new Path2D(clip));
    ctx.drawImage(img,0,0);
    ctx.restore();
    island(cv);
    return cv;
  };
  // Wrist extension, axis and recognizable side of the hand in the source.
  // A hanging drawing needs a half turn, never a horizontal reflection.
  // The rig then rotates all the drawings from the same vertical axis.
  async function palms(){
    const boards={Hands:await file('Hands'),Gestures:await file('Gestures')};
    const registry=[
      // source, column, pose, bounds, wrist center, finger length, view
      ['Hands',0,'hang',[128,10,390,707],286,101,158,'radial'],
      ['Hands',1,'drape',[641,10,981,712],801,102,160,'dorsal'],
      ['Hands',2,'easy',[1146,12,1493,717],1343,106,158,'palm'],
      ['Hands',3,'gather',[1689,12,2056,670],1892,106,145,'dorsal'],
      ['Gestures',0,'pep',[71,94,476,715],299,605,113,'dorsal'],
      ['Gestures',2,'comb',[1147,9,1538,716],1277,611,160,'dorsal']
    ];
    for(const [sheet,index,pose,box,wx,wy,length,view] of registry){
      const down=sheet==='Hands',key='atelier/'+sheet;
      const c=cell(boards[sheet],box,down),x=down?box[2]-wx:wx-box[0],y=down?box[3]-wy:wy-box[1];
      const [wl,wr]=measure(c).list[y];
      const scale=length/y;
      const part=scaleTo(c,c.width*scale*2.62,c.height*scale*2.62);
      const g=part.getContext('2d'),w=part.width,h=part.height;
      // Remap albedo to the same exposed skin swatch as the distal forearm.
      // A smooth alpha overlap keeps the wrist in the cuff as it turns.
      const pixel=g.getImageData(0,0,w,h),d=pixel.data;
      for(let k=0;k<d.length;k+=4){
        if(d[k+3]===0)continue;
        const light=Math.max(0,Math.min(1,(d[k]-94)/149));
        d[k]+=light*6;d[k+1]+=light*20;d[k+2]+=light*24;
      }
      g.putImageData(pixel,0,0);
      const ramp=g.createLinearGradient(0,h*.889,0,h*.981);
      ramp.addColorStop(0,'#fff');ramp.addColorStop(1,'#ffffff00');
      g.globalCompositeOperation='destination-in';g.fillStyle=ramp;g.fillRect(0,0,w,h);
      handSpecs.push([key,index,pose,'R',x,y,length]);
      record('palm_'+pose,part,{sheet:key,box,anatomy:'R',view,rotated:down,origin:[x*w/c.width,y*h/c.height],
            scale:c.height*scale/h,wrist:(wr-wl)*scale/2});
    }
  }
  await palms();
  // Each seam line maps a source scanline to a height and horizontal
  // gauge on the figure. Mapping once, while packing, keeps the resulting
  // file a single editable PNG with the same UVs as other pattern pieces.
  const ctx=c=>c.getContext('2d');
  function panel(img,id,sheet,box,axis,keys,options={}){
    const torso=id.endsWith('_top'),quad=cell(img,box,false,options.clip);
    const d=options.density||1.5;
    const y0=torso?577:keys[0][1],y1=torso?1454:keys.at(-1)[1];
    const width=torso?608:options.width,dx=torso?305:width/2;
    const cv=canvas(Math.ceil(width*d),Math.ceil((y1-y0)*d)),g=ctx(cv);
    g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
    let j=1;
    for(let row=0;row<cv.height;row++){
      const y=y0+(row+.5)/d;
      if(y<keys[0][1]||y>keys.at(-1)[1])continue;
      while(j<keys.length-1&&y>keys[j][1])j++;
      const a=keys[j-1],b=keys[j],t=(y-a[1])/(b[1]-a[1]);
      const step=(b[0]-a[0])/(b[1]-a[1])/d;
      const from=a[0]+(b[0]-a[0])*t-box[1],scale=(a[2]+(b[2]-a[2])*t)*d;
      const x=(a[3]??axis)*(1-t)+(b[3]??axis)*t;
      const h=Math.max(1,step);
      g.drawImage(quad,0,from-h/2,quad.width,h,dx*d-(x-box[0])*scale,row,quad.width*scale,1);
    }
    const layout=torso?{}:{origin:[dx*d,-y0*d],bindScale:[1/d,1/d]};
    record(id,cv,{sheet:'atelier/'+sheet,box,seams:keys,axis,...layout});
  }
  async function garments(){
    const gold=await file('Amber'),blue=await file('Iris'),day=await file('Daywear');
    // A crescent of transparency inside the standing collar seats the
    // neck into the cloth. Remove only the hidden rear lip, not the piping.
    panel(gold,'amber_top','Amber',[15,90,406,787],211,[
      [90,579,.93],[150,635,.95],[198,658,1.02],[299,755,1.015],[383,820,1.038],
      [507,949,1.012],[537,977,1.058],[615,1042,1.13],[692,1124,1.12],[737,1160,.994]
    ],{clip:'M0 76H134 Q137 135 210 142 Q281 125 289 77 H421 L410 366 L377 430 L337 499 L327 544 L344 638 L377 701 L328 765 L0 791Z'});
    panel(gold,'amber_skirt','Amber',[337,61,1292,972],816,[
      [61,-49,.983],[106,-20,.996],[164,40,1],[254,121,.92],[414,270,.862],
      [620,436,.803],[783,572,.778],[972,720,.799]
    ],{width:784,clip:'M395 11 H1288V985H329 V767 L376 708 L395 621 L389 565 L385 517 L426 445Z'});
    panel(gold,'amber_upper','Amber',[1273,37,1532,388],1401,[
      [37,-82,.74],[105,-15,.72],[202,112,.722],[290,264,.735],[351,355,.87],[388,400,.9]
    ],{width:204});
    panel(gold,'amber_lower','Amber',[1276,411,1520,956],1397,[
      [411,-42,1],[458,2,.94],[531,53,.77],[668,150,.716],[794,223,.691],
      [835,254,.81],[911,302,.77],[956,334,.69]
    ],{width:193});
    panel(blue,'iris_top','Iris',[16,57,452,865],232,[
      [57,581,.87],[121,627,.91],[188,662,.938],[314,767,.881],[392,821,.888],
      [528,933,.835],[576,977,.884],[658,1051,.934],[717,1110,.953],[768,1161,.951]
    ],{clip:'M0 43H142 Q151 103 236 152 Q309 104 317 43 H458V833H0Z'});
    panel(blue,'iris_skirt','Iris',[430,6,1368,891],899,[
      [6,-47,1],[97,24,.997],[238,141,.908],[398,287,.827],[557,461,.775],
      [696,625,.803],[891,817,.872]
    ],{width:829});
    panel(blue,'iris_upper','Iris',[1437,5,1675,365],1555,[
      [5,-81,.726],[67,-19,.7],[155,91,.68],[285,282,.636],[331,358,.625],[365,401,.61]
    ],{width:181});
    panel(blue,'iris_lower','Iris',[1365,371,1751,889],1556,[
      [371,-46,1.18],[422,3,1.07],[503,77,.792],[605,139,.64],[790,253,.555],[889,328,.57]
    ],{width:232});
    panel(day,'pearl_top','Daywear',[204,5,560,552],381,[
      [5,615,1.032],[48,659,1.022],[189,816,1.176],[246,866,1.148],[359,980,1.058],
      [411,1067,1.022],[445,1098,.959],[517,1166,.954]
    ]);
    panel(day,'pearl_skirt','Daywear',[69,580,694,1079],382,[
      [580,-45,1.04],[642,9,1.058],[718,84,1.014],[832,166,.93],
      [965,283,.868],[1079,373,.842]
    ],{width:562});
    panel(day,'lilac_top','Daywear',[893,12,1263,553],1076,[
      [12,625,1.012],[55,660,1.02],[174,778,1.109],[226,851,1.098],[339,965,1.061],
      [397,1042,1.015],[459,1102,.938],[522,1170,.934]
    ]);
    panel(day,'lilac_skirt','Daywear',[754,594,1397,1079],1077,[
      [594,-43,.977],[651,15,1.012],[789,162,1.01],[908,278,.937],[1079,428,.934]
    ],{width:615});
    // Two independently cut, fully lined silk sets. Preserve the natural
    // highlight contours at the side seams and broaden below the waistband.
    const satin=await file('Satine'),jade=await file('Porcelain');
    panel(satin,'satin_top','Satine',[280,1,745,658],512,[
      [1,618,.774],[56,657,.781],[159,745,.82],[246,820,.899],
      [333,898,.905],[434,989,.974],[484,1039,.972],[534,1078,.855],
      [572,1114,.76],[623,1166,.742]
    ]);
    panel(satin,'satin_skirt','Satine',[0,663,1024,1535],511,[
      [663,-44,.99,506],[710,1,.985,505],[803,99,.896,506],
      [961,233,.825,509],[1091,344,.795],[1267,498,.735],[1380,590,.717],[1535,714,.706]
    ],{width:758});
    // Behind the mandarin collar the wearer occupies the opening of the
    // neck. Leave both jade piping lines and the overlap at the frog intact.
    panel(jade,'jade_top','Porcelain',[274,0,749,692],511,[
      [0,579,.839],[65,620,.824],[111,655,.767],[206,739,.815],
      [295,818,.857],[380,896,.889],[479,986,.944,507],[539,1046,.908,507],
      [573,1077,.822,507],[594,1101,.777,507],[665,1161,.751,507]
    ],{clip:'M250 -4 H432 V18 C438 40 493 37 506 93 L519 93 C532 37 585 40 592 18 V-4 H770 V700 H250 Z'});
    panel(jade,'jade_skirt','Porcelain',[0,704,1024,1526],510,[
      [704,-45,.936,505],[747,0,.943,505],[831,86,.873,506],
      [960,209,.807,508],[1122,366,.751],[1256,485,.69],[1401,605,.656],[1526,706,.649]
    ],{width:698,clip:'M0 695 H344 Q504 749 665 695 H1024 V1530 H0 Z'});
    const pairs=await file('Lace');
    panel(pairs,'sock_sun','Lace',[162,9,495,1004],330,[
      [9,68,.532],[168,147,.521],[290,201,.523],[511,317,.497],[819,479,.52],
      [919,551,.495],[1004,608,.477]
    ],{width:191});
    panel(pairs,'sock_moon','Lace',[606,18,947,1005],772,[
      [18,71,.513],[171,146,.503],[310,220,.494],[574,345,.476],[814,478,.487],
      [934,554,.467],[1005,610,.461]
    ],{width:198});
    panel(pairs,'sock_rose','Lace',[1043,428,1368,1006],1200,[
      [428,312,.453],[549,379,.422],[704,450,.425],[850,523,.431],[1006,607,.422]
    ],{width:168});
  }
  await garments();
  async function footwear(){
    const board=await file('Shoes');
    // Insole aperture, visible stocking and the cut that hides the back
    // of the heel. The strap on each Mary Jane is above the knit panel.
    // The mask travels on the same material coordinates as the vamp.
    function shoe(set,pose,box,ankle,span,height,rim,stocking){
      let cut=cell(board,box),g=ctx(cut);
      g.save();g.translate(-box[0],-box[1]);
      g.globalCompositeOperation='destination-out';g.fill(new Path2D(rim));
      g.restore();
      if(stocking){
        g.save();g.translate(-box[0],-box[1]);
        const field=g.createLinearGradient(box[0],0,box[2],0);
        for(const [t,col] of [[0,'#aaa3a1'],[.23,'#dcd4d5'],[.48,'#fffefa'],[.66,'#f0e9e5'],[1,'#a19699']])
          field.addColorStop(t,col);
        g.globalCompositeOperation='source-atop';g.fillStyle=field;
        g.fill(new Path2D(stocking));g.clip(new Path2D(stocking));
        const shade=g.createLinearGradient(0,ankle[1],0,box[3]-68);
        shade.addColorStop(0,'#7f709800');shade.addColorStop(.64,'#7f709813');shade.addColorStop(1,'#563446b9');
        g.fillStyle=shade;g.fillRect(box[0],ankle[1],cut.width,cut.height);
        g.restore();
      }
      const tex=scaleTo(cut,span*2,height*2);
      const origin=[2*span*(ankle[0]-box[0])/cut.width,tex.height-350];
      record(set+'_'+pose,tex,{sheet:'atelier/Shoes',box,origin,bindScale:[.5,.5],pose,stocking});
    }
    shoe('mary','front',[126,5,307,384],[216,85],114,222,
      'M120 -8H315V68 Q217 112 120 68Z',
      'M151 36H266 Q260 97 265 139 Q233 124 166 139 L161 87Z M170 163 Q225 152 264 165 Q280 258 264 259 Q217 254 174 264 Q150 262 170 163Z');
    shoe('mary','turn',[468,6,760,380],[568,85],172,221,
      'M443 4H733V100L616 99 Q565 99 452 60Z',
      'M506 60L641 62L642 127 Q582 131 541 145Z M553 173 Q596 156 670 154 Q690 203 710 247 Q680 256 665 266 Q610 278 586 249 Q564 224 553 173Z');
    shoe('mary','side',[841,19,1249,372],[945,97],235,226,
      'M826 9 H1258 V100 L1006 100 Q937 110 833 80Z',
      'M889 52 L1001 74 L1024 149 L969 162Z M988 190 Q1034 171 1077 160 Q1109 202 1139 246 Q1126 235 1106 269 C1061 272 1049 263 988 190Z');
    shoe('butterfly','front',[131,385,302,785],[216,468],109,221,
      'M117 377 H331 V448 Q203 492 117 448Z',
      'M157 409 H267 Q269 522 277 613 Q283 647 254 643 Q224 653 211 662 Q187 646 168 642 Q145 628 163 568Z');
    shoe('butterfly','turn',[461,388,761,778],[568,477],177,226,
      'M443 367 H766V482 L618 482 Q544 479 444 442Z',
      'M505 406 L665 417 Q678 523 693 604 Q680 609 673 629 Q647 619 611 626 C546 617 561 563 505 406Z');
    shoe('butterfly','side',[834,399,1265,762],[941,488],246,231,
      'M821 387H1270V494 L982 499 Q907 498 817 443Z',
      'M889 402 L1025 440 Q1072 531 1139 626 Q1110 623 1092 642 Q1055 647 1031 623 C971 549 957 493 889 402Z');
    shoe('latte','front',[128,787,309,1197],[215,939],120,278,
      'M118 766 H336 V828 H286 Q214 877 142 828 H118Z');
    shoe('latte','turn',[462,785,774,1190],[559,934],180,270,
      'M448 758 H781V813 L637 840 Q554 846 486 819 H448Z');
    shoe('latte','side',[851,796,1261,1184],[938,943],222,278,
      'M838 775 H1265 V850 L1050 846 Q937 859 849 817 H838Z');
  }
  await footwear();


};
