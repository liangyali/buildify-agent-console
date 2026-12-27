import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { agents } from './config.js'
import { bridge } from './server.js'

const cwd = await mkdtemp(join(tmpdir(), 'codex-smoke-'))
const threadId = randomUUID()
const runId = randomUUID()
const token = randomUUID()
const server = bridge({ agents: { codex: { ...agents.codex, cwd } }, token, timeout: 90000 })

async function request(path, method, data) {
  const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(100000)
  })
  if (!response.ok) throw new Error(path + ' HTTP ' + response.status + ' ' + await response.text())
  return response
}

async function testCodex() {
  const base = '/ag-ui/codex'
  const { options } = await (await request(base + '/options', 'POST', { threadId })).json()
  const models = options.find(o => o.id === 'model')
  assert.ok(models, 'Codex 未返回模型列表')
  const model = process.env.CODEX_TEST_MODEL || models.options.find(o => o.value === 'gpt-5.6-luna')?.value || models.currentValue
  console.log('可选模型', models.options.map(o => o.value).join(', '))
  assert.ok(models.options.some(o => o.value === model), '模型不可用 ' + model)
  console.log('测试模型', model)
  const response = await request(base, 'POST', {
    threadId, runId, forwardedProps: { model }, state: {}, context: [], tools: [],
    messages: [{ id: randomUUID(), role: 'user', content: '不要调用工具，只回复 CODEX_OK，不要添加其他内容。' }]
  })
  assert.match(response.headers.get('content-type'), /^text\/event-stream/)
  let text = ''
  let messageId
  let started = false
  let finished = false
  const lines = createInterface({ input: Readable.fromWeb(response.body), crlfDelay: Infinity })
  for await (const line of lines) {
    if (!line.startsWith('data:')) continue
    const event = JSON.parse(line.slice(5))
    assert.ok(!finished)
    if (event.type === 'RUN_ERROR') throw new Error(event.message)
    if (!started) assert.equal(event.type, 'RUN_STARTED')
    switch (event.type) {
      case 'RUN_STARTED':
        assert.ok(!started)
        assert.equal(event.threadId, threadId)
        assert.equal(event.runId, runId)
        started = true
        break
      case 'TEXT_MESSAGE_START':
        assert.ok(!messageId && event.messageId)
        messageId = event.messageId
        break
      case 'TEXT_MESSAGE_CONTENT':
        assert.ok(messageId && event.messageId === messageId)
        text += event.delta
        process.stdout.write(event.delta)
        break
      case 'TEXT_MESSAGE_END':
        assert.ok(messageId && event.messageId === messageId)
        messageId = undefined
        break
      case 'RUN_FINISHED':
        assert.equal(event.runId, runId)
        assert.equal(event.threadId, threadId)
        assert.equal(event.result.stopReason, 'end_turn')
        assert.ok(!messageId)
        finished = true
    }
  }
  console.log()
  assert.ok(finished, 'SSE 流提前结束')
  assert.equal(text.trim(), 'CODEX_OK')
  await request(base + '/threads/' + threadId, 'DELETE')
  assert.equal((await (await request('/health', 'GET')).json()).sessions, 0)
  console.log('Codex 端到端测试通过，会话已释放')
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  await testCodex()
} catch (error) {
  console.error('Codex 测试失败', error.message)
  process.exitCode = 1
} finally {
  server.shutdown()
  await rmdir(cwd).catch(() => console.warn('保留临时目录', cwd))
}
