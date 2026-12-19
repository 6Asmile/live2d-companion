"""Local RTC peer + fake Chrome microphone. No live tokens, provider requests or microphones."""
from preview import *
import struct,math,base64
loopback="""(()=>{
const native=window.fetch.bind(window);
const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
window.testTracks=[];
navigator.mediaDevices.getUserMedia=async a=>{
 const s=await capture(a);
 window.testTracks.push(...s.getTracks());
 return s;
};
window.fetch=async(input,opt)=>{
 if(input!=='/api/studio/live')return native(input,opt);
 window.testOffer=JSON.parse(opt.body);
 if(testOffer.confirm!==true)throw Error('no consent');
 const peer=window.otherSide=new RTCPeerConnection();
 const audio=window.testAudio=new AudioContext(),dest=audio.createMediaStreamDestination();
 const tone=audio.createOscillator();tone.frequency.value=420;
 const gain=window.testGain=audio.createGain();gain.gain.value=.13;
 tone.connect(gain);gain.connect(dest);tone.start();
 peer.addTrack(dest.stream.getAudioTracks()[0],dest.stream);
 peer.ondatachannel=e=>{
   const dc=window.testChannel=e.channel;
   dc.onopen=()=>{
    dc.send(JSON.stringify({type:'session.started'}));
    dc.send(JSON.stringify({type:'session.input_transcript.delta',start_ms:1,end_ms:50,delta:'今天'}));
    dc.send(JSON.stringify({type:'session.output_transcript.delta',start_ms:60,end_ms:120,delta:'你好'}));
   };
   dc.onmessage=e=>{if(JSON.parse(e.data).type==='session.close'){
     window.testClose=true;dc.send(JSON.stringify({type:'session.closed'}));tone.stop();
   }};
 };
 await peer.setRemoteDescription({type:'offer',sdp:testOffer.sdp});
 await peer.setLocalDescription(await peer.createAnswer());
 if(peer.iceGatheringState!=='complete')await new Promise(r=>{
   peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')r()};
 });
 return new Response(JSON.stringify({sdp:peer.localDescription.sdp}),{headers:{'Content-Type':'application/json'}});
};
})()"""
def test(web):
 p=web.new_page(viewport={'width':1440,'height':901})
 p.set_default_timeout(9200)
 events=[];errors=[];posts=[];audio=[]
 p.on('pageerror',lambda e: errors.append(str(e)))
 p.on('console',lambda m: print(m.text[:98],flush=True) if m.type=='error' else None)
 p.add_init_script(loopback)
 def mocked(route):
  rq=route.request;path=rq.url.split('/api/')[-1]
  events.append(path)
  if path=='config':
   route.fulfill(json={'hasKey':True,'linkedKey':True,'baseUrl':'https://api.openai.com/v1','model':'qa-local','provider':'openai','voiceId':'marin','speechProvider':'realtime','systemSpeech':False,'voices':{'realtime':['marin','coral'],'system':[]}})
  elif path=='chat':
   posts.append(rq.post_data_json.get('text'))
   route.fulfill(json={'mode':'model','segments':[{'text':'合成音测试','gesture':'wave','emotion':'happy','intensity':.65}]})
  elif path=='studio/transcribe':
   assert rq.post_data_buffer.startswith(b'\x1aE\xdf\xa3')
   audio.append([len(rq.post_data_buffer),rq.headers.get('x-studio-voice'),rq.headers.get('content-type')])
   route.fulfill(json={'text':'你好，我今天不太开心。'})
  elif path=='studio/speech':
   assert rq.post_data_json.get('confirm') is True
   pcm=b''.join(struct.pack('<h',int(math.sin(i*.057)*math.sin(i*.00068)*5600)) for i in range(48000))
   frames=[json.dumps({'pcm':base64.b64encode(pcm[i:i+9600]).decode('ascii')}) for i in range(0,len(pcm),9600)]
   frames.append('{"done":true}')
   route.fulfill(content_type='application/x-ndjson',body='\n'.join(frames)+'\n')
  else:
   print('Unexpected API path',path,flush=True);route.fulfill(status=499,json={'error':'unexpected'})
 p.route('**/api/**',mocked)
 p.goto(f'http://127.0.0.1:{port}/')
 p.wait_for_function('window.avatar?.stage?.drawList && !document.querySelector("#ptt").disabled')
 p.locator('#ptt').click();p.locator('#decline').click()
 assert not audio and not p.evaluate('testTracks.length')
 p.locator('#ptt').click();p.locator('#agree').click()
 box=p.locator('#ptt').bounding_box()
 x=box['x']+10;y=box['y']+10
 def hold():
  p.mouse.move(x,y);p.mouse.down();p.wait_for_function("document.getElementById('daily-voice-note').textContent.includes('录音中')")
  p.wait_for_timeout(1350)
  assert p.evaluate("avatar.conversation?.state==='listening' && avatar.conversation.mouth===0")
 hold();p.mouse.move(x,y-72);p.mouse.up();p.wait_for_timeout(220)
 assert not audio and not posts
 assert p.evaluate("avatar.conversation?.state==='idle' && avatar.conversation.mouth===0")
 assert p.evaluate('testTracks.every(t=>t.readyState==="ended")')
 hold();p.mouse.up()
 p.wait_for_function("document.getElementById('chat-input').value.includes('你好')")
 assert p.evaluate("""avatar.conversation?.state==='listening' && avatar.conversation.emotion==='caring'
     && avatar.conversation.mouth===0""")
 print('ASR fake device',audio, 'posts',len(posts), flush=True)
 assert len(audio)==1 and audio[0][0]>600 and audio[0][1]=='confirmed'
 assert not posts
 p.locator('#chat-input').fill('我今天很开心。')
 assert p.evaluate("avatar.conversation.emotion==='happy'&&avatar.conversation.mouth===0")
 p.locator('#chat-input').fill('修改后的文字')
 assert p.evaluate("avatar.conversation.emotion==='neutral'&&avatar.conversation.mouth===0")
 p.locator('#chat-input').press('Enter')
 p.wait_for_function("avatar.conversation?.state==='speaking' && avatar.conversation.mouth>.08")
 print('PCM',posts,p.evaluate("avatar.conversation.mouth"),flush=True)
 assert posts==['修改后的文字']
 shot(p,'voice-mock')
 p.locator('#stop-reply').click()
 assert p.evaluate("!avatar.conversation||avatar.conversation.mouth<.01")
 p.locator('#open-settings').click()
 p.locator('[data-settings=speech]').click()
 assert p.locator('#voice-id option').all_text_contents()==['Marin · 女声','Coral · 女声']
 p.locator('#gpt-test').click()
 p.wait_for_function("document.getElementById('gpt-test').textContent.includes('停止') && avatar.conversation?.mouth>.08")
 p.locator('#close-settings').click();p.wait_for_timeout(290)
 p.locator('#call').click()
 assert not p.evaluate('!!window.testOffer')
 p.locator('#agree').click()
 p.wait_for_function("document.getElementById('chat-messages').textContent.includes('今天')&&document.getElementById('chat-messages').textContent.includes('你好')")
 p.wait_for_function("avatar.conversation?.mouth>.06")
 assert p.evaluate("avatar.conversation.emotion==='neutral'")
 # The local peer leaves the audio level unchanged while a late caption
 # arrives. The expression may change, the open mouth should not drop.
 p.evaluate("""testChannel.send(JSON.stringify({type:'session.output_transcript.delta',
    start_ms:130,end_ms:260,delta:'，我在听，慢慢说。'}))""")
 p.wait_for_function("avatar.conversation?.emotion==='caring' && avatar.conversation.mouth>.06")
 shot(p,'voice-rtc-local')
 # Hang up in the listening gap, with no new audio to trigger a reset.
 p.evaluate('testGain.gain.value=0')
 p.wait_for_function("avatar.conversation?.state==='listening' && avatar.conversation.mouth<.01")
 p.evaluate("""testChannel.send(JSON.stringify({type:'session.input_transcript.delta',
    start_ms:300,end_ms:530,delta:'今天有点不开心'}))""")
 p.wait_for_function("document.getElementById('chat-messages').textContent.includes('今天有点不开心')")
 assert p.evaluate("avatar.conversation.emotion==='caring'")
 p.locator('#call').click();p.wait_for_function("window.testClose&&testTracks.every(t=>t.readyState==='ended')")
 assert p.evaluate("avatar.conversation?.state==='idle' && avatar.conversation.emotion==='neutral'")
 print('webrtc local',p.evaluate("testTracks.map(t=>t.readyState)"),events,errors,flush=True)
 assert not errors
 p.close()
