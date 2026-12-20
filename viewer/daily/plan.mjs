// Only actions with separate visible controls can share a frame. A camera
// change implied by a pose is a dependency even when not explicitly stated.
export function resources(step){
  switch(step.tool){
    case 'set_view':return ['camera'];
    case 'set_light':return ['lamp'];
    case 'set_accessory':return ['wardrobe'];
    case 'set_facing':return ['camera','head'];
    case 'set_expression':return ['camera','face'];
    case 'play_gesture':return ['camera','face','head','body'];
    case 'set_outfit':return ['camera','wardrobe','body'];
    default:return ['exclusive'];
  }
}
export function canJoin(group,step){
  const taken=group.flatMap(resources),needed=resources(step);
  return group.length>0&&!taken.includes('exclusive')&&!needed.includes('exclusive')&&
    !needed.some(x=>taken.includes(x));
}
export function groupSteps(steps){
  const groups=[];
  for(const step of steps){
    if(step.together){
      if(!canJoin(groups.at(-1)||[],step))throw Object.assign(Error('conflict'),{reason:'invalid'});
      groups.at(-1).push(step);
    }else groups.push([step]);
  }
  return groups;
}
