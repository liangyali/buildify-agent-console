import english from './en.json' with {type:'json'}

export const languages = {'zh-CN':'简体中文', en:'English'}
const catalogs = {en:english}
const preference = 'agent-studio.language'

export function resolveLocale(saved, browserLanguage) {
  if (Object.hasOwn(languages, saved)) return saved
  return /^en(-|$)/i.test(browserLanguage) ? 'en' : 'zh-CN'
}

function readLocale() {
  if (typeof window === 'undefined') return 'zh-CN'
  let saved
  try { saved = localStorage.getItem(preference) } catch {}
  return resolveLocale(saved, globalThis.navigator?.language)
}

export const locale = readLocale()
export function translate(language, text) {
  const catalog = Object.hasOwn(catalogs,language) && catalogs[language]
  if(catalog && Object.hasOwn(catalog,text))return catalog[text]
  const prefix='ACP_MCP_FAILED: '
  if(catalog && typeof text==='string' && text.startsWith(prefix)){
    const [reason,...name]=text.slice(prefix.length).split(' · ')
    if(Object.hasOwn(catalog,reason))return prefix+[catalog[reason],...name].join(' · ')
  }
  return text
}
export function tr(text, params) {
  const pattern = translate(locale, text)
  if (!params || typeof params !== 'object') return pattern
  return pattern.replace(/\{(\w+)\}/g, (token, key) => Object.hasOwn(params, key) ? params[key] : token)
}

export function switchLanguage(next) {
  if (!Object.hasOwn(languages, next) || next === locale) return
  try {
    localStorage.setItem(preference, next)
  } catch {
    window.alert(tr('请允许本站使用本地存储后再切换语言。'))
    return
  }
  // Rebuild module-level navigation and option labels while keeping the hash route.
  location.reload()
}
