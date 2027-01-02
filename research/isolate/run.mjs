import assert from 'node:assert/strict'
import { readFileSync,writeFileSync } from 'node:fs'
import { agent,arms } from './agent.mjs'
import { createAgent } from '../td2/models.mjs'
import { createAgent as legacy } from '../td/models.mjs'
import { ids, createEnv, beginCycle, currentObs, stepDraws, helpBonus, stepEnv } from '../td/env.mjs'

const verify=process.argv[2]==='verify'
assert(verify||process.argv[2]==='study')
const byId=f=>Object.fromEntries(ids.map(id=>[id,f(id)]))
const actions='wait water drain tend ask-water ask-drain ask-tend help decline'.split(' ')
function simulate(seed,world,k) {
  const env=createEnv({seed,weatherShift:'WD'.includes(world),polarityFlip:'BD'.includes(world)})
  const learners=byId(()=>agent(k)), warm=byId(()=>legacy('TO'))
  const ref={T:'TO',A:'Adv_TDL',AE:'Adv_TDL_decay',U:'Adv_TD'}[k]
  const orig=ref&&byId(()=>ref==='Adv_TD'?legacy(ref):createAgent(ref))
  const rows=[]
  for(let i=1;i<=400;i++) {
    beginCycle(env)
    let tape=''
    for(let j=1;j<=6;j++) {
      const o=currentObs(env), a=learners[o.id]
      const [u,p,h]=stepDraws(env,j), bonus=helpBonus(env,o.id,o.offerFrom)
      const explore=u<(i<=50 ? .22:a.eps(o))
      if(orig) {
        const base=orig[o.id]
        assert.equal(a.eps(o),base.eps(o))
        for(const m of o.choices) assert.equal(a.predict(o,m),base.predict(o,m))
        assert.equal(a.choose(o,bonus,p),base.chooseAction(o,bonus,p))
      }
      const m=explore?o.choices[Math.floor(p*o.choices.length)]:
        i<=50?warm[o.id].chooseAction(o,bonus,p):a.choose(o,bonus,p)
      const r=stepEnv(env,m,undefined,explore,h)
      tape+=o.id+actions.indexOf(m)+(r.peer??'-')+Number(explore)
    }
    const {bloom,spent,net}=env.last
    assert.equal(env.steps.reduce((s,r)=>s+r.r_step,0)*16,net)
    for(const id of ids) {
      const mine=env.steps.filter(r=>r.id===id)
      if(i<=50) warm[id].updateCycle(mine,bloom,spent,env.steps)
      learners[id].update(mine,+bloom,env.steps)
      if(orig) orig[id].updateCycle(mine,bloom,spent,env.steps)
    }
    rows.push([env.weather[0],env.initial,env.delta,tape,+bloom,spent,net])
  }
  assert.equal(env.calls,0)
  return {seed,world,k,rows,sizes:ids.map(id=>learners[id].size())}
}
const output=[]
for(let seed=71001;seed<=71016;seed++) {
  const first={}
  for(const w of 'NBWD') {
    let base
    for(const k of arms) {
      const r=simulate(seed,w,k)
      first[k]??=r.rows.slice(0,100)
      base??=r.rows
      assert.deepEqual(r.rows.slice(0,100),first[k])
      assert.deepEqual(r.rows.slice(0,50),base.slice(0,50))
      r.rows.forEach((row,i)=>assert.deepEqual(row.slice(0,3),base[i].slice(0,3)))
      output.push(JSON.stringify(r))
    }
  }
  console.log(seed)
}
const path=new URL('../../results/isolate/runs.jsonl',import.meta.url)
const text=output.join('\n')+'\n'
if(verify) assert.ok(readFileSync(path,'utf8')===text)
else writeFileSync(path,text,{flag:'wx'})
