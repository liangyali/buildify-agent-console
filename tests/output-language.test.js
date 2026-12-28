import test from 'node:test'
import assert from 'node:assert/strict'
import {detectCodeLanguage,detectOutputLanguage,prepareReply,resolveCodeLanguage} from '../ui/src/shared/output-language.js'

const sample=`{
  "items": [
    {
      "id": "item-1",
      "status": "ready"
    }
  ]
}`

const script=`def add(a, b):
    return a + b

print(add(1, 2))
`

const javascript=`function add(a, b) {
  return a + b
}
console.log(add(1, 2))
`

test('whole JSON replies are detected and fenced for highlighting',()=>{
 assert.equal(detectOutputLanguage(sample,{complete:true}),'json')
 assert.equal(detectOutputLanguage('{"summary":"ok","points":["a"]}',{complete:true}),'json')
 assert.match(prepareReply(sample,{complete:true}),/^```json\n/)
})

test('streaming JSON is highlighted before the object is complete',()=>{
 assert.equal(detectOutputLanguage('{\n  "items": [\n    {'),'json')
 assert.equal(detectOutputLanguage('{'),'')
})

test('plain text and markdown stay unhighlighted',()=>{
 assert.equal(detectOutputLanguage('我是编码代理，可以帮你写代码。',{complete:true}),'')
 assert.equal(detectOutputLanguage('当前工作目录里已有 `app.py`。',{complete:true}),'')
 assert.equal(detectOutputLanguage('[查看详情](https://example.com)',{complete:true}),'')
 assert.equal(prepareReply('普通说明文字',{complete:true}),'普通说明文字')
})

test('whole Python scripts are detected without treating prose as code',()=>{
 assert.equal(detectOutputLanguage(script,{complete:true}),'python')
 assert.equal(detectOutputLanguage('请用 Python 写一个 add 函数。',{complete:true}),'')
 assert.equal(resolveCodeLanguage('py',script),'python')
 assert.equal(resolveCodeLanguage('',script),'python')
})

test('code fences keep explicit languages and detect unlabeled code',()=>{
 assert.equal(resolveCodeLanguage('json',sample),'json')
 assert.equal(resolveCodeLanguage('js',javascript),'javascript')
 assert.equal(resolveCodeLanguage('text','hello'),'plaintext')
 assert.equal(resolveCodeLanguage('',sample),'json')
 assert.equal(resolveCodeLanguage('',javascript),'javascript')
 assert.equal(resolveCodeLanguage('','just a note'),'plaintext')
 assert.equal(resolveCodeLanguage('javascript','const a=1'),'javascript')
})

test('whole JavaScript replies and unlabeled fences are highlighted as code',()=>{
 assert.equal(detectCodeLanguage(javascript,{complete:true}),'javascript')
 assert.match(prepareReply(javascript,{complete:true}),/^```javascript\n/)
 assert.equal(detectCodeLanguage('示例：\n\n```js\nconsole.log(1)\n```',{complete:true}),'')
})
