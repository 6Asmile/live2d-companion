// A small in-memory carry between adjacent phrases. There is no transcript
// here, just the last expressive face, its level and a monotonic timestamp.
export class Affect {
  constructor(){this.reset();}
  reset(){this.mood='neutral';this.strength=0;this.at=-Infinity;}
  remember(mood,strength,now){
    if(mood==='neutral')return;
    // Brief reactions should not linger as a fixed stare on the next turn.
    this.mood=mood==='sad'?'caring':mood;
    this.strength=Math.max(.15,Math.min(.85,strength));
    this.at=now;
  }
  // Carry expression through a breath and let an unmarked continuation
  // fade back naturally. Listening and speaking share a clock, not a
  // transcript or a permanent classification of the user.
  continuation(now){
    const {mood,level}=this.listen(now);
    if(mood==='neutral')return {mood,level:.39};
    return {mood,level:Math.min(.54,level)};
  }
  listen(now){
    const age=Math.max(0,now-this.at);
    const decay=this.mood==='surprised'?440:this.mood==='caring'?4800:2600;
    const level=this.strength*.76*Math.exp(-age/decay);
    return level>.15?{mood:this.mood,level}:{mood:'neutral',level:.3};
  }
}
