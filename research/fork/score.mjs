import records from '../../results/fork/runs.json' with { type: 'json' }
import truth from '../../results/spill/one.json' with { type: 'json' }
import { contexts } from '../spill/world.mjs'
import { seal } from './common.mjs'
import assert from 'node:assert/strict'
const ids = [...'abcd']
const byId = f => Object.fromEntries(ids.map(id => [id,f(id)]))
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length
function stats(rows) {
  const hist = byId(() => ({})),
    pay = byId(() => 0),
    op = byId(() => 0)
  let wait = 0
  for (const [, , , y, g, steps] of rows) {
    for (const id of ids) {
      pay[id] += 4 * y
      op[id] += +steps.some((s) => s[0] === id)
    }
    for (const [id, m, c] of steps) {
      hist[id][m] = (hist[id][m] ?? 0) + 1
      pay[id] -= c
      wait += +(m === 'wait')
    }
  }
  const tv = []
  for (const [i, a] of ids.entries())
    for (const b of ids.slice(i + 1)) {
      const freq = (id, m) => (hist[id][m] ?? 0) / Object.values(hist[id]).reduce((x, y) => x + y, 0)
      const acts = new Set([...Object.keys(hist[a]), ...Object.keys(hist[b])])
      tv.push([...acts].reduce((s, m) => s + Math.abs(freq(a, m) - freq(b, m)), 0) / 2)
    }
  return {
    net: avg(rows.map((r) => r[4])),
    bloom: avg(rows.map((r) => r[3])),
    spent: avg(rows.map((r) => 16 * r[3] - r[4])),
    wait: wait / rows.length,
    tv: avg(tv),
    opp: avg(Object.values(op)) / rows.length,
    min: Math.min(...Object.values(pay)) / rows.length,
  }
}
const mean = rows => Object.fromEntries(Object.keys(rows[0]).map(k => [k,avg(rows.map(r => r[k]))]))
function paired(xs) {
  const delta = avg(xs), sd = Math.sqrt(xs.reduce((s,v)=>s+(v-delta)**2,0)/19)
  const d = 2.093*sd/Math.sqrt(20)
  assert.equal(xs.length,20)
  const sorted = xs.toSorted((a,b)=>a-b)
  return {delta,sd,lo:delta-d,hi:delta+d,median:avg(sorted.slice(9,11)),
    wins:xs.filter(x=>x>1e-9).length,ties:xs.filter(x=>Math.abs(x)<=1e-9).length,
    losses:xs.filter(x=>x< -1e-9).length,xs}
}
function probe(r,i,k) {
  const flip = i>=2 && 'BD'.includes(r.drift)
  const values = contexts.map(c => Object.values(truth.find(x=>x.c===c && x.flip===flip).q))
  return {net:avg(ids.map(id=>avg(r.probes[i][id][k].map((scores,j)=>{
    assert.equal(scores.length,values[j].length)
    return avg(values[j].filter((_,a)=>scores[a]===Math.max(...scores)))
  }))))}
}
function report(modes,fn) {
  const out = {}
  for (const drift of '*NBWD') {
    const a = out[drift] = {}
    const groups = Object.values(Object.groupBy(records.filter(r=>drift==='*'||drift===r.drift),r=>r.seed))
    const raw = {}
    for (const k of modes) {
      raw[k] = groups.map(rows=>mean(fn(rows,k)))
      a[k] = mean(raw[k])
    }
    for (const k of modes) if (k!=='R')
      a['vs'+k] = paired(raw.R.map((r,i)=>r.net-raw[k][i].net))
  }
  return out
}
const fixed = [0,1,2,3].map(i=>report('FGRP',(rows,k)=>rows.filter(r=>r.mode==='T').map(r=>probe(r,i,k))))
const home = [[50,200],[50,100],[100,150],[150,200]].map(([a,b])=>
  report('TGRP',(rows,k)=>rows.filter(r=>r.mode===k).map(r=>stats(r.rows.slice(a,b)))))
const passes = (r,x) => r.delta>=x && r.wins>=14 && r.lo>0
const f=fixed[3]['*'], h=home[0]['*']
const diagnostic = passes(f.vsG,.1)&&passes(f.vsP,.1)&&f.vsF.delta>0
const adopt = diagnostic && passes(h.vsT,.5)&&passes(h.vsG,.5)&&home.slice(1).every(w=>
  [...'NBWD'].every(k=>w[k].R.net>=w[k].T.net && w[k].R.bloom>=w[k].T.bloom-.02))
seal('score',[{fixed,home,diagnostic,adopt}])
console.log({diagnostic,adopt})
