import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {agent,arms} from '../research/isolate/agent.mjs'
import {decode} from '../research/isolate/audit.mjs'
import result from '../results/isolate/summary.json' with {type:'json'}

test('execution and backup schedules can change independently',()=>{
  const o={context:'pot-2-1-late-free',step:5,moisture:2,tended:true,phase:'late',offerJob:'free',choices:['wait','water']}
  const xs=['A','AE','X','Y'].map(k=>agent(k))
  const r={obs:o,action:'wait',cost:0,step:5,r_step:.5,nextObs:o}
  for (const a of xs) a.update([r],1,[r])
  const [a,ae,x,y]=xs
  assert.equal(x.eps(o),ae.eps(o))
  assert.equal(y.eps(o),a.eps(o))
  assert.ok(x.eps(o)<a.eps(o))
  for(const m of xs) m.update([r],1,[r])
  const scores=xs.map(m=>m.predict(o,'wait'))
  assert.equal(scores[0],scores[2])
  assert.equal(scores[1],scores[3])
  assert.notEqual(scores[0],scores[1])
})
test('safe request, execution, rescue, and unrecovered loss are distinct',()=>{
  const read=(last,y,c)=>decode(['m',3,0,'a3-0b0-0c0-0d4a0'+last,y,c,16*y-c],{n:0})
  const refuse=read('a8d0a0-0',1,3)
  assert.equal(refuse.harmAsk,1)
  assert.equal(refuse.damage,0)
  const repair=read('a7d1a2-0',1,6)
  assert.equal(repair.damage,1)
  assert.equal(repair.randomDamage,1)
  assert.equal(repair.helpDamage,1)
  assert.equal(repair.unrecovered,0)
  assert.equal(read('a7d0a0-0',0,4).unrecovered,1)
  assert.throws(()=>read('a7d0a0-0',1,4))
})
test('matched climate arms, identical warm start and independent seed accounting',()=>{
  const all=readFileSync(new URL('../results/isolate/runs.jsonl',import.meta.url),'utf8').trim().split('\n').map(x=>JSON.parse(x))
  assert.equal(all.length,16*4*arms.length)
  for(const rows of Object.values(Object.groupBy(all,x=>x.seed))) {
    const ref=rows[0].rows.slice(0,50)
    for(const r of rows) assert.deepEqual(r.rows.slice(0,50),ref)
    for(const group of Object.values(Object.groupBy(rows,x=>x.k))) {
      const [n,b,w,d]=group.map(r=>r.rows)
      for(let i=0;i<400;i++){
        for(const [left,right] of [[n,b],[w,d]]) {
          assert.equal(left[i][0],right[i][0])
          assert.ok(right[i][2]===left[i][2]*(Math.floor(i/100)%2?-1:1))
          assert.equal(left[i][1],n[i][1])
          assert.equal(right[i][1],n[i][1])
        }
      }
    }
  }
  for(const k of ['T','E','AE']){
    const x=result.summary['*'].all.byArm[k]
    assert.ok(Math.abs(16*x.bloom-x.cost-x.net)<1e-9)
  }
  assert.equal(result.gates.E.pass,true)
  assert.equal(result.gates.AE.pass,false)
})
