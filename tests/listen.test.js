import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable,Writable} from 'node:stream'
import {once} from 'node:events'
import {bridge} from '../server.js'
import {normalizeListenHost,requestHostAllowed,studioUrl} from '../src/runtime/listen.js'

test('listen address defaults to loopback and accepts an explicit external bind',()=>{
  assert.equal(normalizeListenHost(),'127.0.0.1')
  assert.equal(normalizeListenHost(' localhost '),'127.0.0.1')
  assert.equal(normalizeListenHost('0.0.0.0'),'0.0.0.0')
  assert.equal(normalizeListenHost('192.168.1.8'),'192.168.1.8')
  assert.throws(()=>normalizeListenHost('example.com'),/监听地址无效/)
  assert.equal(studioUrl(8787,'0.0.0.0'),'http://127.0.0.1:8787/')
  assert.equal(studioUrl(8787,'192.168.1.8'),'http://192.168.1.8:8787/')
  assert.equal(requestHostAllowed('localhost', '127.0.0.1'),true)
  assert.equal(requestHostAllowed('192.168.1.8:8787','127.0.0.1'),false)
  assert.equal(requestHostAllowed('192.168.1.8:8787','0.0.0.0'),true)
  assert.equal(requestHostAllowed('studio.example.com','0.0.0.0'),true)
  assert.equal(requestHostAllowed('bad host','0.0.0.0'),false)
})

test('external bind accepts a LAN host while the default still rejects it',async t=>{
  const agent={command:process.execPath,args:['fixtures/agent.js'],cwd:process.cwd()}
  async function health(listenHost,host){
    const server=bridge({agents:{test:agent},token:'key',listenHost})
    t.after(server.shutdown)
    const req=Readable.from([])
    req.url='/health'
    req.method='GET'
    req.headers={host,authorization:'Bearer key'}
    let status
    const res=new Writable({write(chunk,enc,done){done()}})
    res.writeHead=code=>{status=code}
    const finished=once(res,'finish')
    server.emit('request',req,res)
    await finished
    return status
  }
  assert.equal(await health('127.0.0.1','192.168.1.8:8787'),403)
  assert.equal(await health('0.0.0.0','192.168.1.8:8787'),200)
  assert.equal(await health('0.0.0.0','localhost'),200)
})
