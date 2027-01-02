import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from '../research/fork/common.mjs'
import { world, cycle } from '../research/credit/common.mjs'
import records from '../results/fork/runs.json' with { type: 'json' }
import scores from '../results/fork/score.json' with { type: 'json' }

test('one receipt changes the same direct prediction but propagation differs', () => {
  const c = 'pot-2-0-heat-free', other = 'pot-2-0-rain-free'
  for (const k of 'FGRP') {
    const m = fork(k,[[c,'water',.4,1]])
    const before = m.predict(c,'water'), priorOther = m.predict(other,'water')
    m.update(c,'water',-.6,1)
    assert.equal(m.predict(c,'water'),k==='F'?before:fork('G',[[c,'water',.4,1],[c,'water',-.6,1]]).predict(c,'water'))
    assert.equal(m.predict(other,'water')<priorOther,'RG'.includes(k))
  }
})
test('matched shocks and skies, D reproduces untouched household', () => {
  assert.equal(records.length,320)
  for (const [seed, rs] of Object.entries(Object.groupBy(records,r=>r.seed))) {
    const w = world(+seed,'table')
    const {N,B,W,D} = Object.fromEntries(rs.filter(r=>r.mode==='T').map(r=>[r.drift,r.rows]))
    for (let i=0;i<200;i++) {
      const [sky,soil,delta,y,g,steps] = D[i]
      assert.deepEqual(cycle(w),[sky,soil,delta,steps.map(a=>a[0]+':'+a[1]),16*y-g,y,g])
      for(const [x,z] of [[N,B],[W,D]]) {
        assert.equal(x[i][0],z[i][0])
        assert.equal(x[i][1],soil)
        assert.equal(z[i][1],soil)
        assert.equal(x[i][2]+(i<100?-1:1)*z[i][2],0)
      }
    }
  }
})
test('fixed readers agree before split and frozen scores stay unchanged',()=>{
  for (const {probes} of records.filter(r=>r.mode==='T'))
    for (const id of 'abcd') {
      for (const mode of 'GRP') assert.deepEqual(probes[0][id].F,probes[0][id][mode])
      for (const next of probes.slice(1)) assert.deepEqual(probes[0][id].F,next[id].F)
    }
  assert.equal(scores[0].diagnostic,false)
  assert.equal(scores[0].adopt,false)
})
