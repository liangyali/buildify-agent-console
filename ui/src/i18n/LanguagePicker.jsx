import React from 'react'
import {Languages} from 'lucide-react'
import {languages, locale, switchLanguage, tr} from './index.js'
import './language.css'

export function LanguagePicker() {
  return <label className="language-picker" title={tr('切换语言')}>
    <Languages size={16} aria-hidden="true"/>
    <span>{locale === 'en' ? 'EN' : '中文'}</span>
    <select aria-label={tr('切换语言')} value={locale} onChange={event => switchLanguage(event.target.value)}>
      {Object.entries(languages).map(([id,name]) => <option key={id} lang={id} value={id}>{name}</option>)}
    </select>
  </label>
}
