// Offsets refer to the original JS string, including whitespace and surrogate pairs.
export function replyParts(text,activity=[]){
 const parts=[]
 let cursor=0
 for(const step of activity||[]){
  if(!step)continue
  const offset=Number.isInteger(step.textOffset)?Math.min(text.length,Math.max(cursor,step.textOffset)):cursor
  if(offset>cursor)parts.push({type:'text',text:text.slice(cursor,offset)})
  cursor=offset
  if(parts.at(-1)?.type!=='data')parts.push({type:'data',name:'activity',data:[]})
  parts.at(-1).data.push(step)
 }
 if(cursor<text.length)parts.push({type:'text',text:text.slice(cursor)})
 return parts
}
