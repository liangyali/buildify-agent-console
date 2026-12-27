import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {resolveLocale,translate,tr} from '../ui/src/i18n/index.js'
import en from '../ui/src/i18n/en.json' with {type:'json'}

test('explicit language wins, browser English is recognized and other languages fall back to Chinese',()=>{
  assert.equal(resolveLocale('zh-CN','en-US'),'zh-CN')
  assert.equal(resolveLocale('en','zh-Hans'),'en')
  assert.equal(resolveLocale(null,'en-GB'),'en')
  assert.equal(resolveLocale('invalid','fr-FR'),'zh-CN')
  assert.equal(translate('en','登录'),'Sign in')
  assert.equal(translate('zh-CN','登录'),'登录')
  assert.equal(translate('en','toString'),'toString')
  assert.equal(translate('en','Unknown upstream error'),'Unknown upstream error')
  assert.ok(tr('和 {name} 对话',{name:'$& {name} 登录'}).includes('$& {name} 登录'))
})

test('dashboard translations cover literal keys and preserve interpolation fields',()=>{
  const dir=join(import.meta.dirname,'../ui/src')
  const fields=s=>s.match(/\{\w+\}/g)?.sort()??[]
  for(const file of readdirSync(dir,{recursive:true}).filter(f=>/\.jsx?$/.test(f))){
    const source=readFileSync(join(dir,file),'utf8')
    for(const [,literal] of source.matchAll(/\btr\(("(?:[^"\\]|\\.)*"|'[^']*')/g)){
      const key=literal.startsWith('"')?JSON.parse(literal):literal.slice(1,-1)
      assert.ok(en[key]?.trim(),file+' '+key)
      assert.deepEqual(fields(key),fields(en[key]),key)
    }
  }
})

test('CLI language flag overrides environment without changing JSON output',()=>{
  const run=(env,...args)=>execFileSync(process.execPath,['cli.js',...args],{
    cwd:join(import.meta.dirname,'..'),encoding:'utf8',env
  })
  const english={...process.env,AGENT_STUDIO_LANG:'en'}
  const unset={...process.env}
  delete unset.AGENT_STUDIO_LANG
  assert.match(run(unset,'--help'),/Quick start/)
  assert.match(run(english,'--help'),/Quick start/)
  assert.match(run(english,'--help','--lang','zh-CN'),/快速开始/)
  const colored={...unset,FORCE_COLOR:'1'}
  delete colored.NO_COLOR
  assert.match(run(colored,'--help'),/\u001b\[36m/)
  assert.doesNotMatch(run({...colored,NO_COLOR:'1'},'--help'),/\u001b\[/)
  const status=['status','--json','--data-dir','fixtures']
  assert.deepEqual(JSON.parse(run(english,...status)),JSON.parse(run(english,...status,'--lang','zh-CN')))
})
