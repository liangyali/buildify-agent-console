import test from 'node:test'
import assert from 'node:assert/strict'
import {endpoint,listModels} from '../src/bridge/model-catalog.js'

test('compatible model API accepts full routes and rejects unsafe endpoint formats',()=>{
  assert.equal(endpoint('https://example.com/v1/chat/completions/'),'https://example.com/v1')
  assert.equal(endpoint('http://localhost:11434/v1/'),'http://localhost:11434/v1')
  for(const url of ['http://example.org','https://user@example.com','https://example.com/?token=x','file:///tmp']){
    assert.throws(()=>endpoint(url))
  }
})

test('billing failures distinguish the official DeepSeek origin and never echo provider details',async t=>{
  let count=0
  t.mock.method(globalThis,'fetch',async()=>{
    count++
    return new Response('private error details',{status:402})
  })
  const discover=baseUrl=>listModels(baseUrl,"dummy","chat")
  await assert.rejects(discover('https://api.deepseek.com/v1'),{message:'DeepSeek HTTP 402 · 该密钥所属 API 账户余额不足，请检查余额或更换密钥'})
  await assert.rejects(discover('https://api.deepseek.com.example.org/v1'),{message:'模型服务 HTTP 402 · 请检查服务商账户余额、用量上限和模型订阅'})
  assert.equal(count,2)
})
