import {tr} from '../i18n/index.js'
import Markdown from 'react-markdown'
import React,{useEffect,useMemo,useState} from 'react'
import {MarkdownTextPrimitive} from '@assistant-ui/react-markdown'
import {Check,Copy} from 'lucide-react'
import {common,createLowlight} from 'lowlight'
import remarkGfm from 'remark-gfm'
import {prepareReply,resolveCodeLanguage} from './output-language.js'
import './markdown.css'

const highlighter=createLowlight(common)
const plugins=[remarkGfm]
// Keep bursts readable without reparsing Markdown on every high-refresh frame.
const reveal={drainMs:125,maxCharIntervalMs:8,minCommitMs:24}

// Render only text and token spans, never an HTML string from the message.
function tokens(nodes){
 return nodes.map((node,i)=>node.type==='text'?node.value:
  <span key={i} className={node.properties.className?.join(' ')}>{tokens(node.children)}</span>)
}
function CodeBlock({language,code}){
 const [copied,setCopied]=useState(false)
 useEffect(()=>{
  if(!copied)return
  const timer=setTimeout(()=>setCopied(false),1600)
  return ()=>clearTimeout(timer)
 },[copied])
 const resolved=resolveCodeLanguage(language,code)
 const content=useMemo(()=>{
  if(!resolved||resolved==='plaintext'||code.length>32000)return code
  try{
   if(highlighter.registered(resolved))return tokens(highlighter.highlight(resolved,code).children)
  }catch{}
  return code
 },[resolved,code])
 async function copy(){
  try{await navigator.clipboard.writeText(code);setCopied(true)}
  catch{window.prompt(tr("复制代码"),code)}
 }
 return <div className="md-code">
  <div className="md-code-bar"><span>{resolved==='plaintext'?tr("纯文本"):resolved}</span>
   <button type="button" onClick={copy} aria-live="polite">{copied?<><Check size={14}/>{tr("已复制")}</>:<><Copy size={14}/>{tr("复制代码")}</>}</button>
  </div>
  <pre tabIndex={0}><code>{content}</code></pre>
 </div>
}
const localFile=src=>/^\/files\/file_[a-f0-9-]{36}$/.test(src||'')
function Link({href,children,title}){
 return localFile(href)||/^(https?:\/\/|mailto:)/i.test(href||'')?
  <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>:<>{children}</>
}
const components={
 SyntaxHighlighter:CodeBlock,
 table:({children})=><div className="md-table" role="region" aria-label={tr("表格")} tabIndex={0}><table>{children}</table></div>,
 a:Link,
 img:({src,alt})=>localFile(src)?<Link href={src}><img className="reply-image" loading="lazy" src={src} alt={alt||tr("查看图片")}/></Link>:<Link href={src}>{alt||tr("查看图片")}</Link>
}
export function MarkdownReply(){
 return <MarkdownTextPrimitive className="md-reply" components={components} remarkPlugins={plugins} defer smooth={reveal} preprocess={prepareReply}/>
}

const savedComponents={
 a:Link,img:components.img,table:components.table,
 pre:({node})=>{
  const child=node.children[0]
  const lang=child.properties?.className?.find(v=>v.startsWith('language-'))
  return <CodeBlock language={lang?.slice(9)} code={child.children?.[0]?.value||''}/>
 }
}
export function SavedReply({text,structured=false}){
 const source=structured?prepareReply(text,{complete:true}):text
 return <div className="md-reply"><Markdown remarkPlugins={plugins} components={savedComponents}>{source}</Markdown></div>
}
