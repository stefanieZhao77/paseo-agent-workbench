import {useEffect,useRef,type ReactNode} from 'react';
import {View} from 'react-native';

/** On the desktop web runtime, acknowledge only a committed, visible reply. */
export function VisibleReply({onVisible,children}:{onVisible?:()=>void;children:ReactNode}){
 const ref=useRef<unknown>(null);
 useEffect(()=>{
  const node=ref.current;
  if(!onVisible||typeof IntersectionObserver!=='function'||!node||typeof Element==='undefined'||!(node instanceof Element))return;
  let done=false,visible=false;
  const check=()=>{
   if(done||!visible||typeof document==='undefined'||document.visibilityState!=='visible')return;
   done=true;onVisible();
  };
  const observer=new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting&&e.intersectionRect.width>0&&e.intersectionRect.height>0);check();});
  observer.observe(node);
  document.addEventListener('visibilitychange',check);
  return ()=>{done=true;observer.disconnect();document.removeEventListener('visibilitychange',check);};
 },[onVisible]);
 return <View ref={node=>{ref.current=node;}}>{children}</View>;
}
