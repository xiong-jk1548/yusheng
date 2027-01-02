import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {decode} from './audit.mjs'
import {arms} from './agent.mjs'
const root=new URL('../../results/isolate/',import.meta.url)
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length
const mean=rows=>Object.fromEntries(Object.keys(rows[0]).map(k=>[k,avg(rows.map(r=>r[k]))]))
const windows={all:[50,400],early:[50,100],b1:[100,125],e1:[175,200],b2:[200,225],e2:[275,300],b3:[300,325],e3:[375,400]}
const metrics={}
for(const line of readFileSync(new URL('runs.jsonl',root),'utf8').trim().split('\n')) {
  const {seed,k,world,rows,sizes}=JSON.parse(line)
  assert.equal(rows.length,400)
  const cursor={n:0}, seen=rows.map(row=>decode(row,cursor))
  const scores=((metrics[seed]??={})[world]??={})
  assert(!scores[k])
  scores[k]={}
  for(const [key,[from,to]] of Object.entries(windows)){
    const x=mean(seen.slice(from,to))
    scores[k][key]={...x,explore:x.explore/6,old:x.eligible?x.hits/x.eligible:null,
      real:x.safe?x.damage/x.safe:null,finalCells:avg(sizes)}
  }
}
assert.deepEqual(Object.keys(metrics),Array.from({length:16},(_,i)=>String(71001+i)))
function stats(x) {
  const m=avg(x), sorted=x.toSorted((a,b)=>a-b)
  const sd=Math.sqrt(x.reduce((s,y)=>s+(y-m)**2,0)/15)
  const radius=2.131*sd/4
  const wins=x.filter(y=>y>1e-9).length,losses=x.filter(y=>y< -1e-9).length
  return {m,sd,lo:m-radius,hi:m+radius,wins,losses,ties:16-wins-losses,
    median:avg(sorted.slice(7,9)),first:avg(x.slice(0,8)),hold:avg(x.slice(8)),x}
}
const pairs=[...new Set([...arms.slice(1).map(k=>k+'-T'),
  ...'AE-E AE-A X-A Y-A AE-X AE-Y SE-E SE-S SM-S SM-M A-A0 A-Q A-O A-U A-F AE-X-Y+A SE-S-E+T'.split(' ')])]
const summary={}
for(const w of '*NBWD') {
  summary[w]={}
  for(const t of Object.keys(windows)){
    const byArm={},diff={}
    const samples=Object.values(metrics).map(seed=>Object.fromEntries(arms.map(k=>{
      const rows=[...(w==='*'?'NBWD':w)].map(d=>seed[d][k][t])
      const x=mean(rows)
      for(const key of ['real','old']) if(rows.some(r=>r[key]===null)) x[key]=null
      return [k,x]
    })))
    for(const k of arms) {
      const rows=samples.map(s=>s[k])
      const x=byArm[k]=mean(rows)
      for(const key of ['real','old']) if(rows.some(r=>r[key]===null)) x[key]=null
    }
    for(const p of pairs){
      const [k,b,c,d]=p.split(/[-+]/)
      diff[p]=stats(samples.map(s=>s[k].net-s[b].net+(c?s[d].net-s[c].net:0)))
    }
    summary[w][t]={byArm,diff}
  }
}
const gates={}
for(const k of ['E','AE']) {
  const main=summary['*'].all.diff[k+'-T'], simple=summary['*'].all.diff['AE-E']
  const checks={overall:main.m>=.5&&main.lo>0&&main.wins>=12,
    split:main.first>0&&main.hold>0,extra:k==='E'||(simple.m>=.5&&simple.lo>0)}
  for(const w of 'NBWD'){
    const {byArm}=summary[w].all, x=byArm[k],b=byArm.T
    checks[w]={net:x.net>b.net,bloom:x.bloom>=b.bloom-.02,
      real:x.real!=null&&b.real!=null&&x.real<=b.real+.01,
      unrecovered:x.unrecovered<=b.unrecovered+.01,old:x.old!=null&&x.old<=.035}
    if('BD'.includes(w)) for(const t of ['b1','b2','b3']) checks[w][t]=summary[w][t].diff[k+'-T'].m>=-.3
  }
  gates[k]={checks,pass:Object.values(checks).every(v=>typeof v==='boolean'?v:Object.values(v).every(Boolean))}
}
for(const [name,data] of Object.entries({metrics,summary:{summary,gates}})){
  const file=new URL(name+'.json',root), text=JSON.stringify(data)+'\n'
  if(process.argv[2]==='study') writeFileSync(file,text,{flag:'wx'})
  else assert.ok(readFileSync(file,'utf8')===text)
}
console.log(JSON.stringify(gates))
