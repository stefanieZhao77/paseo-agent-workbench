export const dateKey=(year:number,month:number,day:number)=>[String(year).padStart(4,'0'),String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
export function monthDays(year:number,month:number){return new Date(Date.UTC(year,month,0)).getUTCDate();}
export function firstWeekday(year:number,month:number){return (new Date(Date.UTC(year,month-1,1)).getUTCDay()+6)%7;}
export function validDate(s:string){
 if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s))return false;
 const [y,m,d]=s.split('-').map(Number);
 return y>=1900&&y<=9999&&m>=1&&m<=12&&d>=1&&d<=monthDays(y,m);
}
export function localDate(now=new Date()){return dateKey(now.getFullYear(),now.getMonth()+1,now.getDate());}
export function shiftMonth(year:number,month:number,delta:number){
 const d=new Date(Date.UTC(year,month-1+delta,1));
 return [d.getUTCFullYear(),d.getUTCMonth()+1] as const;
}
