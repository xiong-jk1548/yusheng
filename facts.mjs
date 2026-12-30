import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { paper } from './src/fact-packets.mjs'
import { parse, score } from './src/fact-score.mjs'
import { hash } from './src/review-study.mjs'

const [cmd,dir='.lab/facts',flag='ok']=process.argv.slice(2)
const packets=Array.from({length:6},(_,s)=>paper(s).prompts)
const json = x=>JSON.stringify(x,null,2)+'\n'
if(cmd==='inputs'){
  process.stdout.write(json(packets))
  process.exit(0)
}
if(!['next','record','replay'].includes(cmd)) throw Error('inputs | next DIR | record DIR [ok|refusal|missing|leak|tool|intervention] < raw | replay DIR')
if(cmd==='next') mkdirSync(dir,{recursive:true})
const path=i=>join(dir,String(i+1).padStart(2,'0')+'.json')
let previous=hash(packets)
const answers=[]
const prompt=i=>packets[Math.floor(i/2)][i%2]
const n=readdirSync(dir).filter(x=>/^\d+\.json$/.test(x)).length
if(n>12) throw Error('overflow')
for(let i=0;i<n;i++){
  const {digest,...row}=JSON.parse(readFileSync(path(i),'utf8'))
  if(row.index!==i+1||row.previous!==previous||row.input!==prompt(i)||hash(row)!==digest) throw Error('broken chain')
  if(row.status!=='ok'||!parse(row.raw)) throw Error('stopped at '+(i+1)+' '+row.status)
  previous=digest
  if(i%2===0) answers.push([])
  answers.at(-1).push(row.raw)
}
if(cmd==='replay'){
  process.stdout.write(json({digest:previous,...score(answers)}))
}else if(n===12){
  if(cmd==='record') throw Error('closed')
  console.log('closed')
}else if(cmd==='next'){
  process.stdout.write(prompt(n))
}else{
  if(!['ok','refusal','missing','leak','tool','intervention'].includes(flag)) throw Error('flag')
  const raw=readFileSync(0,'utf8')
  const status=flag==='ok'&&!parse(raw)?'format':flag
  const row={index:n+1,previous,input:prompt(n),raw,status,bytes:[Buffer.byteLength(prompt(n)),Buffer.byteLength(raw)]}
  writeFileSync(path(n),json({...row,digest:hash(row)}),{flag:'wx',mode:0o600})
  console.log(n+1,status)
  if(status!=='ok') process.exitCode=1
}
