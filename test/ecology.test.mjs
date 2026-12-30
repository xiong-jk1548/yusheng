import test from 'node:test'
import assert from 'node:assert/strict'
import {newWorld,pulse,projection} from '../src/shared-home.mjs'
import {createGarden} from '../src/garden.mjs'
import {createEco,person,perform} from '../src/ecology.mjs'
const layout={initial:ids=>Object.fromEntries(ids.map(id=>[id,{room:'lounge',x:0,y:0}])),plan:()=>null}
test('workshop bounded over multiple seasons, serialized replay and no private context',()=>{
 const w=newWorld(['a','b','c'],layout,0)
 w.garden=createGarden()
 w.garden.eco=createEco()
 const run=v=>{for(let i=0;i<1200;i++)pulse(v,v.next,layout)}
 run(w)
 const copy=JSON.parse(JSON.stringify(w))
 run(w)
 run(copy)
 assert.deepEqual(JSON.parse(JSON.stringify(w)),JSON.parse(JSON.stringify(copy)))
 const e=w.garden.eco,t=e.totals
 assert.equal(e.turns,600)
 assert.equal(e.water,6+t.filled-t.used)
 assert.equal(e.tool,6+t.repaired-t.worn)
 assert.equal(e.ripe,t.grown-t.picked)
 assert.equal(t.picked-t.eaten,Object.values(e.people).reduce((n,p)=>n+p.berries,0))
 assert.doesNotMatch(JSON.stringify(projection(w)),/root|reward|cells|seed|versionId/)
 assert(t.clear>0&&t.picked>0&&t.matched+t.disputed>0)
})
test('reject unavailable actions before spending',()=>{
 const e=createEco()
 const a=person(e,'a')
 a.energy=0
 for(const action of ['scan','eat','share','verify','collect','repair']){
  assert.throws(()=>perform(e,'a',action,'a','rain',[0,0],1))
 }
 assert.equal(e.turns,0)
})
