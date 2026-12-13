import {tr} from '../shared/i18n';
import {useEffect,useRef,type ReactNode} from 'react';
import {View,type StyleProp,type ViewStyle} from 'react-native';

const mime='application/x-paseo-task-revision';
export type DropLane='backlog'|'start'|'done';
export type BoardDragToken={taskId:string;revision:number;nonce:string};
export type BoardDragRef={current:BoardDragToken|null};
export function attachHandle(node:HTMLElement,token:()=>BoardDragToken,local:BoardDragRef){
 node.draggable=true;
 const start=(event:DragEvent)=>{
  if(!event.dataTransfer)return;
  const next=token();
  local.current=next;
  event.dataTransfer.effectAllowed='move';
  event.dataTransfer.setData(mime,next.nonce);
 };
 const end=()=>{local.current=null;};
 node.addEventListener('dragstart',start);
 node.addEventListener('dragend',end);
 return ()=>{node.draggable=false;node.removeEventListener('dragstart',start);node.removeEventListener('dragend',end);};
}
export function attachDrop(node:HTMLElement,local:BoardDragRef,allowed:(token:BoardDragToken)=>boolean,receive:(token:BoardDragToken)=>void){
 const over=(event:DragEvent)=>{
  if(!local.current||!event.dataTransfer||!Array.from(event.dataTransfer.types).includes(mime)||!allowed(local.current))return;
  event.preventDefault();event.dataTransfer.dropEffect='move';
 };
 const drop=(event:DragEvent)=>{
  const token=local.current;
  if(!token||!event.dataTransfer||event.dataTransfer.getData(mime)!==token.nonce||!allowed(token))return;
  event.preventDefault();event.stopPropagation();
  local.current=null;
  receive(token);
 };
 node.addEventListener('dragover',over);
 node.addEventListener('drop',drop);
 return ()=>{node.removeEventListener('dragover',over);node.removeEventListener('drop',drop);};
}
type PointerDrop={local:BoardDragRef;allowed:(t:BoardDragToken)=>boolean;receive:(t:BoardDragToken)=>void};
const pointerTargets=new Map<HTMLElement,PointerDrop>();
export function attachPointerDrop(node:HTMLElement,target:PointerDrop){
 pointerTargets.set(node,target);
 return ()=>{if(pointerTargets.get(node)===target)pointerTargets.delete(node);};
}
export function attachPointerHandle(node:HTMLElement,token:()=>BoardDragToken,local:BoardDragRef){
 const owner=node.ownerDocument,win=owner.defaultView;
 if(!win)return ()=>{};
 let gesture:{id:number;x:number;y:number;dragging:boolean;token:BoardDragToken}|null=null;
 let suppressClick=false;
 let highlight:HTMLElement|null=null;
 let priorOutline='';
 const beforeTouch=node.style.touchAction,beforeSelect=node.style.userSelect,beforeCursor=node.style.cursor;
 node.style.touchAction='none';node.style.userSelect='none';node.style.cursor='grab';
 const priorRegion=node.style.getPropertyValue?.('-webkit-app-region')??'';
 node.style.setProperty?.('-webkit-app-region','no-drag');
 node.setAttribute?.('data-handoff-card-drag','');
 const cursorSheet=owner.createElement?.('style');
 if(cursorSheet){cursorSheet.textContent='[data-handoff-card-drag],[data-handoff-card-drag] [data-handoff-drag-body]{cursor:grab!important}[data-handoff-card-drag][data-handoff-dragging],[data-handoff-card-drag][data-handoff-dragging] [data-handoff-drag-body]{cursor:grabbing!important}';node.appendChild(cursorSheet);}

 const point=(event:PointerEvent)=>{
  let el=owner.elementFromPoint(event.clientX,event.clientY);
  while(el){
   const hit=pointerTargets.get(el);
   if(hit&&hit.local===local&&local.current&&hit.allowed(local.current))return {hit,element:el as HTMLElement};
   el=el.parentElement;
  }
  // Paseo's scroll layer and drag capture can cause hit-testing to return
  // an ancestor. Limit the fallback to real, visible same-board columns.
  for(const [element,hit] of pointerTargets){
   if(hit.local!==local||!local.current||!hit.allowed(local.current)||!element.isConnected||element.ownerDocument!==owner)continue;
   const rect=element.getBoundingClientRect();
   if(event.clientX<rect.left||event.clientX>=rect.right||event.clientY<rect.top||event.clientY>=rect.bottom)continue;
   if(owner.elementFromPoint(event.clientX,event.clientY)?.contains(element))return {hit,element};
  }
 };
 const emphasize=(element:HTMLElement|null)=>{
  if(element===highlight)return;
  if(highlight)highlight.style.outline=priorOutline;
  highlight=element;
  if(highlight){priorOutline=highlight.style.outline;highlight.style.outline='2px solid #6b91e9';}
 };
 const reset=()=>{
  const id=gesture?.id;
  if(gesture?.dragging)local.current=null;
  gesture=null;node.style.cursor='grab';if(node.dataset)delete node.dataset.handoffDragging;emphasize(null);
  if(id!==undefined)try{if(node.hasPointerCapture(id))node.releasePointerCapture(id);}catch{/* pointer gone */}
 };
 const down=(event:PointerEvent)=>{
  if(gesture||event.button!==0||event.isPrimary===false)return;
  const origin=event.target as Element|null;
  const control=origin?.closest?.('button,input,textarea,select,a,[role=button],[data-no-card-drag]');
  if(control&&node.contains(control)&&(!control.hasAttribute('data-handoff-drag-body')||control.hasAttribute('data-no-card-drag'))){
   return;
  }
  suppressClick=false;
  gesture={id:event.pointerId,x:event.clientX,y:event.clientY,dragging:false,token:token()};
 };
 const move=(event:PointerEvent)=>{
  if(!gesture||event.pointerId!==gesture.id)return;
  if(!gesture.dragging){
   if(Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)<6)return;
   gesture.dragging=true;suppressClick=true;local.current=gesture.token;node.style.cursor='grabbing';node.dataset&&(node.dataset.handoffDragging='yes');
   try{node.setPointerCapture(gesture.id);}catch{/* window listeners still track the gesture */}
  }
  event.preventDefault();event.stopPropagation();emphasize(point(event)?.element??null);
 };
 const up=(event:PointerEvent)=>{
  if(!gesture||event.pointerId!==gesture.id)return;
  const current=local.current;
  const destination=gesture.dragging&&current?point(event)?.hit:undefined;
  if(gesture.dragging){event.preventDefault();event.stopPropagation();}
  reset();
  if(destination&&current)destination.receive(current);
 };
 const cancel=(event:PointerEvent)=>{if(event.pointerId===gesture?.id)reset();};
 const click=(event:MouseEvent)=>{if(suppressClick){suppressClick=false;event.preventDefault();event.stopImmediatePropagation();}};
 const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&gesture)reset();};
 node.addEventListener('pointerdown',down,true);
 win.addEventListener('pointermove',move,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',cancel,true);
 win.addEventListener('blur',reset);win.addEventListener('keydown',key,true);
 return ()=>{
  reset();
  node.removeEventListener('pointerdown',down,true);
  win.removeEventListener('pointermove',move,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',cancel,true);
  win.removeEventListener('blur',reset);win.removeEventListener('keydown',key,true);
  if(priorRegion)node.style.setProperty?.('-webkit-app-region',priorRegion);else node.style.removeProperty?.('-webkit-app-region');
  cursorSheet?.remove();node.removeAttribute?.('data-handoff-card-drag');
  node.style.touchAction=beforeTouch;node.style.userSelect=beforeSelect;node.style.cursor=beforeCursor;
 };
}
const isDom=(n:unknown):n is HTMLElement=>{
 const el=n as HTMLElement|null;
 return !!el&&el.nodeType===1&&!!el.ownerDocument&&typeof el.addEventListener==='function';
};
export function CardDragSurface({id,revision,local,children}:{id:string;revision:number;local:BoardDragRef;children:ReactNode}){
 const ref=useRef<unknown>(null);
 const live=useRef({id,revision});live.current={id,revision};
 useEffect(()=>{
  const node=isDom(ref.current)?ref.current:typeof document==='undefined'?null:document.getElementById('handoff-drag:'+id);
  if(!isDom(node))return;
  return attachPointerHandle(node,()=>({taskId:live.current.id,revision:live.current.revision,nonce:globalThis.crypto?.randomUUID?.()??String(Math.random())}),local);
 },[id,local]);
 return <View ref={node=>{ref.current=node}} nativeID={'handoff-drag:'+id} testID={'card-drag-surface:'+id}>{children}</View>;
}
type PopupBounds=Pick<DOMRect,'left'|'right'|'top'|'bottom'|'width'>;
export function popupPosition(anchor:PopupBounds,viewport:{width:number;height:number},height:number,lane?:PopupBounds){
 const width=Math.min(164,Math.max(0,viewport.width-16));
 const leftBound=lane&&lane.width>=width+8?Math.max(8,lane.left+4):8;
 const rightBound=lane&&lane.width>=width+8?Math.min(viewport.width-8,lane.right-4):viewport.width-8;
 const left=Math.max(8,Math.min(viewport.width-width-8,Math.max(leftBound,Math.min(rightBound-width,anchor.right-width))));
 const below=anchor.bottom+4,above=anchor.top-height-4;
 return {width,left,top:Math.max(8,Math.min(viewport.height-height-8,below+height<=viewport.height-8?below:above))};
}
export function bindCardMenu(menu:HTMLElement,id:string,trigger:unknown,close:()=>void){
  const doc=menu.ownerDocument,win=doc.defaultView;
  const validAnchor=(el:unknown):el is HTMLElement=>isDom(el)&&el.ownerDocument===doc&&el.isConnected&&
   el.getAttribute('data-handoff-menu-anchor')===id;
  const anchor=[trigger,menu.previousElementSibling,doc.getElementById('handoff-action:'+id)].find(validAnchor);
  if(!win||!anchor)return;
  const bounds=()=>{
   const a=anchor.getBoundingClientRect();
   const viewport={width:doc.documentElement.clientWidth,height:doc.documentElement.clientHeight};
   if(!anchor.isConnected||!a.width||!a.height||viewport.width<=16||viewport.height<=16||
    a.right<=0||a.left>=viewport.width||a.bottom<=0||a.top>=viewport.height)return;
   return {a,viewport,lane:anchor.closest('[data-handoff-lane]')?.getBoundingClientRect()};
  };
  const first=bounds();
  if(!first)return;
  const popup=menu as HTMLElement&{showPopover?:()=>void;hidePopover?:()=>void};
  const pin=(name:string,value:string)=>menu.style.setProperty(name,value,'important');
  const position=(b:NonNullable<ReturnType<typeof bounds>>,height:number)=>{
   const {width,left,top}=popupPosition(b.a,b.viewport,height,b.lane);
   pin('left',left+'px');pin('top',top+'px');pin('width',width+'px');
   pin('max-height',Math.max(0,b.viewport.height-16)+'px');
  };
  // Use physical longhands: do not let the popover's default inset or RN Web's
  // right/top fallback participate in fixed positioning.
  pin('visibility','hidden');
  pin('position','fixed');pin('right','auto');pin('bottom','auto');pin('margin','0');
  pin('box-sizing','border-box');pin('max-width','none');pin('overflow-y','auto');
  position(first,0);
  let topLayer=false;
  if(typeof popup.showPopover==='function'){
   popup.setAttribute('popover','manual');
   try{popup.showPopover();topLayer=true;}catch{popup.removeAttribute('popover');}
  }
  const layout=()=>{
   const b=bounds();
   if(!b){pin('visibility','hidden');close();return;}
   position(b,0);
   position(b,menu.getBoundingClientRect().height);
   menu.style.removeProperty('visibility');
  };
  const outside=(e:Event)=>{const target=e.target as Node|null;if(target&&!menu.contains(target)&&!anchor.contains(target))close();};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){close();anchor.focus();}};
  layout();
  win.addEventListener('resize',layout);win.addEventListener('scroll',layout,true);
  doc.addEventListener('pointerdown',outside,true);doc.addEventListener('keydown',key);
  return ()=>{if(topLayer)try{popup.hidePopover?.();}catch{}
   win.removeEventListener('resize',layout);win.removeEventListener('scroll',layout,true);
   doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',key);
  };
}
export function FloatingCardMenu({id,trigger,children,close,style}:{id:string;trigger?:unknown;children:ReactNode;close:()=>void;style?:StyleProp<ViewStyle>}){
 const ref=useRef<unknown>(null),onClose=useRef(close);onClose.current=close;
 useEffect(()=>{
  const menu=isDom(ref.current)?ref.current:typeof document==='undefined'?null:document.getElementById('handoff-popup:'+id);
  if(menu)return bindCardMenu(menu,id,trigger,()=>onClose.current());
 },[id]);
 return <View ref={node=>{ref.current=node}} nativeID={'handoff-popup:'+id} testID={'task-menu:'+id} style={style}>{children}</View>;
}
export const laneWidthMin=176,laneWidthMax=520;
export const clampLaneWidth=(n:number)=>Math.max(laneWidthMin,Math.min(laneWidthMax,Math.round(n)));
export function bindResizeDivider(node:HTMLElement,current:()=>number,change:(width:number)=>void){
 const win=node.ownerDocument.defaultView;if(!win)return ()=>{};
 let gesture:{id:number;pageX:number;width:number}|undefined;
 const saved=node.style.touchAction;node.style.touchAction='none';
 const finish=()=>{
  const id=gesture?.id;gesture=undefined;
  if(id!==undefined)try{if(node.hasPointerCapture(id))node.releasePointerCapture(id);}catch{/* native pointer ended */}
 };
 function down(e:PointerEvent){
  if(e.button!==0||e.isPrimary===false||gesture)return;
  gesture={id:e.pointerId,pageX:e.clientX,width:current()};
  e.stopPropagation();e.preventDefault();
  try{node.setPointerCapture(e.pointerId);}catch{/* window listeners also track moves */}
 }
 function move(e:PointerEvent){
  if(!gesture||gesture.id!==e.pointerId)return;
  e.stopPropagation();e.preventDefault();
  change(clampLaneWidth(gesture.width+e.clientX-gesture.pageX));
 }
 function up(e:PointerEvent){if(gesture?.id!==e.pointerId)return;move(e);finish();}
 function cancel(e:PointerEvent){if(gesture?.id===e.pointerId)finish();}
 function key(e:KeyboardEvent){
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  e.preventDefault();e.stopPropagation();
  change(clampLaneWidth(current()+(e.key==='ArrowRight'?12:-12)));
 }
 node.addEventListener('pointerdown',down,true);node.addEventListener('keydown',key);
 win.addEventListener('pointermove',move,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',cancel,true);
 win.addEventListener('blur',finish);
 return ()=>{finish();node.style.touchAction=saved;node.removeEventListener('pointerdown',down,true);node.removeEventListener('keydown',key);
 win.removeEventListener('pointermove',move,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',cancel,true);win.removeEventListener('blur',finish);};
}

export function ResizeDivider({label,width,change}:{label:string;width:number;change:(width:number)=>void}){
 const options=useRef({width,change});options.current={width,change};
 const ref=useRef<unknown>(null);
 useEffect(()=>{
  const node=ref.current;if(!isDom(node))return;
  node.style.cursor='col-resize';
  node.tabIndex=0;
  return bindResizeDivider(node,()=>options.current.width,n=>options.current.change(n));
 },[]);
 return <View ref={node=>{ref.current=node}} accessibilityLabel={tr("调整")+label+tr("宽度")} accessibilityRole="adjustable"
  accessibilityValue={{min:laneWidthMin,max:laneWidthMax,now:width}}
  style={{position:'absolute',top:0,right:0,bottom:0,width:10,zIndex:2,alignItems:'center',justifyContent:'center'}}>
  <View pointerEvents="none" style={{height:'100%',borderRightWidth:1,borderColor:'#52607855'}}/>
 </View>;
}

export function DropLaneArea({label,local,allowed,receive,children,style,testID}:{label:string;local:BoardDragRef;allowed?:((t:BoardDragToken)=>boolean);receive?:((t:BoardDragToken)=>void);children?:ReactNode;style?:StyleProp<ViewStyle>;testID?:string}){
 const ref=useRef<unknown>(null);
 const action=useRef({allowed,receive});action.current={allowed,receive};
 useEffect(()=>{
  const node=ref.current;
  if(!isDom(node))return;
  return attachPointerDrop(node,{local,allowed:t=>!!action.current.allowed?.(t),receive:t=>action.current.receive?.(t)});
 },[local,label]);
 return <View ref={node=>{ref.current=node;}} nativeID={'handoff-lane:'+label} testID={testID} accessibilityLabel={label} style={style}>{children}</View>;
}
