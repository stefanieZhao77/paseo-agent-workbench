import {messages} from './messages';
export type Locale = 'zh-CN' | 'en';
export type LocalePreference = 'system' | Locale;
export const languageStorageKey = 'handoff-lab:display-language:v1';
let active:LocalePreference|undefined;
export function parseLocalePreference(value:unknown):LocalePreference|undefined{
 return value==='system'||value==='zh-CN'||value==='en'?value:undefined;
}
function storagePreference(){
 try{return parseLocalePreference(globalThis.localStorage?.getItem(languageStorageKey));}catch{return undefined;}
}
export function selectedLanguage():LocalePreference{return active??storagePreference()??'system';}
export function resolveLocale(preference:LocalePreference=selectedLanguage(),browserLocale?:string):Locale{
 if(preference!=='system')return preference;
 const hint=browserLocale??globalThis.navigator?.language??Intl.DateTimeFormat().resolvedOptions().locale;
 return /^zh(?:[-_]|$)/i.test(hint??'')?'zh-CN':'en';
}
const subscribers=new Set<()=>void>();
/** Change language only; never write or transform task data. */
export function setLanguage(preference:LocalePreference,remember=true){
 const before=selectedLanguage();
 active=preference;
 if(remember)try{globalThis.localStorage?.setItem(languageStorageKey,preference);}catch{}
 if(before!==preference)for(const notify of subscribers)notify();
}
export const hasLocalLanguage=()=>active!==undefined||storagePreference()!==undefined;
export function subscribeLanguage(notify:()=>void){subscribers.add(notify);return ()=>{subscribers.delete(notify);};}
const has=(key:string)=>Object.prototype.hasOwnProperty.call(messages,key);
export function tr(zh:string,locale:Locale=resolveLocale()):string{return locale==='en'&&has(zh)?messages[zh]:zh;}
const englishToZh=new Map(Object.entries(messages).map(([zh,en])=>[en,zh]));
/** Only for trusted workbench diagnostics arriving from a different process. */
export function localizedDiagnostic(text:string,locale:Locale=resolveLocale()):string{
 if(locale==='zh-CN')return has(text)?text:englishToZh.get(text)??text;
 return tr(text,locale);
}
export function sessionStatusLabel(status:string){
 const known:Record<string,string>={running:'正在运行',idle:'空闲',error:'会话报错',connected:'已连接',loading:'读取中…',starting:'准备中',
  paused:'等待',canceled:'取消运行',cancelled:'取消运行',failed:'失败',completed:'结束'};
 return Object.prototype.hasOwnProperty.call(known,status)?tr(known[status]):status;
}
