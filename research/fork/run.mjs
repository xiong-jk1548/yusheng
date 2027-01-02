import assert from 'node:assert/strict'
import { seal, fork } from './common.mjs'
import { contexts } from '../spill/world.mjs'
import { options } from '../spill/model.mjs'
import { world } from '../credit/common.mjs'
import { takeGardenTurn as take } from '../credit/fixture.mjs'
import { householdEvents } from '../../src/nursery.mjs'
import { target, pick } from '../factor/model.mjs'
import { make } from '../spill/model.mjs'
const modes = ['T', 'G', 'R', 'P']
const ids = ['a', 'b', 'c', 'd']
const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
function preview(w) {
  // Only copy fields mutable before the decision event. Stop before committing any action.
  const s = w.brain
  const agents = byId((id) => {
    const a = s.agents[id]
    assert.equal(a.versions.length, 0)
    return { ...a, events: [], messages: a.messages.slice(), relations: structuredClone(a.relations) }
  })
  const p = { ...w, garden: { ...w.garden }, brain: { ...s, agents, mail: s.mail.slice() } }
  const done = Symbol()
  let obs
  try {
    take(
      p,
      p.brain.time,
      {
        ...householdEvents,
        event: (s, id, kind, text, row) => {
          assert.equal(kind, 'decision')
          obs = { id, context: row.context, choices: row.choices, explore: row.explore }
          throw done
        },
      },
      () => {},
    )
  } catch (e) {
    if (e !== done) throw e
  }
  assert(obs)
  return obs
}
function draw(g, stream) {
  let x = g.seed ^ Math.imul(g.cycle, 0x9e3779b9) ^ Math.imul(stream, 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
function setClimate(g, i, drift) {
  if (i <= 100) return
  assert.equal(g.steps.length, 6)
  g.cycle = i
  const wet = 'WD'.includes(drift), sky = draw(g,1)
  g.weather = sky < (wet ? .2 : .55) ? 'heat' : sky >= (wet ? .45 : .8) ? 'rain' : 'mild'
  g.delta = g.weather === 'mild' || draw(g,3) < .08 ? 0 :
    ('BD'.includes(drift) ? -1 : 1) * (g.weather === 'heat' ? -1 : 1)
  g.moisture = g.initial = Math.floor(draw(g,2)*5)
  g.tended = false
  g.steps = []
  g.request = null
}
function checkCopies(models) {
  for (const c of contexts.slice(0,10))
    for (const phase of ['heat','rain','mild','late'])
      for (const job of ['free','water','drain','tend']) {
        const x = c.replace('heat-free',phase+'-'+job)
        const acts = job === 'free' ? [...options(x), ...options(x).slice(1).map(m=>'ask-'+m)] : ['wait','help','decline']
        for (const m of acts) {
          const v = models.G.predict(x,m)
          for (const k of ['F','P','R']) assert.equal(models[k].predict(x,m),v)
        }
      }
}
function run(seed, mode, drift) {
  const w = world(seed, 'table'),
    s = w.brain,
    g = w.garden,
    rows = []
  const bank = byId(() => make(mode === 'T' ? 'T' : 'L'))
  const history = byId(() => []), probes = []
  let shadow
  for (let i = 1; i <= 200; i++) {
    setClimate(g,i,drift)
    for (let j = 0; j < 6; j++) {
      g.slot = true
      const obs = preview(w)
      const { id, context, choices, explore } = obs
      const peer = s.agents[id].garden?.partners[g.request?.from]
      const bonus = peer?.helped !== undefined ? (0.12 * peer.useful) / (2 + peer.helped) : 0
      const u = draw({ seed, cycle: i }, 11 + 10 * j)
      const greedy = pick(bank[id], obs, bonus, u)
      const forced = []
      if (i > 50 && !explore && mode !== 'T') forced[j] = greedy.action
      assert(take(w, s.time, householdEvents, () => {}, { forced }))
      const a = g.steps[j],
        e = s.agents[id].events.find((e) => e.id === a.root)
      assert.equal(a.context, context)
      assert.equal(a.id, id)
      assert.deepEqual(e.choices, choices)
      assert.equal(e.explore, explore)
      if (mode === 'T') {
        assert.deepEqual(greedy.scores, e.scores)
        if (!explore) assert.equal(greedy.action, a.action)
      }
    }
    const y = +g.last.bloom
    assert(g.last.spent <= 18)
    for (const a of g.steps) {
      const receipt = [a.context, a.action, target('O',y,a.cost),1]
      bank[a.id].update(...receipt)
      if (i <= 50) history[a.id].push(receipt)
      else if (shadow) for (const model of Object.values(shadow[a.id])) model.update(...receipt)
    }
    if (i === 50) {
      if (mode === 'T') {
        shadow = byId(id => Object.fromEntries([...'FGRP'].map(k => [k,fork(k,history[id])])))
        if (drift === 'N') for (const id of ids) checkCopies(shadow[id])
      } else for (const id of ids) bank[id] = fork(mode,history[id])
    }
    if (shadow && i%50 === 0) probes.push(byId(id =>
      Object.fromEntries(Object.entries(shadow[id]).map(([k, model]) =>
        [k, contexts.map(context => pick(model,{context, choices:options(context)},0,0).scores)]))))
    rows.push([
      g.weather,
      g.initial,
      g.delta,
      y,
      g.last.net,
      g.steps.map((a) => [a.id, a.action, a.cost, a.job]),
    ])
    for (const a of Object.values(s.agents)) {
      a.events = []
      a.messages = []
    }
    assert.equal(g.request, null)
  }
  assert.equal(s.usage.turns, 1200)
  assert.equal(s.usage.calls, 0)
  return { seed, mode, drift, rows, probes }
}
const records = []
for (let seed=9801; seed<=9820; seed++) {
  const first = {}
  for (const drift of 'NBWD') {
    let base
    for (const mode of modes) {
      const r = run(seed,mode,drift)
      base ??= r.rows
      first[mode] ??= r.rows.slice(0,100)
      assert.deepEqual(r.rows.slice(0,100),first[mode])
      r.rows.forEach((row,i) => assert.deepEqual(row.slice(0,i<50?6:3),base[i].slice(0,i<50?6:3)))
      records.push(r)
    }
  }
}
seal('runs',records)
