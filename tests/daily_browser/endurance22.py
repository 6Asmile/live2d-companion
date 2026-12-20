"""Timed local WebRTC run. Feed spoken fixtures, never the default microphone."""
import json
import os
import sys
from pathlib import Path
from math import sqrt
from voice import loopback, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from companion_voice import windows_speech


# Compare 20 ms energy bins on each side of Opus transport. No raw samples
# are logged. Silence before/after the reference detects duplicate playout.
meter=r"""
window.binMeter=[];
window.AudioWorkletNode=class extends AudioWorkletNode{
 constructor(ctx,name,opt){
   super(ctx,name,opt);
   if(name!=='daily-turn-gate')return;
   window.testGate=this;
   const src='registerProcessor("measure-output",class extends AudioWorkletProcessor{'+
   'constructor(){super();this.power=0;this.n=0;}process(inputs){'+
   'const data=inputs[0]?.[0];if(!data)return true;'+
   'for(const x of data){this.power+=x*x;if(++this.n===sampleRate/50){'+
   'this.port.postMessage(Math.sqrt(this.power/this.n));this.power=this.n=0;}}return true;}})';
   const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
   ctx.audioWorklet.addModule(url).then(()=>{
     URL.revokeObjectURL(url);
     const node=new AudioWorkletNode(ctx,'measure-output');
     node.port.onmessage=e=>binMeter.push(e.data);
     this.connect(node);node.connect(ctx.destination);
   });
 }
};
window.envelope=clip=>{
  const x=clip.getChannelData(0),n=clip.sampleRate/50,env=[];
  for(let i=0;i+n<=x.length;i+=n){
    let p=0;
    for(let j=0;j<n;j++)p+=x[i+j]*x[i+j];
    env.push(Math.sqrt(p/n));
  }
  return env;
};
"""


def alignment(reference, output):
    # Search a bounded lag. The first utterance can include device startup.
    def match(i):
        segment=output[i:i+len(reference)]
        num=sum(a*b for a,b in zip(reference,segment))
        den=sqrt(sum(x*x for x in reference)*sum(x*x for x in segment))
        return num/max(1e-10,den)
    shift=max(range(min(95,len(output)+1)),key=match)
    start=next((i for i,x in enumerate(reference) if x>.008),0)
    end=max([i for i,x in enumerate(reference) if x>.008] or [0])
    voiced=[i-shift for i,x in enumerate(output) if x>.006] or [-1000]
    return dict(similarity=round(match(shift),3),lag=20*shift,
                onsetError=20*(min(voiced)-start),tailError=20*(max(voiced)-end),
                strayMs=20*sum(t<start-6 or t>end+6 for t in voiced))


def check(base, out, rounds=42,continuous=True,measure=False,mode='balanced'):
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
    if measure:
        script=meter+script.replace("const lines=", "window.references=clips.map(envelope);const lines=")
        script=script.replace("trials.push(entry);","entry.bin=binMeter.length;trials.push(entry);")
    errors=[]
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio','--autoplay-policy=no-user-gesture-required'])
        p=b.new_page(viewport=dict(width=1240,height=835))
        def local(r):
            if r.request.url==base+'api/config':
                return r.fulfill(json=dict(provider='openai',model='local',baseUrl='https://api.openai.com/v1',
                                           hasKey=True,voices={},speechProvider='browser',liveTiming='low',buffering=mode))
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
        if measure:
            refs,bins=p.evaluate('[references,binMeter]')
            for i,row in enumerate(rows):
                end=rows[i+1]['bin'] if i+1<len(rows) else len(bins)
                row.update(alignment(refs[i%len(refs)],bins[row['bin']:end]))
        stats=dict(continuous=continuous,mode=mode,rounds=len(rows),seconds=round((rows[-1]['at']-rows[0]['at'])/1000+3),
                   mouths=sum(r['peak']>0 for r in rows),expressions=sum(r['face'] for r in rows),
                   gestures=sum(r['action'] for r in rows),receiver=p.text_content('#rtc-quality'),
                   gl=p.evaluate('avatar.gl.getError()'),errors=errors)
        p.click('#call')
        p.wait_for_function('window.testClose&&testTracks.every(t=>t.readyState==="ended")')
        stats['closed']=True
        times=sorted(r['first'] for r in rows if 'first' in r)
        if times:stats.update(p50=times[len(times)//2],p95=times[int(len(times)*.95)])
        if measure:
            resumed=rows[2:] or rows
            stats.update(first=rows[0]['first'], minSimilarity=min(row['similarity'] for row in rows),
                         resumedMinSimilarity=min(row['similarity'] for row in resumed),
                         resumedEdgeMs=max(max(abs(row['onsetError']),abs(row['tailError'])) for row in resumed),
                         strayMs=sum(row['strayMs'] for row in rows))
        b.close()
        (out/('continuous.json' if continuous else 'endurance.json')).write_text(json.dumps(dict(stats=stats,rows=rows),ensure_ascii=False,indent=2),'utf8')
        print(stats,flush=True)
        if measure:
            assert stats['minSimilarity']>.74 and stats['strayMs']==0,stats
            if not continuous and rounds>=6:
                assert '断续恢复中' in stats['receiver'] and stats['resumedMinSimilarity']>.85,stats
                assert stats['resumedEdgeMs']<=120 and max(row['first'] for row in resumed)<650,stats
        assert stats['mouths']==rounds and stats['expressions']==rounds and stats['gestures']==rounds and stats['receiver'] and not stats['gl'] and not errors


if __name__=='__main__':
    check('http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/', Path(os.environ.get('DAILY_QA_OUT','.')),continuous='--discontinuous' not in sys.argv,measure='--measure' in sys.argv,
          mode='smooth' if '--smooth' in sys.argv else 'fast' if '--fast' in sys.argv else 'balanced')
