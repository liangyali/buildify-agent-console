import test from 'node:test'
import assert from 'node:assert/strict'
import install,{capOutput} from '../adapters/pi/limit.js'
import {failure} from '../src/bridge/diagnostics.js'

test('Pi caps OpenRouter output without altering other providers or smaller limits',()=>{
 let handler
 install({on(name,fn){if(name==='before_provider_request')handler=fn}})
 const payload={max_completion_tokens:393216,messages:[]}
 const ctx={model:{provider:'openrouter'}}
 const previous=process.env.PI_OPENROUTER_MAX_TOKENS
 try {
  delete process.env.PI_OPENROUTER_MAX_TOKENS
  install({on(name,fn){handler=fn}})
  assert.equal(handler({payload},ctx).max_completion_tokens,4096)
  assert.equal(payload.max_completion_tokens,393216)
  process.env.PI_OPENROUTER_MAX_TOKENS='2048'
  install({on(name,fn){handler=fn}})
  assert.equal(handler({payload},ctx).max_completion_tokens,2048)
 }finally{
  if(previous===undefined)delete process.env.PI_OPENROUTER_MAX_TOKENS
  else process.env.PI_OPENROUTER_MAX_TOKENS=previous
 }
 assert.equal(capOutput(payload,'openai',4096),undefined)
 assert.deepEqual(capOutput({max_tokens:512},'openrouter',4096),{max_tokens:512})
 assert.deepEqual(capOutput({},'openrouter',4096),{max_tokens:4096})
})

test('Pi provider error exposes only token counts and actionable advice',()=>{
 const result=failure('session/prompt',{code:-32603,message:'Internal error: 402: This request requires more credits, or fewer max_tokens. You requested up to 393216 tokens, but can only afford 10093. private'},{isPi:true})
 assert.match(result,/ACP_BALANCE_REQUIRED.*393216.*10093.*PI_OPENROUTER_MAX_TOKENS/)
 assert.doesNotMatch(result,/private/)
 assert.match(failure('session/prompt',{code:-32603,message:'Connection error.: other side closed (UND_ERR_SOCKET)'},{isPi:true}),/ACP_NETWORK_ERROR/)
})
