import {tr} from '../i18n/index.js'
import React from 'react'
import './mascots.css'

const ink='#302747'
function Eyes({x=13,y=52,r=4.8,color=ink}){
 return <g className="pet-eyes">{[-1,1].map(side=>
  <g key={side} transform={`translate(${48+x*side} ${y})`}>
   <ellipse rx={r} ry={r*1.16} fill={color}/>
   <circle cx={-r*.28} cy={-r*.43} r={r*.31} fill="white"/>
  </g>)}</g>
}
function Cheeks({x=21,y=59}){
 return <g fill="#ff8597" opacity=".8"><ellipse cx={48-x} cy={y} rx="6" ry="3.3"/><ellipse cx={48+x} cy={y} rx="6" ry="3.3"/></g>
}
function Smile({y=58}){
 return <path d={`M42 ${y}q6 8 12 0`} fill="none" stroke={ink} strokeWidth="3.4"/>
}
function Paws({color='white'}){
 return <g fill={color}>{[28,68].map(x=><g key={x}><ellipse cx={x} cy="81" rx="10" ry="8" fill={ink} opacity=".1"/><ellipse cx={x} cy="78" rx="10" ry="8"/></g>)}</g>
}
function Cat(){
 return <>
  <path d="M12 52C6 3 90 3 84 52" stroke="#6551bf" strokeWidth="8" fill="none"/>
  <path fill="#ddd8ff" d="M16 45Q10 1 24 11L43 25H53L72 11Q86 1 80 45Z"/>
  <path fill="#f3a5cc" d="M21 37L21 18 37 29M75 37V18L59 29"/>
  <path fill="#fffaff" d="M17 37Q48 7 79 37Q97 79 48 80Q-1 79 17 37"/>
  <path d="M40 23l2 7m6-8v10m8-9-2 7" stroke="#d4cbff" strokeWidth="4"/>
  {[7,75].map(x=><g key={x}><rect x={x} y="39" width="14" height="27" rx="7" fill="#6249be"/><rect x={x+2} y="40" width="10" height="20" rx="5" fill="#9276ff"/></g>)}
  <Eyes/><Cheeks x={19} y={60}/>
  <path d="M41 59q3 6 7 0 4 6 7 0" fill="none" stroke={ink} strokeWidth="3"/>
  <Paws/>
 </>
}
function Whale(){
 return <>
  <g className="pet-accent" fill="#599ff8"><path d="M44 28Q21 12 33 8Q44 5 44 28M49 28Q48 4 61 10Q69 16 49 28"/><circle cx="23" cy="21" r="3"/></g>
  <path fill="#4187df" d="M68 55Q64 32 78 35L81 42Q98 31 92 48Q90 57 73 59"/>
  <path fill="#5bb7ff" d="M8 57C8 18 63 9 75 46L86 52Q84 82 44 82Q8 82 8 57"/>
  <path fill="#f2ffff" d="M9 65Q27 75 60 65L81 60Q74 82 44 82Q16 82 9 65"/>
  <path d="M23 37q4-5 12-6" fill="none" stroke="#ade7ff" strokeWidth="5"/>
  <path d="M69 56Q94 61 81 70Q71 74 64 63" fill="#378de8"/>
  <g transform="translate(-7 0)"><Eyes x={16}/><Cheeks x={22}/><Smile y={55}/></g>
 </>
}
function Puppy(){
 return <>
  <path fill="#e58a42" d="M16 47Q5 -8 39 22H57Q91 -8 80 47"/>
  <path fill="#fcabb0" d="M20 36L18 17 34 27M76 36L78 17 62 27"/>
  <path fill="#ffb356" d="M11 53Q15 17 48 19Q81 17 85 53Q90 80 48 80Q6 80 11 53"/>
  <path fill="#fffbeb" d="M11 53Q34 61 44 24Q48 15 52 24Q62 61 85 53Q90 80 48 80Q6 80 11 53"/>
  <Eyes x={16} y={47}/><Cheeks x={24} y={56}/>
  <path fill={ink} d="M41 55Q39 50 48 50T55 55Q48 64 41 55"/>
  <path fill="#fa7886" d="M42 62Q48 59 54 62V66A6 6 0 0 1 42 66Z"/>
  <path d="M38 61q5 4 10-2 5 6 10 2" stroke={ink} strokeWidth="3" fill="none"/>
  <path fill="#4785e7" d="M48 80Q29 64 31 80T48 84Q67 96 65 80T48 80"/><circle cx="48" cy="81" r="6" fill="#83b5ff"/>
 </>
}
function Robot(){
 return <>
  <path d="M48 14v14" stroke="#277f85" strokeWidth="5"/><circle className="pet-accent" cx="48" cy="14" r="8" fill="#fc797d"/>
  <rect x="4" y="40" width="88" height="26" rx="10" fill="#35b3ac"/>
  <rect x="12" y="25" width="72" height="56" rx="23" fill="#afe4dc"/>
  <rect x="12" y="22" width="72" height="55" rx="23" fill="white"/>
  <rect x="19" y="31" width="58" height="38" rx="17" fill="#233853"/>
  <Eyes color="#76fff0" y={48} r={5}/><Cheeks x={19} y={56}/>
  <path d="M43 55q5 6 10 0" stroke="#79fff7" strokeWidth="3" fill="none"/><Paws/>
 </>
}
function Bunny(){
 return <>
  {[32,64].map(x=><g key={x} transform={`rotate(${x-48} ${x} 34)`}><rect x={x-10} y="5" width="20" height="43" rx="10" fill="#fffafa"/><rect x={x-5} y="11" width="10" height="29" rx="5" fill="#ffa1bc"/></g>)}
  <ellipse cx="48" cy="56" rx="35" ry="26" fill="#fffafa"/>
  <Eyes y={55}/><Cheeks y={62}/><Smile y={61}/>
  <path d="M61 31C53 13 78 19 70 29C84 20 85 43 70 37C73 49 53 45 60 37C47 39 51 24 61 31" fill="#f369a1"/>
  <circle cx="65" cy="33" r="5" fill="#ffe480"/><Paws/>
 </>
}
function Owl(){
 return <>
  <path fill="#5454ae" d="M14 48Q12 26 10 13Q25 12 32 20Q48 15 64 20Q71 12 86 13L82 48Q89 87 48 87Q7 87 14 48Z"/>
  <ellipse cx="48" cy="68" rx="26" ry="21" fill="#b9bcff"/>
  {[31,65].map(x=><circle key={x} cx={x} cy="46" r="19" fill="#fffaff" stroke="#383672" strokeWidth="3"/>)}
  <Eyes x={17} y={46} r={8}/><Cheeks x={25} y={56}/>
  <path d="M40 58Q48 49 56 58L48 68Z" fill="#ffa739"/>
  <Paws color="#ffbc5f"/>
 </>
}
function Chick(){
 return <>
  <path className="pet-accent" fill="#f59627" d="M42 25C23 6 48 3 47 17C56-2 72 19 50 25"/>
  <ellipse cx="48" cy="51" rx="35" ry="32" fill="#ffce39"/>
  <path d="M24 37q5-8 15-9" stroke="#fff299" strokeWidth="5" fill="none"/>
  <Eyes x={15} y={48}/><Cheeks x={22} y={56}/>
  <ellipse cx="48" cy="55" rx="10" ry="6" fill="#f48323"/>
  <path fill="#fffdf3" d="M10 62l17 10 12-9 13 11 14-10 9 7 11-8Q81 89 48 89Q14 89 10 62"/>
 </>
}
function Frog(){
 return <>
  <path className="pet-accent" fill="#2f9d64" d="M48 35Q21 5 47 14L49 21Q54 3 68 9Q67 22 53 23L51 35"/>
  <ellipse cx="48" cy="57" rx="39" ry="27" fill="#76d483"/>
  {[28,68].map(x=><g key={x}><circle cx={x} cy="41" r="17" fill="#76d483"/><circle cx={x} cy="41" r="12" fill="white"/></g>)}
  <Eyes x={20} y={41} r={6}/><Cheeks x={26} y={58}/>
  <path d="M35 55q13 6 26 0Q48 78 35 55" fill={ink}/><ellipse cx="48" cy="63" rx="6" ry="3" fill="#ff959c"/>
  <Paws color="#b4ef88"/>
 </>
}
export const icons={code:[Cat,tr("代码猫")],orbit:[Whale,tr("探索鲸")],case:[Puppy,tr("办公柯基")],bot:[Robot,tr("助手小布")],pen:[Bunny,tr("写作兔")],chart:[Owl,tr("分析猫头鹰")],star:[Chick,tr("创意小鸡")],leaf:[Frog,tr("自然小蛙")]}
export function Avatar({id}){
 if(id?.startsWith('data:image/png;base64,'))return <span className="avatar"><img src={id} alt={tr("自定义图标")}/></span>
 const key=icons[id]?id:'bot'
 const [Pet,title]=icons[key]
 return <span className={'avatar mascot '+key} title={title}>
  <svg viewBox="0 0 96 96" role="img" aria-label={title} strokeLinecap="round" strokeLinejoin="round">
   <circle cx="48" cy="48" r="48" fill="var(--avatar-bg)"/>
   <g transform="translate(48 50) scale(.88) translate(-48 -48)">
    <ellipse cx="48" cy="84" rx="32" ry="6" fill={ink} opacity=".09"/>
    <g className="pet-body"><Pet/></g>
   </g>
   <path className="pet-glint" fill="white" d="M78 12q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7"/>
  </svg>
 </span>
}
