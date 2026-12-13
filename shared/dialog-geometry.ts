export type DialogRect={x:number;y:number;width:number;height:number};
export type DialogViewport={width:number;height:number};
export type DialogEdge='n'|'s'|'e'|'w'|'ne'|'nw'|'se'|'sw';
export type DialogMode='move'|'resize'|DialogEdge;
const inset=8;
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:min));
export function clampDialog(r:DialogRect,viewport:DialogViewport):DialogRect{
 const aw=Math.max(1,viewport.width-2*inset),ah=Math.max(1,viewport.height-2*inset);
 const width=clamp(r.width,Math.min(350,aw),aw),height=clamp(r.height,Math.min(230,ah),ah);
 return {width,height,x:clamp(r.x,inset,Math.max(inset,viewport.width-inset-width)),y:clamp(r.y,inset,Math.max(inset,viewport.height-inset-height))};
}
export function updateDialog(start:DialogRect,mode:DialogMode,dx:number,dy:number,viewport:DialogViewport):DialogRect{
 const r=clampDialog(start,viewport);
 if(mode==='move')return clampDialog({...r,x:r.x+dx,y:r.y+dy},viewport);
 const edge=mode==='resize'?'se':mode;
 const minWidth=Math.min(350,r.width),minHeight=Math.min(230,r.height);
 let left=r.x,top=r.y,right=r.x+r.width,bottom=r.y+r.height;
 if(edge.includes('w'))left=clamp(left+dx,inset,right-minWidth);
 if(edge.includes('e'))right=clamp(right+dx,left+minWidth,Math.max(right,viewport.width-inset));
 if(edge.includes('n'))top=clamp(top+dy,inset,bottom-minHeight);
 if(edge.includes('s'))bottom=clamp(bottom+dy,top+minHeight,Math.max(bottom,viewport.height-inset));
 return {x:left,y:top,width:right-left,height:bottom-top};
}
