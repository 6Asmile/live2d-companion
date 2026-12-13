// Celeste has a three-quarter stance. Project her original texture coordinates
// onto the frontal clothing patterns; no retouching or replacement illustration.
// Each seam row is [source y, bound y, source centre, horizontal scale].
'use strict';
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
module.exports=async function register({canvas,src,loadImage,record,Path2D}){
  const folder=path.join(src,'forge');
  const {layers}=JSON.parse(fs.readFileSync(path.join(folder,'layers.json')));
  const images={};
  await Promise.all(Object.keys(layers).map(async id=>{
    const bytes=fs.readFileSync(path.join(folder,id+'.webp'));
    if(crypto.createHash('sha256').update(bytes).digest('hex')!==layers[id].sha256)
      throw Error('Celeste source mismatch: '+id);
    images[id]=await loadImage(bytes);
  }));
  const d=1.5;
  function piece(name,inputs,rows,{width=608,origin=305,start=577,end=1454,mask=null,flip=false,bodice=false}={}){
    const source=images[inputs[0]],sw=source.width,sh=source.height;
    const card=canvas(sw,sh),p=card.getContext('2d');
    if(mask)p.clip(new Path2D(mask));
    for(const input of inputs){
      const a=layers[input],b=layers[inputs[0]];
      p.drawImage(images[input],a.x-b.x,a.y-b.y);
    }
    const out=canvas(Math.round(width*d),Math.round((end-start)*d)),g=out.getContext('2d');
    g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
    if(flip){g.translate(out.width,0);g.scale(-1,1);}
    let j=1;
    for(let i=0;i<out.height;i++){
      const y=(i+.5)/d+start;
      if(y<rows[0][1]||y>=rows.at(-1)[1])continue;
      while(j+1<rows.length&&rows[j][1]<y)j++;
      const a=rows[j-1],b=rows[j],t=(y-a[1])/(b[1]-a[1]);
      const mix=k=>a[k]+(b[k]-a[k])*t;
      const h=Math.max(.95,(b[0]-a[0])/(b[1]-a[1])/d);
      const scale=mix(3)*d;
      // De-skew the far strap by its 48 px missing lead, leaving the
      // original line work intact where each strap enters the piping.
      if(name==='top'&&mix(0)<181){
        const sy=mix(0),v=Math.min(1,sy/181);
        const rightY=sy+46*(1-v);
        g.drawImage(card,0,sy-h/2,250,h,origin*d-mix(2)*scale,i,250*scale,1);
        g.drawImage(card,250,rightY-h/2,sw-250,h,origin*d+(250-mix(2))*scale,i,(sw-250)*scale,1);
        continue;
      }
      g.drawImage(card,0,mix(0)-h/2,sw,h,origin*d-mix(2)*scale,i,sw*scale,1);
    }
    const binding=bodice?{}:{origin:[origin*d,-start*d],bindScale:[1/d,1/d]};
    record('celeste_'+name,out,{sheet:'forge/'+inputs[0],inputs,seams:rows,...binding});
  }
  const blouse=[[0,644,254,.579],[48,667,263,.582],[130,710,277,.595],[184,735,278,.645],
    [210,749,273,.691],[247,776,269,.799],[291,819,269,.842],[360,880,267,.838],[432,932,252,.817],
    [508,1005,236,.79],[565,1067,224,.79],[631,1145,216,.794]];
  piece('top',['camisole','detail'],blouse,{bodice:true});
  // All bodice layers use precisely the same grid, including transparent
  // margins. The knot lands on the scoop seam and the pendant just above it.
  piece('bow',['bow'],[[0,738,73,.736],[149,846,73,.736]],{bodice:true});
  piece('necklace',['necklace'],[[0,626,108,.497],[41,652,110,.796],[94,687,121,.887],[170,731,133,.932]],{bodice:true});
  piece('skirt',['skirt'],[[0,-60,531,.963],[38,-34,529,.959],[98,13,521,.932],
    [203,94,500,.856],[361,229,475,.846],[512,365,456,.795],[662,503,450,.783],
    [819,648,455,.772]],{width:752,origin:376,start:-60,end:648,
        mask:'M0 0H920V773 Q860 797 808 786 Q772 807 717 799 Q658 819 609 805 Q551 821 516 810 Q477 820 425 809 Q357 823 324 804 Q269 812 226 799 Q183 808 146 791 Q85 799 0 765Z'});
  // Retain the original buttoned band, and the left buttonhole band which
  // was painted into the left sleeve. Keep both free below the waist.
  piece('right',['placket'],[[0,726,-113,.92],[112,804,-121,.866],[261,921,-129,.809],
    [391,1017,-131,.80],[543,1145,-150,.692],[679,1268,-176,.65],[800,1366,-218,.65]],{bodice:true,
      mask:'M88 0 L137 0V741Q107 759 54 711L0 420V94Z'});
  piece('left',['left'],[[0,641,556,.84],[88,684,578,.807],[238,790,580,.79],
    [400,927,566,.78],[521,1028,532,.80],[680,1160,529,.80],[812,1288,505,.80],[902,1365,471,.75]],
    {bodice:true,mask:'M387 6 L440 0 V574 L378 603 L350 710 L208 839 Q176 848 158 818 Q246 757 317 508 Q351 342 365 221 L371 102Z'});
  // Separate cut for each side: preserve the relaxed fold of the right
  // shoulder. A short overlap at the elbow survives flexion and extension.
  piece('upperL',['left'],[[0,-65,367,.9],[65,-38,327,.87],[161,24,310,.89],
    [287,112,282,.915],[479,259,244,.89],[599,350,217,.86],[691,406,197,.79]],
    {mask:'M0 0H398 L377 97 Q368 279 319 523 C271 732 127 742 93 589 L0 520Z',width:244,origin:122,start:-65,end:406});
  piece('lowerL',['left'],[[527,-58,235,.83],[609,-6,216,.82],[683,42,194,.794],[779,115,155,.793],
    [893,181,111,.745],[971,239,96,.712],[1036,279,91,.731],[1129,342,69,.74]],
    {width:235,origin:117.5,start:-58,end:342,mask:'M0 674 Q200 391 273 662 L221 791 L188 985 L141 1129 H0Z'});
  piece('upperR',['right'],[[0,19,78,1.22],[65,47,87,1.31],[131,91,84,1.30],
    [217,150,78,1.31],[359,254,78,1.28],[508,353,82,1.21],[570,406,92,1.18]],
    {width:244,origin:122,start:19,end:406,mask:'M0 0H216V444 C170 613 42 598 0 502Z'});
  piece('lowerR',['right'],[[424,-57,81,1.18],[521,9,84,1.13],[601,61,107,1.07],
    [707,148,120,1],[780,207,122,.90],[828,245,120,.88],[927,329,122,.868],[954,340,116,.875]],
    {mask:'M30 556 Q102 311 205 557 L218 950 H90 L80 827 L46 726 L31 624Z',width:234,origin:117,start:-57,end:340});
  for(const key of ['earL','earR','spray']){
    const source=images[key],out=canvas(source.width,source.height);
    out.getContext('2d').drawImage(source,0,0);
    record('celeste_'+key,out,{sheet:'forge/'+key});
  }
};
