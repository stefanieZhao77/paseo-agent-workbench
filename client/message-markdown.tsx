import {tr} from '../shared/i18n';
import {useState} from 'react';
import * as sdk from '@getpaseo/plugin/client';
import {Text,View,ScrollView,Pressable,Linking,Platform} from 'react-native';
import {inlineImageData,parseMarkdown,workspaceReferenceLabel,type MarkdownInline} from '../shared/markdown';
import {conversationImage,type ConversationImageScope} from '../shared/conversation-image';

function ConversationImage({scope,href,label,fg,muted}:{scope:ConversationImageScope;href:string;label:string;fg:string;muted:string}){
 const read=sdk.useRpc(conversationImage);
 const [state,setState]=useState<'idle'|'loading'|'missing'|string>('idle');
 async function show(){
  setState('loading');
  try{
   const {base64}=await read({...scope,href});
   setState(typeof base64==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(base64)&&base64.length<=700000?'data:image/png;base64,'+base64:'missing');
  }catch{setState('missing');}
 }
 return <View style={{gap:5}}>
  {state.startsWith('data:')&&typeof document!=='undefined'?<img test-id="cached-conversation-image" alt={label} src={state} onError={()=>setState('missing')}
   style={{maxWidth:'100%',height:'auto',objectFit:'contain',borderRadius:8}}/>:
   state==='missing'?<Text style={{color:muted}}>{tr("无法在看板预览：")}{label}</Text>:
   <Pressable disabled={state==='loading'} accessibilityRole="button" accessibilityLabel={tr("查看图片：")+label} onPress={()=>{void show();}}>
    <Text style={{color:fg,textDecorationLine:'underline'}}>{state==='loading'?tr("读取图片…"):tr("查看图片：")+label}</Text>
   </Pressable>}
 </View>;
}

export function MessageMarkdown({source,fg,muted,border,surface,imageScope,openOriginal}:{source:string;fg:string;muted:string;border:string;surface:string;imageScope?:ConversationImageScope;openOriginal?:()=>void}){
 const openExternalUrl=(sdk as {openExternalUrl?:(url:string)=>Promise<void>}).openExternalUrl;
 const [linkError,setLinkError]=useState('');
 const base={color:fg,fontSize:14,lineHeight:21};
 const blocks=parseMarkdown(source);
 const references=new Map<string,string>();
 const pictures=new Map<string,string>();
 const files=new Map<string,string>();
 const [fileNotice,setFileNotice]=useState('');
 let pictureCount=0;
 for(const b of blocks){
  const lines=b.kind==='table'?[...b.header,...b.rows.flat()]:b.kind==='list'?b.items:b.kind==='heading'||b.kind==='paragraph'||b.kind==='quote'?[b.content]:[];
  for(const line of lines)for(const part of line){
   if(part.kind==='link'&&!references.has(part.href))references.set(part.href,part.text);
   if(part.kind==='file'&&files.size<12)files.set(part.href,part.text);
   if(part.kind==='code'&&files.size<12&&/[\\/]/.test(part.text)&&workspaceReferenceLabel(part.text)&&/\.[\p{L}\p{N}_-]{1,12}(?:[#:]|$)/u.test(part.text))files.set(part.text,part.text);
   if(part.kind==='image'){pictureCount++;if(!pictures.has(part.href)&&pictures.size<8)pictures.set(part.href,part.text);}
  }
 }
 const nodes=(inlines:MarkdownInline[])=>inlines.map((part,i)=>part.kind==='image'?null:(
  <Text key={i} style={part.kind==='strong'?{fontWeight:'700'}:part.kind==='emphasis'?{fontStyle:'italic'}:
   part.kind==='code'?{fontFamily:'monospace',backgroundColor:surface}:undefined}>{part.text}</Text>
 ));
 async function copyFile(path:string){
  try{await navigator.clipboard.writeText(path);setFileNotice(tr("已复制文件路径"));}
  catch{setFileNotice(tr("无法写入剪贴板，可直接选中文件路径复制。"));}
 }
 async function open(href:string){
  try{
   if(openExternalUrl)await openExternalUrl(href);
   else if(Linking?.openURL)await Linking.openURL(href);
   else throw Error('unsupported');
   setLinkError('');
  }catch{setLinkError(href);}
 }
 return <View style={{gap:8,minWidth:0}} testID="message-markdown">{blocks.map((block,i)=>{
  switch(block.kind){
   case 'heading':return <Text key={i} selectable accessibilityRole="header"
    style={{...base,fontSize:block.level<=2?18:15,lineHeight:block.level<=2?25:21,fontWeight:'700'}}>{nodes(block.content)}</Text>;
   case 'paragraph':return block.content.some(part=>part.kind!=='image'&&part.text.trim())?<Text key={i} selectable style={base}>{nodes(block.content)}</Text>:null;
   case 'quote':return <Text key={i} selectable style={{...base,color:muted,borderLeftColor:border,borderLeftWidth:3,paddingLeft:10}}>{nodes(block.content)}</Text>;
   case 'list':return <View key={i} style={{gap:3}}>{block.items.map((item,j)=><View key={j} style={{flexDirection:'row',gap:8}}>
    <Text style={{...base,color:muted}}>{block.ordered?`${block.start+j}.`:'•'}</Text>
    <Text selectable style={{...base,flex:1,minWidth:0}}>{nodes(item)}</Text>
   </View>)}</View>;
   case 'code':return <View key={i} style={{backgroundColor:surface,borderColor:border,borderWidth:1,borderRadius:6,padding:10,gap:4}}>
    {block.language?<Text style={{color:muted,fontSize:11}}>{block.language}</Text>:null}
    <ScrollView horizontal><Text selectable style={{...base,fontSize:12,fontFamily:'monospace'}}>{block.text}</Text></ScrollView>
   </View>;
   case 'table':{
    // Stretch compact tables; reserve readable columns for genuinely wide ones.
    const minTableWidth=block.header.length*148+2;
    return <ScrollView key={i} horizontal style={{width:'100%',maxWidth:'100%',minWidth:0}}
     contentContainerStyle={{flexGrow:1}} testID="markdown-table-scroll">
     <View style={{flexGrow:1,minWidth:minTableWidth,borderColor:border,borderWidth:1,borderRadius:6,overflow:'hidden'}} testID="markdown-table-body">
      {[block.header,...block.rows].map((cells,j)=><View key={j} style={{flexDirection:'row',alignItems:'stretch',backgroundColor:j===0?surface:undefined,borderTopWidth:j===0?0:1,borderColor:border}}>
       {cells.map((cell,k)=><Text key={k} selectable style={{...base,flexBasis:0,flexGrow:1,minWidth:0,paddingHorizontal:12,paddingVertical:8,
        borderLeftWidth:k===0?0:1,borderColor:border,fontWeight:j===0?'700':'400'}}>{nodes(cell)}</Text>)}
      </View>)}
     </View>
    </ScrollView>;
   }
   case 'rule':return <View key={i} style={{height:1,backgroundColor:border}}/>;
  }
 })}
 {pictureCount?<View style={{gap:6}} testID="conversation-images">
  {[...pictures].map(([href,label])=>{
   const inline=inlineImageData(href);
   if(inline&&typeof document!=='undefined')return <img key={href} src={inline} alt={label} loading="lazy" style={{maxWidth:'100%',height:'auto',objectFit:'contain',borderRadius:8}}/>;
   if(/^https?:\/\//i.test(href))return <Pressable key={href} accessibilityRole="link" onPress={()=>{void open(href);}}>
    <Text style={{color:fg,textDecorationLine:'underline'}}>{tr("打开网页图片：")}{label}</Text>
   </Pressable>;
   if(imageScope&&typeof document!=='undefined'&&/^file:\/\/\/(?!\/)/i.test(href))return <ConversationImage key={JSON.stringify([imageScope,href])} scope={imageScope} href={href} label={label} fg={fg} muted={muted}/>;
   return null;
  })}
  {[...pictures.keys()].some(href=>!inlineImageData(href)&&!/^https?:\/\//i.test(href))||pictureCount>pictures.size?
   openOriginal?<Pressable accessibilityRole="button" onPress={openOriginal} style={{alignSelf:'flex-start',borderColor:border,borderWidth:1,borderRadius:6,paddingHorizontal:10,paddingVertical:6}}>
    <Text style={{color:fg}}>{tr("在原会话查看图片")}</Text>
   </Pressable>:<Text style={{color:muted}}>{tr("图片请在原会话查看")}</Text>:null}
 </View>:null}
 {files.size?<View testID="conversation-file-references" style={{gap:6,borderTopWidth:1,borderColor:border,paddingTop:8}}>
  <Text style={{...base,color:muted,fontSize:12}}>{tr("会话文件")}</Text>
  {[...files].map(([path,label])=><View key={path} style={{gap:2}}>
   {label!==path?<Text style={{...base,fontWeight:'600'}}>{label}</Text>:null}
   <Text selectable style={{...base,color:muted,fontSize:12}}>{path}</Text>
   {typeof navigator!=='undefined'&&navigator.clipboard?.writeText?<Pressable accessibilityRole="button" onPress={()=>{void copyFile(path);}}>
    <Text style={{color:fg,textDecorationLine:'underline'}}>{tr("复制路径")}</Text>
   </Pressable>:null}
  </View>)}
  {openOriginal?<Pressable accessibilityRole="button" onPress={openOriginal} style={{alignSelf:'flex-start',borderColor:border,borderWidth:1,borderRadius:6,paddingHorizontal:10,paddingVertical:6}}>
   <Text style={{color:fg}}>{tr("去原会话打开文件")}</Text>
  </Pressable>:null}
  {fileNotice?<Text accessibilityLiveRegion="polite" style={{color:muted}}>{fileNotice}</Text>:null}
 </View>:null}
 {references.size?<View style={{gap:6,borderTopWidth:1,borderColor:border,paddingTop:8}} testID="conversation-web-links">
  <Text style={{...base,color:muted,fontSize:12}}>{tr("网页链接")}</Text>
  {[...references].map(([href,label])=><View key={href} style={{gap:3}}>
   {!openExternalUrl&&Platform?.OS==='web'?
    <Text accessibilityRole="link" style={{...base,textDecorationLine:'underline'}} {...{href,hrefAttrs:{target:'_blank',rel:'noopener noreferrer'}}}>{tr("打开：")}{label}</Text>:
    <Pressable accessibilityRole="link" accessibilityLabel={tr("打开网页：")+label} onPress={()=>{void open(href);}}
     style={{borderWidth:1,borderColor:border,borderRadius:6,paddingHorizontal:10,paddingVertical:6,alignSelf:'flex-start'}}>
     <Text style={{...base,textDecorationLine:'underline'}}>{tr("打开：")}{label}</Text>
    </Pressable>}
   <Text selectable style={{...base,color:muted,fontSize:12}}>{href}</Text>
  </View>)}
 </View>:null}{linkError?<Text selectable style={{...base,color:muted}}>{tr("无法打开，请复制地址：")}{linkError}</Text>:null}</View>;
}
