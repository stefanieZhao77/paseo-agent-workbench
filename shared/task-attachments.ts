import {tr} from '../shared/i18n';
export type TaskInputFile={id:string;name:string;mime:string;bytes:number;kind:'image'|'text'};
export const maxInputFiles=5;
export const imageBytesMax=4*1024*1024;
export const textBytesMax=64*1024;
export const allBytesMax=7*1024*1024;
const images:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
const textExt=new Set(['md','txt','csv','json','log','yaml','yml','tsv']);
export const attachmentAccept='.png,.jpg,.jpeg,.webp,.md,.txt,.csv,.json,.log,.yaml,.yml,.tsv';
export function fileInfo(f:{name:string;type:string;size:number}):Omit<TaskInputFile,'id'>{
 const name=f.name.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/[\\/]/g,'_').trim().slice(-160);
 const ext=name.slice(name.lastIndexOf('.')+1).toLowerCase();
 const mime=images[ext]??(Object.values(images).includes(f.type)&&!name.includes('.')?f.type:undefined);
 const kind=mime?'image':textExt.has(ext)?'text':undefined;
 if(!kind)throw Error(tr("此处支持截图和纯文本需求文件；Word、PDF 等请通过原会话上传。"));
 if(!f.size||f.size>(kind==='image'?imageBytesMax:textBytesMax))throw Error(tr("截图每张最多 4 MB，文本每份最多 64 KB，不能添加空文件。"));
 return {name,mime:mime??'text/plain',bytes:f.size,kind};
}
export function checkBatch(rows:{bytes:number}[]){
 if(rows.length>maxInputFiles||rows.reduce((sum,x)=>sum+x.bytes,0)>allBytesMax)throw Error(tr("每张卡最多 5 个附件，总计最多 7 MB。"));
}
function validImage(a:Uint8Array,mime:string){
 if(mime==='image/png')return a.length>8&&[137,80,78,71,13,10,26,10].every((x,i)=>a[i]===x);
 if(mime==='image/jpeg')return a.length>3&&a[0]===255&&a[1]===216&&a[2]===255;
 if(mime==='image/webp')return a.length>12&&String.fromCharCode(...a.subarray(0,4))==='RIFF'&&String.fromCharCode(...a.subarray(8,12))==='WEBP';
 return false;
}
function readText(a:Uint8Array){
 let s:string;try{s=new TextDecoder('utf-8',{fatal:true}).decode(a);}catch{throw Error(tr("文本附件需为 UTF-8 编码。"));}
 if(!s.trim()||s.includes('\0'))throw Error(tr("无法读取这份文本附件，请保存为 UTF-8 文本后重选。"));
 return s;
}
export function validateBytes(file:Omit<TaskInputFile,'id'>,data:ArrayBuffer){
 if(data.byteLength!==file.bytes)throw Error(tr("附件长度与记录不一致。"));
 const a=new Uint8Array(data);
 if(file.kind==='image'){if(!validImage(a,file.mime))throw Error(tr("图片格式与扩展名不一致，请重新保存截图。"));}
 else if(file.kind==='text'&&file.mime==='text/plain')readText(a);
 else throw Error(tr("附件类型不受支持。"));
}
export async function digest(data:ArrayBuffer){
 if(!globalThis.crypto?.subtle)throw Error(tr("此客户端无法校验附件，请在原会话上传。"));
 return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',data))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export async function attachmentOptions(rows:readonly TaskInputFile[]|undefined,read:(id:string)=>Promise<ArrayBuffer|undefined>){
 if(!rows?.length)return {};
 checkBatch([...rows]);
 const images:{data:string;mimeType:string}[]=[];
 const attachments:{type:'text';mimeType:'text/plain';title:string;text:string}[]=[];
 for(const file of rows){
  const data=await read(file.id);
  if(!data||await digest(data)!==file.id)throw Error('「'+file.name+tr("」不在当前客户端或内容已变更，未启动。请在原客户端启动，或编辑卡片重新添加。"));
  validateBytes(file,data);
  const a=new Uint8Array(data);
  if(file.kind==='text')attachments.push({type:'text',mimeType:'text/plain',title:file.name,text:readText(a)});
  else {
   const spans:string[]=[];
   for(let i=0;i<a.length;i+=8192)spans.push(String.fromCharCode(...a.subarray(i,i+8192)));
   images.push({data:btoa(spans.join('')),mimeType:file.mime});
  }
 }
 return {...(images.length?{images}:{}),...(attachments.length?{attachments}:{})};
}
