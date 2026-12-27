import React, {useEffect, useState} from 'react'
import {Monitor, Moon, Sun} from 'lucide-react'
import {tr} from '../i18n/index.js'
import {applyTheme, readThemePreference, switchTheme, themes, watchSystemTheme} from './skin.js'
import './theme-picker.css'

const icons = {light: Sun, dark: Moon, system: Monitor}

export function ThemePicker() {
  const [preference, setPreference] = useState(readThemePreference)
  const [theme, setTheme] = useState(() => applyTheme(preference))
  useEffect(() => watchSystemTheme(setTheme), [])
  const Icon = icons[preference] || icons.system
  return <label className="theme-picker" title={tr('切换主题')}>
    <Icon size={16} aria-hidden="true"/>
    <span>{tr(themes[preference] || themes.system)}</span>
    <select aria-label={tr('切换主题')} value={preference} onChange={event => {
      const next = event.target.value
      setPreference(next)
      setTheme(switchTheme(next))
    }}>
      {Object.entries(themes).map(([id, name]) => <option key={id} value={id}>{tr(name)}</option>)}
    </select>
  </label>
}
