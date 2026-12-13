import {tr} from '../shared/i18n';
export type MarkdownInline =
 | {kind:'text'|'strong'|'emphasis'|'code';text:string}
 | {kind:'link'|'image'|'file';text:string;href:string};

export type MarkdownBlock =
 | {kind:'heading';level:number;content:MarkdownInline[]}
 | {kind:'paragraph'|'quote';content:MarkdownInline[]}
 | {kind:'list';ordered:boolean;start:number;items:MarkdownInline[][]}
 | {kind:'code';language:string;text:string}
 | {kind:'table';header:MarkdownInline[][];rows:MarkdownInline[][][]}
 | {kind:'rule'};

const sourceLimit=60_000;
const escaped=/[\\`*{}_[\]()#+\-.!|>~]/;

/** Absolute web links only. Never resolve relative targets or active URL schemes. */
export function safeMarkdownHref(raw:string):string|undefined{
 if(!/^https?:\/\//i.test(raw)||/[\s\u0000-\u001f\u007f\\]/u.test(raw))return;
 try {
  const u=new URL(raw);
  if((u.protocol==='http:'||u.protocol==='https:')&&u.hostname&&!u.username&&!u.password)return u.href;
 }catch{/* malformed target: retain display label, not an actionable link */}
}

// Only raster types with matching byte signatures; never render arbitrary data URLs or SVG.
export function inlineImageData(href:string):string|undefined{
 if(href.length>4000)return;
 const m=/^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(href);
 if(!m||m[2].length%4!==0)return;
 try{
  const data=atob(m[2]),kind=m[1].toLowerCase();
  if(kind==='png'&&data.length>=24&&data.startsWith('\x89PNG\r\n\x1a\n')&&data.slice(12,16)==='IHDR'||
     kind==='jpeg'&&data.length>=4&&data.startsWith('\xff\xd8\xff')||
     kind==='gif'&&data.length>=13&&/^GIF8[79]a/.test(data)||
     kind==='webp'&&data.length>=16&&data.startsWith('RIFF')&&data.slice(8,12)==='WEBP')return href;
 }catch{/* invalid base64 */}
}
export const workspaceReferenceLabel=(target:string)=>(
 /^(?:file:\/\/|sandbox:\/|[a-z]:[\\/]|(?:\.\.?[\\/])?(?:[\p{L}\p{N}_ .@-]+[\\/])+|\/(?!\/)|[\p{L}\p{N}_ @-]+\.[\p{L}\p{N}_-]{1,12}(?:[#:]|$))/iu.test(target)
 && !/[\u0000-\u001f\u007f]/u.test(target)
);

function inline(s:string):MarkdownInline[]{
 const result:MarkdownInline[]=[];
 let plain='';
 const flush=()=>{if(plain){result.push({kind:'text',text:plain});plain='';}};
 for(let i=0;i<s.length;){
  const c=s[i];
  if(c==='\\'&&i+1<s.length&&escaped.test(s[i+1])){plain+=s[i+1];i+=2;continue;}
  if(c==='`'){
   let width=1;
   while(s[i+width]==='`')width++;
   const delim='`'.repeat(width),end=s.indexOf(delim,i+width);
   if(end>i+width){flush();result.push({kind:'code',text:s.slice(i+width,end)});i=end+width;continue;}
   plain+=delim;i+=width;continue;
  }
  if((c==='h'||c==='H')&&!/[\p{L}\p{N}_]/u.test(s[i-1]??'')){
   const match=/^https?:\/\/[^\s<>"'`，。！？；、）】》]+/i.exec(s.slice(i,i+4000));
   if(match){
    let target=match[0].replace(/[.,!?;:]+$/,'');
    while(target.endsWith(')')&&(target.match(/\)/g)?.length??0)>(target.match(/\(/g)?.length??0))target=target.slice(0,-1);
    const href=safeMarkdownHref(target);
    if(href){flush();result.push({kind:'link',text:target,href});i+=target.length;continue;}
   }
  }
  if(c==='['||(c==='!'&&s[i+1]==='[')){
   const image=c==='!',first=i+(image?2:1);
   const look=s.slice(first,first+6000);
   const m=/^([^\]\n]{0,600})\]\((?:<([^<>\n]{1,4000})>|((?:[^\s<>()[\]]|\([^()\s<>]*\)){1,4000}))(?:[ \t]+["'][^\n]{0,500}?["'])?\)/.exec(look);
   if(m){
    const label=m[1],target=m[2]??m[3];
    // Do not open local targets from the viewer's operating system. Preserve
    // paths for the reader even when they cannot be safely opened from here.
    const href=image?undefined:safeMarkdownHref(target);
    if(image){flush();result.push({kind:'image',text:label||tr("图片"),href:inlineImageData(target)??safeMarkdownHref(target)??(workspaceReferenceLabel(target)?target:'')});}
    else if(href){flush();result.push({kind:'link',text:label||target,href});}
    else if(!image&&workspaceReferenceLabel(target)){
     flush();result.push({kind:'file',text:label||target,href:target});
    }else plain+=label;
    i=first+m[0].length;continue;
   }
  }
  if(c==='<'){
   const end=s.indexOf('>',i+1);
   if(end>i&&end-i<=4000){const text=s.slice(i+1,end),href=safeMarkdownHref(text);if(href){flush();result.push({kind:'link',text,href});i=end+1;continue;}}
  }
  if(c==='*'||c==='_'){
   const wordBefore=/[\p{L}\p{N}]/u.test(s[i-1]??'');
   const width=s[i+1]===c?2:1,delim=c.repeat(width);
   const end=s.indexOf(delim,i+width);
   if(!(c==='_'&&wordBefore)&&end>i+width&&end-i<=4000){
    const raw=s.slice(i+width,end);
    if(raw===raw.trim()&&!raw.includes('\n')&&!(width===1&&(s[end-1]===c||s[end+1]===c))){
     flush();result.push({kind:width===2?'strong':'emphasis',text:raw});i=end+width;continue;
    }
   }
  }
  plain+=c;i++;
 }
 flush();return result;
}

const fence=/^ {0,3}(`{3,}|~{3,})(.*)$/;
const heading=/^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/;
const quote=/^ {0,3}>[ \t]?(.*)$/;
const rule=/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const list=/^( {0,12})([-*+]|\d{1,6}[.)])[ \t]+(.*)$/;

function tableCells(line:string):string[]|undefined{
 let s=line.trim();
 if(!s.includes('|'))return;
 if(s.startsWith('|'))s=s.slice(1);
 if(s.endsWith('|')&&!s.endsWith('\\|'))s=s.slice(0,-1);
 const cells=[];let cell='',code=false;
 for(let i=0;i<s.length;i++){
  const c=s[i];
  if(c==='\\'&&s[i+1]==='|'){cell+='|';i++;continue;}
  if(c==='`')code=!code;
  if(c==='|'&&!code){cells.push(cell.trim());cell='';}else cell+=c;
 }
 cells.push(cell.trim());
 if(cells.length>=2&&cells.length<=16)return cells;
}

export function parseMarkdown(source:string):MarkdownBlock[]{
 const oversize=source.length>sourceLimit;
 const lines=source.slice(0,sourceLimit).replace(/\r\n?/g,'\n').split('\n');
 const blocks:MarkdownBlock[]=[];
 let i=0;
 while(i<lines.length){
  const line=lines[i];
  if(!line.trim()){i++;continue;}
  const open=fence.exec(line);
  if(open){
   const char=open[1][0],width=open[1].length;
   const language=/^[\w+.#-]{1,48}$/.test(open[2].trim())?open[2].trim():'';
   const close=new RegExp(`^ {0,3}${char}{${width},}[ \\t]*$`);
   const code=[];i++;
   while(i<lines.length&&!close.test(lines[i]))code.push(lines[i++]);
   if(i<lines.length)i++;
   blocks.push({kind:'code',language,text:code.join('\n')});continue;
  }
  const title=heading.exec(line);
  if(title){blocks.push({kind:'heading',level:title[1].length,content:inline(title[2].replace(/[ \t]+#+[ \t]*$/,''))});i++;continue;}
  if(rule.test(line)){blocks.push({kind:'rule'});i++;continue;}
  if(quote.test(line)){
   const rows=[];let q:RegExpExecArray|null;
   while(i<lines.length&&(q=quote.exec(lines[i]))){rows.push(q[1]);i++;}
   blocks.push({kind:'quote',content:inline(rows.join('\n'))});continue;
  }
  const bullet=list.exec(line);
  if(bullet){
   const ordered=/^\d/.test(bullet[2]),start=ordered?Number.parseInt(bullet[2],10):1,items:MarkdownInline[][]=[];
   let b:RegExpExecArray|null;
   while(i<lines.length&&!rule.test(lines[i])&&(b=list.exec(lines[i]))&&/^\d/.test(b[2])===ordered){
    items.push(inline(b[3]));i++;
   }
   blocks.push({kind:'list',ordered,start,items});continue;
  }
  const header=tableCells(line),divider=tableCells(lines[i+1]??'');
  if(header&&divider?.length===header.length&&divider.every(cell=>/^:?-{3,}:?$/.test(cell))){
   const rows:MarkdownInline[][][]=[];i+=2;
   while(i<lines.length){const row=tableCells(lines[i]);if(!row||row.length!==header.length)break;rows.push(row.map(inline));i++;}
   blocks.push({kind:'table',header:header.map(inline),rows});continue;
  }
  const paragraph=[line];i++;
  while(i<lines.length&&lines[i].trim()&&!fence.test(lines[i])&&!heading.test(lines[i])&&!rule.test(lines[i])&&!quote.test(lines[i])&&!list.test(lines[i])){
   const h=tableCells(lines[i]),d=tableCells(lines[i+1]??'');
   if(h&&d?.length===h.length&&d.every(cell=>/^:?-{3,}:?$/.test(cell)))break;
   paragraph.push(lines[i++]);
  }
  blocks.push({kind:'paragraph',content:inline(paragraph.join('\n'))});
 }
 if(oversize)blocks.push({kind:'paragraph',content:[{kind:'text',text:tr("（内容过长，预览已截断）")}]});
 return blocks;
}
