
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
const raw=new Set(['svg','path','a','code','strong','span','br']);
const esc=(s)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const keys={paddingVertical:['paddingTop','paddingBottom'],paddingHorizontal:['paddingLeft','paddingRight'],marginVertical:['marginTop','marginBottom'],marginHorizontal:['marginLeft','marginRight']};
const numbers=new Set(['opacity','flex','flexShrink','flexGrow','zIndex','fontWeight']);
function css(style){
 if(typeof style==='function')style=style({});
 if(Array.isArray(style))return style.map(css).join(';');
 return Object.entries(style??{}).flatMap(([k,v])=>(keys[k]??[k]).map(key=>{
  if(v==null||typeof v==='object')return '';
  const name=key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
  const val=typeof v==='number'&&!numbers.has(key)?v+'px':v;
  return name+':'+val;
 })).filter(Boolean).join(';');
}
function html(n){
 if(n==null||typeof n==='boolean')return '';
 if(Array.isArray(n))return n.map(html).join('');
 if(typeof n!=='object')return esc(n);
 const p=n.props??{},type=n.type, name=typeof type==='function'?type.name:type;
 if(name==='fragment')return html(p.children);
 if(name==='ResizeDivider')return '';
 const tag=raw.has(name)?name:name==='TextInput'?p.multiline?'textarea':'input':name==='Text'?'span':name==='Pressable'?'button':'div';
 let display=tag==='div'||tag==='button'?'display:flex;flex-direction:column;position:relative;min-width:0;':'';
 let children=html(p.children);
 if(name==='ScrollView'){
  if(p.horizontal)display+='overflow-x:auto;min-width:0;';
  else display+='overflow-y:auto;';
  children='<div style="display:flex;flex-direction:'+(p.horizontal?'row':'column')+';'+esc(css(p.contentContainerStyle))+'">'+children+'</div>';
 }
 if(name==='Modal')display+='position:fixed;inset:0;z-index:10000;';
 const attrs=['style="'+esc(display+css(p.style))+'"'];
 if(p.disabled)attrs.push('disabled');
 if(p.accessibilityLabel)attrs.push('aria-label="'+esc(p.accessibilityLabel)+'"');
 for(const k of ['width','height','viewBox','fill','stroke','strokeWidth','strokeLinecap','strokeLinejoin','d']){
  if(p[k]!=null)attrs.push((k.startsWith('stroke')?k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()):k)+'="'+esc(p[k])+'"');
 }
 if(name==='TextInput'){attrs.push('placeholder="'+esc(p.placeholder??'')+'"');if(p.multiline)children=esc(p.value??'');else attrs.push('value="'+esc(p.value??'')+'"');}
 const start='<'+tag+' '+attrs.join(' ')+'>';
 return start+(tag==='input'||tag==='br'?'':children+'</'+tag+'>');
}
export function visualSnapshot(folder,name,tree){
 if(!folder)return;
 writeFileSync(join(folder,name+'.html'),'<!doctype html><html lang="zh"><meta charset="utf-8"><style>*{box-sizing:border-box}body{color-scheme:dark;margin:0;background:#222;color:#fff;font:14px "Segoe UI","Microsoft YaHei",sans-serif}button,input,textarea{font:inherit;color:inherit}button{appearance:none;cursor:pointer;text-align:left;border:0;padding:0;background:transparent;align-items:stretch;overflow-wrap:anywhere}span{white-space:pre-wrap;overflow-wrap:anywhere}div,button,input,textarea{border-style:solid;border-width:0}textarea{resize:none}main{display:flex;flex-direction:column;min-height:100vh}input::placeholder,textarea::placeholder{color:#aaa}button[disabled]{cursor:default}</style><main>'+html(tree)+'</main></html>');
}

