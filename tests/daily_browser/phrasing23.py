"""One uninterrupted bubble, neutral vocabulary, actual synthetic speech over local RTC."""
from endurance22 import loopback, windows_speech, sync_playwright
from pathlib import Path
import os, json, sys


def check(base, out, style='natural'):
    lines=['先沿着走廊往前走，','经过拐角处的台阶，','顺着指示牌上二楼，','在第二个路口左转，','就能看见一排木椅了。']
    clips=[windows_speech(s,'')['audio'] for s in lines]
    source=loopback.replace('const s=await capture(a);','const s=new AudioContext().createMediaStreamDestination().stream;')
    a=source.index(' const tone=')
    b=source.index(' peer.addTrack',a)
    source=source[:a]+"""
 const zero=audio.createConstantSource();zero.offset.value=0;zero.connect(dest);zero.start();
 const tone=zero,lines=LINES;
 const clips=await Promise.all(CLIPS.map(x=>audio.decodeAudioData(Uint8Array.from(atob(x),c=>c.charCodeAt(0)).buffer)));
 window.actions=[];window.accents=0;window.spoken=0;
 const play=dc=>{
   const start=audio.currentTime+.35;
   let offset=0,last=null;
   const send=(who,delta,at,len)=>dc.send(JSON.stringify({type:'session.'+who+'_transcript.delta',delta,
        start_ms:Math.round(at*1000),end_ms:Math.round((at+len)*1000)}));
   send('input','你能告诉我怎么走吗？',0,.2);
   for(const [i,clip] of clips.entries()){
     const node=audio.createBufferSource();node.buffer=clip;node.connect(dest);
     const at=offset+.4;
     setTimeout(()=>send('output',lines[i],at,clip.duration),1000*(offset+.30));
     node.start(start+offset);offset+=clip.duration+.14;
   }
   const timer=setInterval(()=>{
     const m=avatar.conversation,action=avatar.conversationGesture||avatar.stage.action;
     if(m?.mouth>.08)spoken++;
     if(m?.prosody?.beat>.26)accents++;
     if(action&&action!==last&&action.source==='conversation')
       actions.push([Math.round(1000*(audio.currentTime-start)),action.name]);
     last=action;
     if(audio.currentTime>start+offset+1){clearInterval(timer);window.done=true;}
   },25);
 };
 """.replace('LINES',json.dumps(lines)).replace('CLIPS',json.dumps(clips))+source[b:]
    a=source.index("    dc.send(JSON.stringify({type:'session.input")
    b=source.index('   };',a)
    source=source[:a]+'    play(dc);'+source[b:]
    with sync_playwright() as pw:
        web=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio','--autoplay-policy=no-user-gesture-required'])
        p=web.new_page(viewport=dict(width=1360,height=818))
        errors=[]
        p.on('pageerror',lambda exc:errors.append(str(exc)[:120]))
        def allow(r):
            if r.request.url==base+'api/config':
                return r.fulfill(json=dict(provider='openai',model='local',baseUrl='https://api.openai.com/v1',
                            hasKey=True,voices={},liveStyle=style,speechProvider='browser',liveTiming='low'))
            if not r.request.url.startswith(base) or r.request.method!='GET':
                errors.append('network');return r.abort()
            r.continue_()
        p.route('**/*',allow)
        p.add_init_script(source)
        p.goto(base+'?scene=atelier&view=bust&look=celeste&panel=closed&focus=0')
        p.wait_for_function("avatar?.stage?.drawList&&!document.querySelector('#open-settings').disabled")
        p.click('#call');p.click('#agree')
        p.wait_for_function('window.done',timeout=37000)
        row=p.evaluate("()=>({actions,accents,spoken,bubbles:document.querySelectorAll('#chat-messages .assistant').length,gl:avatar.gl.getError()})")
        p.click('#call')
        p.wait_for_function('window.testClose&&testTracks.every(t=>t.readyState==="ended")')
        web.close()
    print(style,row,errors,flush=True)
    (out/('paragraph-'+style+'.json')).write_text(json.dumps(row),'utf8')
    assert not errors and not row['gl'] and row['bubbles']==1 and row['spoken']>50 and row['accents']>5
    if style=='quiet':
        assert not row['actions']
    else:
        assert 2<=len(row['actions'])<=5
        assert any(ms>4200 for ms,_ in row['actions'])


if __name__=='__main__':
    check('http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/',Path(os.environ.get('DAILY_QA_OUT','.')),
          'quiet' if '--quiet' in sys.argv else 'natural')
