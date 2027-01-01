import { learner, environment } from './applicability.mjs'
import { random } from './scenario.mjs'
import { mean, slots } from './series/base.mjs'
import assert from 'node:assert/strict'

export const arms = ['wait', 'masked', 'noise', 'real', 'A']
export function blocked([x, y]) {
  const a = Math.round(x * 10000),
    b = Math.round(y * 10000)
  return Math.abs(a + b - 10000) < 1000 && Math.abs(a - b) < 1000
}
const bucket = (v) => 2 * v.cue[0] + v.cue[1]
export const rest = (t) => (t + 1) % 8 === 0
export function fresh(i, world) {
  return environment(i + 400, world)
    .slice(64, 104)
    .map((x) => {
      x.visible.id += 128
      x.record[0] += 128
      return x
    })
}
export function restore(base, name) {
  const next = learner(name === 'A' ? 'A' : 'D')
  const state = slots(4, () => [0.65, 0.8])
  if (name !== 'A')
    base.env.forEach(({ visible, record, potential }, i) => {
      const d = next(visible, () => record),
        k = d.action
      const row = d.settle(k, k === null ? null : potential[k])
      assert.deepEqual(row, base.traces.freeD[i])
      state[bucket(visible)] = row[4]
    })
  return { next, state }
}
const allOff = (s) => s.every(blocked)
export function branch(base, env, noise, name) {
  const { next, state } = restore(base, name)
  const a = name === 'A',
    paid = ['masked', 'real', 'noise'].includes(name)
  const start = structuredClone(state)
  const training = env.slice(0, 8).map(({ visible, record, potential }, t) => {
    if (a) return null
    const k = t % 2
    const d = next(visible, () => record)
    const y = name === 'real' ? potential[k] : name === 'noise' ? noise[t] : null
    const row = d.settle(y === null ? null : k, y)
    state[bucket(visible)] = row[4]
    return row
  })
  const withdrawal = structuredClone(state)
  const result = {
    open: Number(!allOff(state)),
    acted: 0,
    sustained: 0,
    finalOpen: 0,
    delay: 28,
    rest: 0,
    stuck: 0,
    local: 0,
    defer: 0,
    correct: 0,
    wrong: 0,
    success: 0,
    actions: 0,
    vsA: 0,
    observations: paid ? 8 : 0,
    reads: 0,
    writes: 0,
    cost: 0,
    brier: 0,
  }
  const rows = env.slice(8).map(({ visible, record, potential, best }, t) => {
    if (rest(t)) {
      result.rest++
      return null
    }
    const j = bucket(visible)
    const { live } = visible
    const [u, v] = withdrawal[j],
      tip = record[2] ? record[1] : 1 - record[1]
    const support = a ? (live ? 0.65 : 0.35) : ((live ? u : 1 - u) + (tip ? v : 1 - v)) / 2
    result.brier += (support - best) ** 2 / 28
    const d = next(visible, () => record),
      k = d.action
    const reason =
      k !== null ? 'action' : allOff(state) ? 'stuck' : blocked(state[j]) ? 'local' : 'defer'
    const y = k === null ? null : potential[k]
    if (k === null) result[reason]++
    else {
      if (!result.acted) result.delay = t - result.rest
      result.acted = 1
      result.actions++
      result[k === best ? 'correct' : 'wrong']++
      result.success += y
      result.vsA += Number(k === best) - Number(live === best)
    }
    const row = d.settle(k, y)
    if (!a) state[j] = row[4]
    return { reason, support, row }
  })
  result.finalOpen = Number(!allOff(state))
  result.sustained = result.acted * result.finalOpen
  result.reads = a ? 0 : 36
  result.writes = a ? 0 : 2 * (result.actions + (['real', 'noise'].includes(name) ? 8 : 0))
  result.cost = result.actions + result.observations / 4
  return { start, training, withdrawal, rows, end: state, result }
}
export function study(bases) {
  const raw = [],
    report = {}
  for (const world of ['keep', 'flip']) {
    for (const base of bases) {
      const i = base.seed / 99991,
        env = fresh(i, world),
        r = random(i * 524287),
        noise = slots(8, () => Number(r() < 0.5))
      const runs = Object.fromEntries(arms.map((n) => [n, branch(base, env, noise, n)]))
      assert.deepEqual(runs.wait.rows, runs.masked.rows)
      raw.push({
        seed: base.seed,
        world,
        env,
        noise,
        runs,
        group: allOff(runs.real.start) ? 'blocked' : 'available',
      })
    }
    report[world] = {}
    for (const group of ['blocked', 'available']) {
      const sample = raw.filter((x) => x.world === world && x.group === group).map((x) => x.runs)
      assert.equal(sample.length, group === 'blocked' ? 17 : 23)
      const totals = {}
      for (const n of arms) {
        totals[n] = Object.fromEntries(
          Object.keys(sample[0][n].result).map((k) => [
            k,
            sample.reduce((a, x) => a + x[n].result[k], 0),
          ]),
        )
      }
      const against = {}
      for (const n of ['masked', 'noise', 'A']) {
        const gains = sample.map((x) => x[n].result.brier - x.real.result.brier)
        against[n] = {
          gain: mean(gains),
          wins: gains.filter((x) => x > 0).length,
          ties: gains.filter((x) => x === 0).length,
        }
      }
      report[world][group] = { size: sample.length, totals, against }
    }
  }
  const {
    totals: { real },
    against,
  } = report.keep.blocked
  report.criteria = {
    recovery: real.open >= 13 && real.sustained >= 9,
    quality:
      real.vsA > 0 && ['masked', 'noise'].every((k) => against[k].gain >= 0.01 && against[k].wins >= 10),
  }
  return { raw, report }
}
