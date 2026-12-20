"""Timed local WebRTC run. Feed spoken fixtures, never the default microphone."""
import json
import os
import sys
from pathlib import Path
from voice import loopback, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from companion_voice import windows_speech


def check(base, out, rounds=42,continuous=True):
    lines = ['你也在这里吗？','太好了，真替你开心。','别担心，我在听。']
    clips = [windows_speech(s, '')['audio'] for s in lines]
    script = loopback.replace('const s=await capture(a);', '''
 const silence=window.localCtx=new AudioContext();
 const s=silence.createMediaStreamDestination().stream;''')
    start = script.index(' const tone=')
    end = script.index(' peer.addTrack')
    script = script[:start]+'''
 const clips=await Promise.all(VOICE.map(x=>audio.decodeAudioData(Uint8Array.from(atob(x),c=>c.charCodeAt()).buffer)));
 const lines=LINES;
 let timer,active;
 const tone={stop(){clearInterval(timer);active?.stop();}};
 window.trials=[];
 function play(dc){
   const i=trials.length;
   if(i>=ROUNDS){clearInterval(timer);return;}
   const j=i%lines.length,stamp=i*4500;
   dc.send(JSON.stringify({type:'session.input_transcript.delta',delta:'再说一句',start_ms:stamp,end_ms:stamp+250}));
   dc.send(JSON.stringify({type:'session.output_transcript.delta',delta:lines[j],start_ms:stamp+300,end_ms:stamp+1380}));
   const source=active=audio.createBufferSource();source.buffer=clips[j];source.connect(dest);
   const entry={at:performance.now(),n:i+1,peak:0,face:false,action:false};
   trials.push(entry);
   source.start(audio.currentTime+.08);
   if(i%8===5){const until=performance.now()+105;while(performance.now()<until){}}
 }
 setInterval(()=>{
    const row=trials.at(-1);if(!row)return;
    const v=window.avatar,m=v?.conversation;
    (row.faces??=[]);
    if(m&&row.faces.at(-1)!==m.emotion)row.faces.push(m.emotion);
    if(m?.state==='speaking'&&m.mouth>.05){
      row.peak=Math.max(row.peak,m.mouth);
      if(!row.network)row.network=document.getElementById('rtc-quality').textContent;
      if(!row.first)row.first=Math.round(performance.now()-row.at);
      if(m.emotion===['curious','happy','caring'][(row.n-1)%3])row.face=true;
      if(v.conversationGesture||v.stage.action?.source==='conversation')row.action=true;
    }
 },40);
 '''.replace('VOICE',json.dumps(clips)).replace('LINES',json.dumps(lines)).replace('ROUNDS',str(rounds))+script[end:]
    # A disconnected Web Audio graph stops sending RTP completely.
    # Keep a zero-valued audio node connected for the continuous case.
    # Both scenarios run the same utterances and assertions.
    if continuous:
        script=script.replace('window.trials=[];', '''window.trials=[];
 const silence=audio.createConstantSource();silence.offset.value=0;silence.connect(dest);silence.start();''')
    start = script.index("    dc.send(JSON.stringify({type:'session.input")
    end = script.index('   };',start)
    script=script[:start]+'''    setTimeout(()=>{play(dc);timer=setInterval(()=>play(dc),4300)},450);
''' +script[end:]
    errors=[]
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio','--autoplay-policy=no-user-gesture-required'])
        p=b.new_page(viewport=dict(width=1240,height=835))
        def local(r):
            if r.request.url==base+'api/config':
                return r.fulfill(json=dict(provider='openai',model='local',baseUrl='https://api.openai.com/v1',
                                           hasKey=True,voices={},speechProvider='browser',liveTiming='low'))
            if not r.request.url.startswith(base) or r.request.method!='GET':
                errors.append('network');return r.abort()
            r.continue_()
        p.route('**/*',local)
        p.on('pageerror',lambda e:errors.append(str(e)[:180]))
        p.add_init_script(script)
        p.goto(base+'?scene=atelier&view=bust&look=celeste&panel=closed&focus=0')
        p.wait_for_function("avatar?.stage?.drawList&&!document.querySelector('#open-settings').disabled")
        p.click('#call');p.click('#agree')
        p.wait_for_function(f'window.trials?.length==={rounds}',timeout=rounds*5000+22000)
        p.wait_for_timeout(3000)
        rows=p.evaluate('trials')
        stats=dict(continuous=continuous,rounds=len(rows),seconds=round((rows[-1]['at']-rows[0]['at'])/1000+3),
                   mouths=sum(r['peak']>0 for r in rows),expressions=sum(r['face'] for r in rows),
                   gestures=sum(r['action'] for r in rows),receiver=p.text_content('#rtc-quality'),
                   gl=p.evaluate('avatar.gl.getError()'),errors=errors)
        p.click('#call')
        p.wait_for_function('window.testClose&&testTracks.every(t=>t.readyState==="ended")')
        stats['closed']=True
        times=sorted(r['first'] for r in rows if 'first' in r)
        if times:stats.update(p50=times[len(times)//2],p95=times[int(len(times)*.95)])
        b.close()
        (out/('continuous.json' if continuous else 'endurance.json')).write_text(json.dumps(dict(stats=stats,rows=rows),ensure_ascii=False,indent=2),'utf8')
        print(stats,flush=True)
        assert stats['mouths']==rounds and stats['expressions']==rounds and stats['gestures']==rounds and stats['receiver'] and not stats['gl'] and not errors


if __name__=='__main__':
    check('http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/', Path(os.environ.get('DAILY_QA_OUT','.')),continuous='--discontinuous' not in sys.argv)
