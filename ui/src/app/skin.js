import {tr} from '../i18n/index.js'

export const themes = {light:'浅色', dark:'深色', system:'跟随系统'}
export const themePreferenceKey = 'agent-studio.theme'

export function resolveTheme(saved, prefersDark) {
  if (saved === 'light' || saved === 'dark') return saved
  return prefersDark ? 'dark' : 'light'
}

export function readThemePreference() {
  if (typeof window === 'undefined') return 'system'
  try {
    const saved = localStorage.getItem(themePreferenceKey)
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(preference = readThemePreference()) {
  if (typeof document === 'undefined') return resolveTheme(preference, false)
  const prefersDark = !!globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches
  const theme = resolveTheme(preference, prefersDark)
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  return theme
}

export function switchTheme(next) {
  if (!Object.hasOwn(themes, next)) return applyTheme()
  try {
    localStorage.setItem(themePreferenceKey, next)
  } catch {
    window.alert(tr('请允许本站使用本地存储后再切换主题。'))
    return applyTheme()
  }
  return applyTheme(next)
}

export function watchSystemTheme(onChange) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const sync = () => {
    if (readThemePreference() === 'system') onChange(applyTheme('system'))
  }
  media.addEventListener('change', sync)
  return () => media.removeEventListener('change', sync)
}
