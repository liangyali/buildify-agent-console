// Verify the exact archive that will be sent to npm. Keep the installation,
// service data, and network listener separate from the developer's instance.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'

const root=resolve(import.meta.dirname,'..')
const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'))
const {name,version,publishConfig}=manifest
const archive=join(root,'dist',name.replace(/^@/,'').replace('/','-')+'-'+version+'.tgz')
const npm=(...args)=>execFileSync(process.execPath,[process.env.npm_execpath,...args],{cwd:root,stdio:'inherit'})
const scratch=mkdtempSync(join(tmpdir(),'studio-release-'))
try{
 npm('install','--global','--prefix',scratch,'--offline','--cache',join(scratch,'cache'),
     '--no-audit','--no-fund','--ignore-scripts',archive)
 const installed=join(scratch,process.platform==='win32'?'':'lib','node_modules',name)
 assert.equal(name,'buildify-agent-console')
 const cli=join(installed,manifest.bin[name])
 if(process.platform!=='win32'){
  const command=join(scratch,'bin',name)
  assert.equal(execFileSync(command,['--version'],{encoding:'utf8'}).trim(),version)
 }
 const result=execFileSync(process.execPath,[cli,'--version'],{encoding:'utf8'}).trim()
 assert.equal(result,version)
 execFileSync(process.execPath,['tools/cli-smoke.js',cli],{cwd:root,stdio:'inherit'})
}finally{
 rmSync(scratch,{recursive:true,force:true,maxRetries:5})
}
const args=['publish',archive,'--registry',publishConfig.registry,'--access','public','--ignore-scripts']
npm(...args,'--dry-run','--loglevel=error')
if(process.argv.includes('--publish')){
 npm(...args)
}else{
 console.log('发布预检通过，未上传到 npm。安装包：'+archive)
}
