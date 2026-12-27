import React from 'react'
import {Search} from 'lucide-react'
import './session-search.css'

export function SessionSearch({value,placeholder,onChange}){
 return <label className="search session-search">
  <Search size={16} aria-hidden="true"/>
  <input type="search" maxLength={128} value={value} aria-label={placeholder}
   placeholder={placeholder} onChange={event=>onChange(event.target.value)}/>
 </label>
}
