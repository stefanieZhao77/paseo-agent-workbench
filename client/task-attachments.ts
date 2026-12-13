import {tr} from '../shared/i18n';
import {attachmentOptions,checkBatch,digest,fileInfo,validateBytes,type TaskInputFile} from '../shared/task-attachments';
const dbName='paseo-handoff-lab-task-input-v1';
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  if(!globalThis.indexedDB){reject(Error(tr("此客户端不能保存附件，请在原会话上传。")));return;}
  const request=globalThis.indexedDB.open(dbName,1);
  request.onupgradeneeded=()=>request.result.createObjectStore('files');
  request.onerror=()=>reject(Error(tr("无法读取当前客户端的附件库。")));
  request.onblocked=()=>reject(Error(tr("当前客户端的附件库被占用。")));
  request.onsuccess=()=>resolve(request.result);
 });
}
async function access<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const db=await openDb();
 try{return await new Promise<T>((resolve,reject)=>{
  const tx=db.transaction('files',mode);
  const request=run(tx.objectStore('files'));
  tx.onerror=tx.onabort=()=>reject(Error(tr("无法保存或读取当前客户端的附件。")));
  tx.oncomplete=()=>resolve(request.result);
 });}finally{db.close();}
}
export const canPickTaskFiles=()=>typeof document!=='undefined'&&Boolean(globalThis.indexedDB&&globalThis.crypto?.subtle);
export async function cacheTaskFiles(current:TaskInputFile[],selected:File[]){
 const candidates=selected.map(f=>({file:f,info:fileInfo(f)}));
 checkBatch([...current,...candidates.map(c=>c.info)]);
 const rows=[...current];
 for(const {file,info} of candidates){
  const data=await file.arrayBuffer();validateBytes(info,data);
  const id=await digest(data);
  if(rows.some(x=>x.id===id&&x.name===info.name))continue;
  await access('readwrite',s=>s.put(data,id));
  rows.push({...info,id});
 }
 return rows;
}
export const readTaskOptions=(rows?:TaskInputFile[])=>attachmentOptions(rows,id=>access<ArrayBuffer|undefined>('readonly',s=>s.get(id)));
