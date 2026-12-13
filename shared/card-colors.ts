const palette=['#8060bb','#386db1','#087e87','#33783b','#a95630','#a64785','#8a6825','#596f94'];
export function projectAccent(hostId:string,projectId?:string,preferred?:string|null){
 if(!projectId)return;
 if(preferred&&/^#[0-9a-f]{6}$/i.test(preferred))return preferred;
 let hash=2166136261;
 for(const c of JSON.stringify([hostId,projectId])){hash=Math.imul(hash^c.charCodeAt(0),16777619);}
 return palette[(hash>>>0)%palette.length];
}
export const signalColors={attention:'#9a5705',reply:'#225ca7',success:'#237249',danger:'#b33449',neutral:'#576477'} as const;
export type SignalTone=keyof typeof signalColors;

export const laneColors={backlog:'#7283a2',pending:'#be812e',running:'#3d8bc1',review:'#a05ead',done:'#349467'} as const;
export function tintSurface(surface:string,accent:string,amount:number){
 const parse=(hex:string)=>{
  if(/^#[a-f0-9]{3}$/i.test(hex))hex='#'+hex.slice(1).split('').map(x=>x+x).join('');
  if(!/^#[a-f0-9]{6}$/i.test(hex))return;
  return [1,3,5].map(i=>Number.parseInt(hex.slice(i,i+2),16));
 };
 const base=parse(surface), tint=parse(accent);
 if(!base||!tint)return surface;
 const a=Math.max(0,Math.min(1,amount));
 return '#'+base.map((x,i)=>Math.round(x+(tint[i]-x)*a).toString(16).padStart(2,'0')).join('');
}
