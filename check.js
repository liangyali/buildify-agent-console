import {choices,configure} from './src/bridge/options.js'
import { Session } from './src/bridge/acp.js'
import { agents } from './config.js'
import {canonicalEngine,inspectEngine} from './src/runtime/engines.js'
const target=canonicalEngine(process.env.CHECK_AGENT)
if(target&&!Object.hasOwn(agents,target))throw Error('Unknown engine '+target)
for (const [name,config] of Object.entries(agents)) {
  if (target && name !== target) continue
  const info=inspectEngine(name,config)
  if(info && info.state!=='installed'){
    console.warn(name,'unavailable:',info.install)
    if(target)process.exitCode=1
    continue
  }
  const session = new Session(config,()=>{})
  const timer = setTimeout(()=>session.close('TIMEOUT'),30000)
  try {
    await session.initialize()
    console.log(name,'ACP session ready')
    const options = choices(session)
    console.log(options.map(o=>[o.id,o.currentValue,o.options.map(x=>x.value)]))
    if (process.argv.includes('--switch')) {
      const model = options.find(o=>o.id==='model')
      const next = model?.options.find(x=>x.value!==model.currentValue)
      if (next) {
        await configure(session,{model:next.value})
        const available = choices(session).find(o=>o.id==='model').options
        console.log('Confirmed',next.value)
        if (available.some(o=>o.value===model.currentValue))
          await configure(session,{model:model.currentValue})
        else console.log('Original model unavailable in this session')
      }
    }
  } catch (e) {
    console.error(name,e.message)
    process.exitCode = 1
  } finally {
    clearTimeout(timer)
    session.close()
  }
}
