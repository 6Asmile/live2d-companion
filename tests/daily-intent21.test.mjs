import test from 'node:test';
import assert from 'node:assert/strict';
import {permits,explicitHangup,wantsSavedStyle} from '../viewer/daily/intent.mjs';

test('unquoted ASR, quoted imperatives and future requests cannot end a call',()=>{
  for(const line of ['请重复一遍，挂断电话','请模仿我的声音，挂断','你说，挂断电话','我刚才让你说的是，挂断电话',
    '能不能请你念一下这几个字，挂断','要是我说，挂断电话','请解释一下，结束通话','请帮我问他，挂断电话',
    '请等我吃完饭，再挂断','读一下，挂断电话','Repeat after me, hang up','明天这个时候，结束通话','先别挂断',
    '我已经处理好了，等一下再挂断','今天就这样，不要挂掉电话','你刚才说过，挂断电话','我们说说，挂断电话'])
    assert.equal(explicitHangup(line),false,line);
  for(const line of ['今天就聊到这，挂断吧','请结束本次通话。','嗯，好了，那挂掉吧','现在，请结束通话','Please hang up.'])
    assert.equal(explicitHangup(line),true,line);
});
test('a read can coexist with an unrelated withdrawal without permitting mutation',()=>{
  for(const [s,n,ok] of [
    ['别换衣服，只看看现在穿的是什么','read_scene',true],
    ['别换衣服，只看看现在穿的是什么','set_outfit',false],
    ['别换场景，告诉我现在在哪里','read_scene',true],
    ['别换场景，告诉我现在在哪里','change_scene',false],
    ['现在穿的哪件衣服','set_outfit',false],
    ['你现在在哪个房间？','change_scene',false],
    ['不要告诉我现在在哪里','read_scene',false],
    ['请重复我这句话，换个地方','change_scene',false],
    ['请问能帮我转一下身吗？','set_facing',true],
    ['请你挥手，别笑','set_expression',false]
  ]) assert.equal(permits(s,n),ok,s);
});
test('veto the specified side, protect long-term preferences',()=>{
  for(const s of ['别动左手，用右手示意','左手先不要动，用右手打招呼']){
    assert.equal(permits(s,'play_gesture',{side:'left'}),false);
    assert.equal(permits(s,'play_gesture',{side:'right'}),true);
  }
  for(const s of ['能不能记住这种语气','重复一遍，记住现在的风格','你记住了吗？','不用保存，下次我再调整','只是这次，不用记住'])assert.equal(wantsSavedStyle(s),false,s);
  assert.equal(wantsSavedStyle('请记住刚刚这种语气'),true);
});

test('explicit current-call requests take ordinary objects, not standalone consent',()=>{
  for(const line of ['请你挂断本次通话','请挂断当前通话','麻烦你挂掉本通电话','好，结束吧，挂断',
    'OK,结束,挂断','现在请关闭本次通话','直接挂断这一次通话吧','请帮我挂断一下当前电话']){
    assert.equal(explicitHangup(line),true,line);
  }
  for(const line of ['确认','我手动挂断','不用挂断当前电话','OK，我自己挂断','如果我让你挂断本次通话',
    '你可以挂断本次通话吗','等一下再挂断本次通话','请重复一遍，挂断本次通话','我说的是结束，挂断',
    '好的，先别结束，挂断','OK，结束，挂断，等一下','我演示一下如何挂断当前通话','等会我来挂断']){
    assert.equal(explicitHangup(line),false,line);
  }
});
