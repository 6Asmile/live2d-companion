"""Compare opaque and transparent WebGL pixels with live pointer hits.
Avoid ambiguous antialiased edges and use the same integer crop origin as
drawImage, including when the sidebar makes the framebuffer an odd width.
"""
PICK = r"""
  const hits={solid:0,missed:0,blank:0,extra:0,frames:0};
  function probe(layer,rgba,frame){
    const prior=s.drawList;
    s.drawList=[layer];
    const r=src.getBoundingClientRect();
    const dx=Math.floor((src.width-w)/2),dy=Math.floor((src.height-h)/2);
    try{
      for(let x=1+frame%6;x<w;x+=7)for(let y=1+(frame*3)%6;y<h;y+=7){
        const alpha=rgba[4*(y*w+x)+3];
        if(alpha>1&&alpha<235)continue;
        const p=v.screenToCharUV(r.left+(dx+x+.5)*r.width/src.width,r.top+(dy+y+.5)*r.height/src.height);
        const hit=v.pickContact(p.u,p.v);
        if(alpha>=235){
          hits.solid++;
          if(hit?.layerId!==layer.id)hits.missed++;
        }else{
          hits.blank++;
          if(hit)hits.extra++;
        }
      }
      hits.frames++;
    }finally{s.drawList=prior;}
  }
"""

def verify(hits):
    assert hits['solid']>1000 and hits['blank']>1000,hits
    assert hits['missed']/hits['solid']<.001,hits
    assert hits['extra']/hits['blank']<.0007,hits
