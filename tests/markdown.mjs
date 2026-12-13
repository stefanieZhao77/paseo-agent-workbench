import assert from 'node:assert/strict';
const {parseMarkdown,safeMarkdownHref,inlineImageData,workspaceReferenceLabel}=await import('../shared/markdown.ts');
const input=[
  '# 结论','A **bold** and *italic* with `raw` plus [docs](https://www.example.com/a?q=1).',
  '', '> **Quote**','> second line','','4. one','5. two','','- one','- two',
  '', '| **A** | B |','| :--- | ---: |','| `a|b` | one \\| two |',
  '', '```ts','const a = "**not bold**";','```','','---','',
  '<script>bad()</script> ![Image caption](https://example.com/tracker) [Bad](javascript:alert%281%29) [Local](/settings)',
].join('\n');
const result=parseMarkdown(input);
assert.deepEqual(result.map(r=>r.kind),['heading','paragraph','quote','list','list','table','code','rule','paragraph']);
assert.equal(result[0].level,1);
assert.equal(result[1].content.find(i=>i.kind==='strong').text,'bold');
assert.equal(result[1].content.find(i=>i.kind==='emphasis').text,'italic');
assert.equal(result[1].content.find(i=>i.kind==='code').text,'raw');
assert.deepEqual(result[1].content.find(i=>i.kind==='link'),{kind:'link',text:'docs',href:'https://www.example.com/a?q=1'});
assert.equal(result[3].start,4);
assert.deepEqual(result[4].items.map(i=>i[0].text),['one','two']);
assert.equal(result[5].header[0][0].kind,'strong');
assert.equal(result[5].rows[0][0][0].text,'a|b');
assert.equal(result[5].rows[0][1][0].text,'one | two');
assert.deepEqual(result[6],{kind:'code',language:'ts',text:'const a = "**not bold**";'});
assert.deepEqual(result[8].content,[{kind:'text',text:'<script>bad()</script> '},{kind:'image',text:'Image caption',href:'https://example.com/tracker'},{kind:'text',text:' Bad '},{kind:'file',text:'Local',href:'/settings'}]);
assert.equal(parseMarkdown('\\*literal\\* and a_b_c')[0].content[0].text,'*literal* and a_b_c');
for(const s of ['javascript:alert(1)','data:text/html,hack','file:///etc/passwd','//example.com','https://','https://evil.test\\x','https://foo@example.com','https://ex\nample.com'])assert.equal(safeMarkdownHref(s),undefined);
assert.equal(parseMarkdown('~~~txt\nhello\n~~~\nthen plain').length,2);
assert.equal(parseMarkdown('a'.repeat(60001)).at(-1).content[0].text,'（内容过长，预览已截断）');
console.log('Markdown: formatting, code, tables, literal markup, non-actionable images/unsafe links, and display bound passed.');

const preview=parseMarkdown('[Docs](https://example.org/docs/Foo_(bar)) https://example.org/news。 [WSL diff](/home/example/Project/out.md#L3) [Windows](<C:\\work space\\result.md>) [Local](file:///etc/hosts) [JS](javascript:bad)');
const inline=preview.flatMap(b=>b.content??[]);
assert.deepEqual(inline.filter(p=>p.kind==='link').map(p=>p.href),['https://example.org/docs/Foo_(bar)','https://example.org/news']);
assert.deepEqual(inline.filter(p=>p.kind==='file').map(p=>p.href),['/home/example/Project/out.md#L3','C:\\work space\\result.md','file:///etc/hosts']);
assert.ok(!inline.some(p=>p.kind==='link'&&(p.href.startsWith('file:')||p.href.startsWith('javascript:'))));


const {readFileSync}=await import('node:fs');
const {createRequire}=await import('node:module');
const esbuild=createRequire(import.meta.url)(process.env.CHECK_ESBUILD);
const jsx=(type,props)=>({type,props});
let platform='web',error='',called=[],sdkCalled=[];
let external;
const sdk={get openExternalUrl(){return external;}};
const rn={Text:'Text',View:'View',ScrollView:'ScrollView',Pressable:'Pressable',Platform:{get OS(){return platform;}},
 Linking:{openURL:async url=>{called.push(url);throw Error('fixture failure');}}};
const m={exports:{}};
new Function('module','exports','require',esbuild.transformSync(readFileSync(new URL('../client/message-markdown.tsx',import.meta.url),'utf8'),{loader:'tsx',jsx:'automatic',format:'cjs'}).code)(
 m,m.exports,name=>name.endsWith('/i18n')?{tr:(text)=>text}:name==='react-native'?rn:name==='@getpaseo/plugin/client'?sdk:name==='react'?{useState:()=>[error,value=>error=value]}:name==='react/jsx-runtime'?{jsx,jsxs:jsx}:{parseMarkdown,inlineImageData,workspaceReferenceLabel});
const flatten=node=>!node?[]:Array.isArray(node)?node.flatMap(flatten):typeof node==='object'?[node,...flatten(node.props.children)]:[];
const props={source:'[Example](https://example.org/a) [WSL output](/home/example/project/file.md) [Unsafe](file:///etc/shadow)',fg:'#fff',muted:'#888',border:'#555',surface:'#222'};
const rendered=()=>flatten(m.exports.MessageMarkdown(props));
let links=rendered().filter(n=>n.props.accessibilityRole==='link');
assert.equal(links.length,1);
assert.equal(links[0].props.href,'https://example.org/a');
assert.deepEqual(links[0].props.hrefAttrs,{target:'_blank',rel:'noopener noreferrer'});
assert.deepEqual(called,[]);
platform='windows';
links=rendered().filter(n=>n.props.accessibilityRole==='link');
assert.deepEqual(called,[]);
links[0].props.onPress();
await new Promise(resolve=>setTimeout(resolve,0));
assert.deepEqual(called,['https://example.org/a']);
assert.ok(rendered().some(n=>Array.isArray(n.props.children)&&n.props.children.join('').includes('无法打开，请复制地址：https://example.org/a')));
console.log('Conversation links: web anchor, explicit native navigation, rejected open copy fallback, and non-actionable filesystem paths passed (synthetic).');
external=async url=>{sdkCalled.push(url);};
platform='web';
links=rendered().filter(n=>n.props.accessibilityRole==='link');
assert.equal(links.length,1);
assert.equal(links[0].props.href,undefined);
assert.deepEqual(sdkCalled,[]);
links[0].props.onPress();
await new Promise(resolve=>setTimeout(resolve,0));
assert.deepEqual(sdkCalled,['https://example.org/a']);
assert.equal(error,'');

for(const colCount of [2,7]){
 const row=x=>'| '+Array.from({length:colCount},(_,i)=>x+i).join(' | ')+' |';
 const divider='| '+'--- | '.repeat(colCount);
 const view=flatten(m.exports.MessageMarkdown({...props,source:[row('Test heading '),divider,row('Longer detail wrapping in the body ')].join('\n')}));
 const scroll=view.find(x=>x.props.testID==='markdown-table-scroll');
 assert.equal(scroll.props.style.width,'100%');
 assert.equal(scroll.props.style.maxWidth,'100%');
 assert.equal(scroll.props.contentContainerStyle.flexGrow,1);
 assert.equal(scroll.props.horizontal,true);
 const body=view.find(x=>x.props.testID==='markdown-table-body');
 assert.equal(body.props.style.flexGrow,1);
 assert.equal(body.props.style.minWidth,colCount*148+2);
 const cells=flatten(body).filter(x=>x.type==='Text'&&x.props.selectable);
 assert.equal(cells.length,colCount*2);
 for(const cell of cells){
  assert.equal(cell.props.style.width,undefined);
  assert.equal(cell.props.style.flexBasis,0);
  assert.equal(cell.props.style.flexGrow,1);
  assert.equal(cell.props.style.minWidth,0);
  assert.equal(cell.props.numberOfLines,undefined);
 }
}
console.log('Conversation tables: full-width flexible columns and table-local horizontal scrolling (synthetic).');
const privatePicture=parseMarkdown('![图](file:///tmp/brief.png) ![跟踪像素](https://example.com/pixel.png)')[0].content;
assert.equal(privatePicture.filter(p=>p.kind==='image').length,2);
assert.equal(privatePicture.find(p=>p.kind==='image').href,'file:///tmp/brief.png');
assert.ok(!privatePicture.some(p=>p.kind==='link'));
const tinyPng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqioAAAAASUVORK5CYII=';
assert.equal(inlineImageData(tinyPng),tinyPng);
assert.equal(inlineImageData('data:image/png;base64,SGVsbG8='),undefined);
assert.equal(inlineImageData(tinyPng.replace('/png','/svg+xml')),undefined);
let original=0;
globalThis.document={};
try {
 const view=flatten(m.exports.MessageMarkdown({...props,source:['![已带图]('+tinyPng+')','![网页图](https://example.com/pixel.png)','![会话文件](file:///tmp/brief.png)','![相对路径](./test.png)'].join('\n'),openOriginal:()=>original++}));
 assert.equal(view.filter(n=>n.type==='img').length,1);
 assert.equal(view.find(n=>n.type==='img').props.src,tinyPng);
 assert.ok(!view.some(n=>n.type==='img'&&n.props.src.includes('example.com')));
 const open=view.find(n=>n.type==='Pressable'&&n.props.children?.props?.children==='在原会话查看图片');
 assert.ok(open);open.props.onPress();assert.equal(original,1);
 assert.equal(view.filter(n=>n.props.accessibilityRole==='link').length,1);
}finally{delete globalThis.document;}
console.log('Conversation images: inline raster verified, no automatic external fetch or file read, and one original-conversation fallback.');


let origin=0;
const pathMarkup=flatten(m.exports.MessageMarkdown({...props,source:'[交付稿](/home/example/out.md#L27) 和 `docs/sheet.csv`',openOriginal:()=>origin++}));
assert.equal(pathMarkup.find(n=>n.props.testID==='conversation-file-references')?.type,'View');
assert.ok(pathMarkup.some(n=>n.props.selectable&&n.props.children==='/home/example/out.md#L27'));
assert.ok(pathMarkup.some(n=>n.props.selectable&&n.props.children==='docs/sheet.csv'));
assert.ok(!pathMarkup.some(n=>n.props.accessibilityRole==='link'));
pathMarkup.find(n=>n.type==='Pressable'&&n.props.children?.props?.children==='去原会话打开文件').props.onPress();
assert.equal(origin,1);
console.log('Conversation file references retain exact path and line fragment and use original host navigation rather than raw file URLs.');
