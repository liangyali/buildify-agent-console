import React,{useLayoutEffect,useRef,useState} from 'react'
import {ThreadPrimitive as Thread,useAuiState} from '@assistant-ui/react'
import {ArrowDown} from 'lucide-react'
import {tr} from '../../i18n/index.js'
import './message-viewport.css'

export function MessageViewport({children}){
 const viewport=useRef(null),body=useRef(null),following=useRef(true)
 const writtenTop=useRef(0)
 const [away,setAway]=useState(false)
 const lastUser=useAuiState(s=>s.thread.messages.findLast(m=>m.role==='user')?.id)
 function resume(){
  following.current=true
  setAway(false)
  const el=viewport.current
  if(el){
   el.scrollTop=el.scrollHeight
   writtenTop.current=el.scrollTop
  }
 }
 useLayoutEffect(resume,[lastUser])
 useLayoutEffect(()=>{
  const el=viewport.current
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame=0,previous=0
  const gap=()=>el.scrollHeight-el.clientHeight-el.scrollTop
  function onScroll(){
   // Distinguish our own writes from wheel, touch and scrollbar changes.
   if(following.current&&Math.abs(el.scrollTop-writtenTop.current)<1)return
   following.current=gap()<=4
   writtenTop.current=el.scrollTop
   setAway(!following.current)
  }
  function follow(now){
   frame=0
   onScroll()
   if(!following.current)return
   const distance=gap()
   const dt=previous?now-previous:16
   previous=now
   if(reduced.matches||distance<1||distance>el.clientHeight){
    resume()
    return
   }
   el.scrollTop+=Math.max(1,distance*(1-Math.exp(-dt/48)))
   writtenTop.current=el.scrollTop
   if(gap()>0.5)frame=requestAnimationFrame(follow)
  }
  const observer=new ResizeObserver(()=>{
   if(!following.current&&gap()<=4)resume()
   if(following.current&&!frame){
    previous=0
    frame=requestAnimationFrame(follow)
   }
  })
  observer.observe(el)
  observer.observe(body.current)
  el.addEventListener('scroll',onScroll,{passive:true})
  return ()=>{
   cancelAnimationFrame(frame)
   observer.disconnect()
   el.removeEventListener('scroll',onScroll)
  }
 },[])
 return <div className="message-pane">
  <Thread.Viewport ref={viewport} className="viewport" autoScroll={false}
    scrollToBottomOnInitialize={false} scrollToBottomOnRunStart={false} scrollToBottomOnThreadSwitch={false}>
   <div ref={body} className="message-body">{children}</div>
  </Thread.Viewport>
  {away&&<button type="button" className="jump-latest" onClick={resume}><ArrowDown size={14}/>{tr("回到最新")}</button>}
 </div>
}
