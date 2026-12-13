import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const esbuild=createRequire(import.meta.url)(process.env.CHECK_ESBUILD);
const m={exports:{}};
new Function('module','exports','require',esbuild.transformSync(readFileSync(new URL('../client/board-dnd.tsx',import.meta.url),'utf8'),{loader:'tsx',jsx:'automatic',format:'cjs'}).code)(m,m.exports,()=>({}));
const {attachHandle,attachDrop}=m.exports;
const start=new EventTarget(),end=new EventTarget(),state={current:null},received=[];
const token={taskId:'id',revision:2,nonce:'specific'};
const dataTransfer=()=>{const values=new Map();return {get types(){return [...values.keys()];},setData:(k,v)=>values.set(k,v),getData:k=>values.get(k)};};
const fire=(target,type,dataTransfer)=>{const event=new Event(type,{cancelable:true});Object.defineProperty(event,'dataTransfer',{value:dataTransfer});target.dispatchEvent(event);return event;};
const offStart=attachHandle(start,()=>token,state),offEnd=attachDrop(end,state,t=>t.revision===2,t=>received.push(t));
const fake=dataTransfer();fake.setData('application/x-paseo-task-revision','specific');
assert.ok(!fire(end,'drop',fake).defaultPrevented);assert.equal(received.length,0);
const internal=dataTransfer();
assert.equal(start.draggable,true);
fire(start,'dragstart',internal);
assert.equal(state.current,token);assert.ok(fire(end,'dragover',internal).defaultPrevented);
const wrong=dataTransfer();wrong.setData('application/x-paseo-task-revision','external');
fire(end,'drop',wrong);assert.equal(received.length,0);
assert.ok(fire(end,'drop',internal).defaultPrevented);assert.deepEqual(received,[token]);
assert.equal(state.current,null);fire(end,'drop',internal);assert.equal(received.length,1);
fire(start,'dragstart',internal);fire(start,'dragend',internal);assert.equal(state.current,null);
offStart();offEnd();assert.equal(start.draggable,false);
console.log('Desktop DOM drag adapter accepts only its own live token; external, duplicate, or ended drag never moves a card.');

const {attachPointerHandle,attachPointerDrop}=m.exports;
const win=new EventTarget(),doc={defaultView:win,elementFromPoint:(x,y)=>x>70?dropChild:undefined};
const handle=Object.assign(new EventTarget(),{style:{},ownerDocument:doc,setPointerCapture(){this.capture=true;},hasPointerCapture(){return this.capture;},releasePointerCapture(){this.capture=false;}});
const target={style:{}},dropChild={parentElement:target};
const captures=[],mouse={current:null};
const firePointer=(node,type,x,pointerId=1,origin)=>{
 const event=new Event(type,{cancelable:true});
 Object.defineProperties(event,{clientX:{value:x},clientY:{value:10},button:{value:0},isPrimary:{value:true},pointerId:{value:pointerId}});
 if(origin)Object.defineProperty(event,'target',{value:origin});
 node.dispatchEvent(event);
 return event;
};
const removeHandle=attachPointerHandle(handle,()=>token,mouse);
const unregister=attachPointerDrop(target,{local:mouse,allowed:t=>t.revision===2,receive:t=>captures.push(t)});
firePointer(handle,'pointerdown',15);
firePointer(win,'pointermove',18);
assert.equal(mouse.current,null);
firePointer(win,'pointerup',18);assert.equal(captures.length,0);
firePointer(handle,'pointerdown',15);
firePointer(win,'pointermove',79);
assert.equal(mouse.current,token);assert.equal(handle.capture,true);assert.match(target.style.outline,/solid/);
firePointer(win,'pointerup',79,2);assert.equal(captures.length,0);
firePointer(win,'pointerup',79);assert.deepEqual(captures,[token]);assert.equal(mouse.current,null);
firePointer(handle,'pointerdown',15);firePointer(win,'pointermove',79);firePointer(win,'pointercancel',79);firePointer(win,'pointerup',79);assert.equal(captures.length,1);
const plainControl={hasAttribute:()=>false},cardButton={hasAttribute:n=>n==='data-handoff-drag-body'};
handle.contains=n=>n===plainControl||n===cardButton;
firePointer(handle,'pointerdown',15,1,{closest:()=>plainControl});firePointer(win,'pointermove',79);firePointer(win,'pointerup',79);
assert.equal(captures.length,1,'a nested interactive control must not drag');
firePointer(handle,'pointerdown',15,1,{closest:()=>cardButton});firePointer(win,'pointermove',79);firePointer(win,'pointerup',79);
assert.equal(captures.length,2,'RN Web native button that represents the task body must drag');
firePointer(handle,'pointerdown',15);firePointer(win,'pointermove',79);unregister();firePointer(win,'pointerup',79);assert.equal(captures.length,2);
removeHandle();
console.log('Pointer drag: threshold, capture, coordinate hit test under a nested target, wrong pointer, cancel, detached target, one action.');

const {bindResizeDivider,clampLaneWidth,laneWidthMin,laneWidthMax}=m.exports;
assert.equal(clampLaneWidth(1),laneWidthMin);assert.equal(clampLaneWidth(1000),laneWidthMax);
const divider=Object.assign(new EventTarget(),{style:{},ownerDocument:doc,setPointerCapture(){this.capture=true;},hasPointerCapture(){return this.capture;},releasePointerCapture(){this.capture=false;}});
let dividerWidth=218;const stopResize=bindResizeDivider(divider,()=>dividerWidth,n=>{dividerWidth=n});
firePointer(divider,'pointerdown',100);firePointer(win,'pointermove',150,2);assert.equal(dividerWidth,218);
firePointer(win,'pointermove',150);firePointer(win,'pointerup',150);assert.equal(dividerWidth,268);assert.equal(divider.capture,false);assert.equal(captures.length,2);
stopResize();
console.log('Lane divider resizing clamps width, tracks only its own pointer and never dispatches a card.');

const {popupPosition}=m.exports;
const a={left:275,right:300,top:260,bottom:285,width:25},view={width:320,height:300};
assert.deepEqual(popupPosition(a,view,80),{width:164,left:136,top:176});
const overhang={left:307,right:332,top:50,bottom:75,width:25};
assert.deepEqual(popupPosition(overhang,view,80),{width:164,left:148,top:79});
const lane={left:100,right:290,top:0,bottom:300,width:190};
assert.deepEqual(popupPosition(a,view,80,lane),{width:164,left:122,top:176});
assert.equal(popupPosition(a,{width:140,height:100},80).width,124);
console.log('Floating card menu clamps to the viewport, flips above near the bottom, and respects the lane when it fits.');

const {bindCardMenu}=m.exports;
const popupWin=new EventTarget(),popupDoc=Object.assign(new EventTarget(),{
 defaultView:popupWin,documentElement:{clientWidth:1400,clientHeight:900},getElementById:()=>null
});
let clickedRect={left:990,right:1017,top:345,bottom:370,width:27,height:25};
const anchor=Object.assign(new EventTarget(),{nodeType:1,ownerDocument:popupDoc,isConnected:true,
 getAttribute:k=>k==='data-handoff-menu-anchor'?'session:one':null,closest:()=>null,
 getBoundingClientRect:()=>clickedRect,contains:target=>target===anchor,focus(){}});
const props=new Map();let shown=0,hidden=0,dismissed=0;
const menu={ownerDocument:popupDoc,previousElementSibling:anchor,
 style:{setProperty:(k,v,p)=>props.set(k,[v,p]),removeProperty:k=>props.delete(k)},
 setAttribute(){},removeAttribute(){},contains:()=>false,getBoundingClientRect:()=>({height:80}),
 showPopover(){shown++;assert.deepEqual(props.get('left'),['853px','important']);assert.equal(props.get('visibility')[0],'hidden');},hidePopover(){hidden++;}};
const unbind=bindCardMenu(menu,'session:one',anchor,()=>dismissed++);
assert.equal(shown,1);assert.deepEqual(props.get('top'),['374px','important']);assert.deepEqual(props.get('right'),['auto','important']);
clickedRect={left:755,right:782,top:812,bottom:837,width:27,height:25};
popupWin.dispatchEvent(new Event('scroll'));assert.equal(props.get('left')[0],'618px');assert.equal(props.get('top')[0],'728px');
clickedRect={left:0,right:0,top:0,bottom:0,width:0,height:0};
popupWin.dispatchEvent(new Event('resize'));assert.equal(dismissed,1);assert.equal(props.get('visibility')[0],'hidden');
unbind();assert.equal(hidden,1);
assert.equal(bindCardMenu(menu,'session:one',null,()=>{}),undefined);assert.equal(shown,1,'zero-sized anchor must not show at the viewport origin');
console.log('Floating menu resolves the clicked button or a matching sibling, pins before opening, follows scroll, and rejects zero bounds.');
