import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'

const root=resolve(import.meta.dirname,'..')
const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'))
const dest=join(root,'dist')
const stage=mkdtempSync(join(tmpdir(),'agent-studio-pack-'))
const npm=(...args)=>execFileSync(process.execPath,[process.env.npm_execpath,...args],{cwd:stage,encoding:'utf8',maxBuffer:8*1024*1024})
try{
 mkdirSync(dest,{recursive:true})
 // Use a clean staging area. Never package the user's registry, credentials or locally installed CLIs.
 for(const file of ['package.json','package-lock.json','README.md','LICENSE',...manifest.files]){
  const target=join(stage,file)
  mkdirSync(dirname(target),{recursive:true})
  cpSync(join(root,file),target,{recursive:true})
 }
 npm('ci','--ignore-scripts','--no-fund','--no-audit')
 const [result]=JSON.parse(npm('pack','--json','--ignore-scripts','--pack-destination',dest))
 for(const dependency of manifest.bundleDependencies){
  if(!result.files.some(f=>f.path==='node_modules/'+dependency+'/package.json'))throw Error('Missing bundled dependency: '+dependency)
 }
 const allowed=new Set(['README.md','LICENSE','package.json',...manifest.files])
 for(const {path} of result.files){
  if(!path.startsWith('node_modules/')&&!allowed.has(path))throw Error('Unexpected published file: '+path)
 }
 for(const path of allowed){
  if(!result.files.some(file=>file.path===path))throw Error('Missing published file: '+path)
 }
 const archive=join(dest,result.filename)
 console.log(archive)
 console.log('SHA256',createHash('sha256').update(readFileSync(archive)).digest('hex'))
}finally{rmSync(stage,{recursive:true,force:true})}
