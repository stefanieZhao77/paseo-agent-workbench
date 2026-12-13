// The picker uses local wall time; only the resolved instant is persisted.
const pad=(n:number)=>String(n).padStart(2,'0');
export function localMinute(ms:number):string{
 const d=new Date(ms);
 return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
}
export function parseLocalMinute(value:string,original?:number):number{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return NaN;
 // A repeated wall minute can denote two instants. Keep the current occurrence
 // when the visible value is unchanged (e.g. when editing a repeat interval).
 if(typeof original==='number'&&Number.isFinite(original)&&localMinute(original)===value)return original;
 const ms=new Date(value).getTime();
 return Number.isFinite(ms)&&localMinute(ms)===value?ms:NaN;
}
