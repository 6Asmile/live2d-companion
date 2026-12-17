"""The faster portrait uploads must preserve the source pixels and hit maps."""
from preview import launch


TRACK = """(()=>{
 const bitmap=window.createImageBitmap,close=ImageBitmap.prototype.close;
 const data=window.uploadAudit={created:0,closed:0,loads:0,rejected:0};
 addEventListener('avatar-loaded',()=>++data.loads);
 const sizes=window.imageSizes=new WeakMap();
 const proto=WebGL2RenderingContext.prototype,upload=proto.texImage2D;
 proto.texImage2D=function(...args){
   if(args.length===6)sizes.set(this.getParameter(this.TEXTURE_BINDING_2D),[args[5].width,args[5].height]);
   return upload.apply(this,args);
 };
 window.createImageBitmap=async(...args)=>{
   if(window.rejectSheets){++data.rejected;throw Error('Unsupported bitmap options');}
   const img=await bitmap(...args);
   ++data.created;
   if(window.delaySheet)await window.delaySheet;
   return img;
 };
 ImageBitmap.prototype.close=function(){++data.closed;return close.call(this);};
})()"""

DIGEST = """async ()=>{
 const v=avatar,gl=v.gl,s=v.stage,fb=gl.createFramebuffer();
 const bytes={},maps={},seen=new Set();
 async function hash(buffer){
   const buf=await crypto.subtle.digest('SHA-256',buffer);
   return Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('');
 }
 try{
   for(const l of [...v.layers,...s.extras,{id:'relief',texture:v.relief}]){
     if(l.procedural)continue;
     l.prepare?.();
     if(!l.texture||seen.has(l.texture))continue;
     seen.add(l.texture);
     if(l.alphaMap)maps[l.id]=await hash(l.alphaMap.alpha);
     if(!l.viewAtlas&&l.id!=='relief')continue;
     const [w,h]=imageSizes.get(l.texture),raw=new Uint8Array(w*h*4);
     gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
     gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,l.texture,0);
     gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,raw);
     gl.bindFramebuffer(gl.FRAMEBUFFER,null);
     if(gl.getError())throw Error('Could not read '+l.id);
     bytes[l.id]=await hash(raw);
   }
 }finally{
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(fb);
 }
 return {bytes,maps,audit:uploadAudit};
}"""


def check(browser):
    samples = []
    for reject in (False, True):
        init = TRACK + (';window.rejectSheets=true' if reject else '')
        p = launch(browser, lock=True, query='look=celeste&view=bust', init=init)
        try:
            row = p.evaluate(DIGEST)
            stats = row['audit']
            assert len(row['bytes']) == 5 and len(row['maps']) > 100
            assert stats['loads'] == 1 and stats['created'] == stats['closed']
            samples.append(row)
            if reject:
                assert stats['rejected'] == 5 and not stats['created'], stats
            else:
                assert stats['created'] == 5, stats
                # Interrupt one pending load after a sheet has decoded.
                # Only its successor can replace the live model.
                p.evaluate("""()=>{
                  window.delaySheet=new Promise(r=>window.releaseSheets=r);
                  window.pendingAvatar=avatar.loadCharacter(avatar.currentChar.id);
                }""")
                p.wait_for_function('uploadAudit.created>5')
                raced = p.evaluate("""async ()=>{
                  const next=avatar.loadCharacter(avatar.currentChar.id);
                  releaseSheets();await Promise.all([pendingAvatar,next]);
                  avatar.render(avatar.updateSimulation(1/60));
                  if(avatar.gl.getError())throw Error('WebGL after interrupted load');
                  return uploadAudit;
                }""")
                assert raced['loads'] == 2 and raced['closed'] == raced['created'] >= 10, raced
            assert not p.audit, p.audit
        finally:
            p.close()
    for field in ('bytes', 'maps'):
        first, second = [row[field] for row in samples]
        assert first == second, [key for key in first if first[key] != second.get(key)]
    return dict(images=len(samples[0]['bytes']), masks=len(samples[0]['maps']),
                fallback=samples[1]['audit'], race=raced)

