import { random } from './scenario.mjs'
import { sample, choose, slots, mean } from './series/base.mjs'
export const names = ['A', 'B', 'C', 'D', 'G']
export function environment(i, world) {
  const seed = i * 99991,
    r = random(seed),
    bit = () => Number(r() < 0.5)
  return slots(128, (id) => {
    const old = bit(),
      k = bit(),
      y = sample(r(), k, old),
      cue = [bit(), bit()]
    const match = cue[i % 2] === ((i >> 1) & 1)
    const stable = world === 'flip' && id >= 64 ? !match : match
    const chance = world === 'null' ? 0.5 : stable ? 0.95 : 0.05
    const best = r() < chance ? old : 1 - old,
      live = r() < 0.65 ? best : 1 - best
    return {
      visible: { id, cue, live },
      record: [id, k, y],
      old,
      best,
      potential: [sample(r(), 0, best), sample(r(), 1, best)],
    }
  })
}
export function learner(name) {
  const archived = ['B', 'D', 'G'].includes(name),
    updates = ['C', 'D', 'G'].includes(name)
  const buckets = slots(4, () => (archived ? [0.65, 0.8] : [0.65]))
  return ({ id, cue, live }, read) => {
    const tips = [live]
    if (archived) {
      const [key, k, y] = read(id)
      if (key !== id) throw Error('unmatched observation')
      tips.push(y ? k : 1 - k)
    }
    const weights = buckets[name === 'G' ? 0 : cue[0] * 2 + cue[1]]
    const before = [...weights]
    const support = mean(tips.map((a, i) => (a ? weights[i] : 1 - weights[i])))
    const action = choose([1 - support, support])
    return {
      action,
      settle(k, y) {
        if (updates && k !== null) {
          const proxy = y ? k : 1 - k
          tips.forEach(
            (a, i) =>
              (weights[i] =
                Math.round(10000 * (weights[i] + 0.25 * (Number(a === proxy) - weights[i]))) / 10000),
          )
        }
        return [before, action, k, y, [...weights]]
      },
    }
  }
}
export function simulate(env, name, feed) {
  const next = learner(name)
  return env.map(({ visible, record, potential }, i) => {
    const decision = next(visible, () => record)
    if (feed) return decision.settle(feed[i][2], feed[i][3])
    const k = decision.action
    return decision.settle(k, k === null ? null : potential[k])
  })
}
export function count(env, rows, name, shadow) {
  const m = {
    correct: 0,
    wrong: 0,
    rest: 0,
    stale: 0,
    abandon: 0,
    trustBad: 0,
    rejectGood: 0,
    badTips: 0,
    changed: 0,
    reads: 0,
    updates: 0,
    receipts: 0,
    success: shadow ? null : 0,
  }
  rows.forEach(([before, a, k, y], i) => {
    const {
        best,
        old,
        record: [, prior, result],
      } = env[i],
      tip = result ? prior : 1 - prior
    m.changed += Number(best !== old)
    m.badTips += Number(best !== tip)
    m.reads += before.length - 1
    if (k !== null) {
      m.receipts++
      if (!shadow) m.success += y
      if (['C', 'D', 'G'].includes(name)) m.updates += before.length
    }
    if (a === null) m.rest++
    else if (a === best) m.correct++
    else {
      m.wrong++
      if (a === old) m.stale++
      else m.abandon++
      if (a === tip) m.trustBad++
      else m.rejectGood++
    }
  })
  return m
}
export function study() {
  const raw = [],
    report = {}
  for (const world of ['keep', 'flip', 'null']) {
    const scores = []
    for (let i = 1; i <= 40; i++) {
      const env = environment(i, world),
        traces = {},
        row = {}
      for (const mode of ['free', 'shadow'])
        for (const name of names) {
          const key = mode + name
          const trace = simulate(env, name, mode === 'free' ? null : traces.freeA)
          traces[key] = trace
          row[key] = slots(4, (j) =>
            count(
              env.slice(j * 32, j * 32 + 32),
              trace.slice(j * 32, j * 32 + 32),
              name,
              mode === 'shadow',
            ),
          )
        }
      raw.push({ seed: i * 99991, world, env, traces })
      scores.push(row)
    }
    const means = {}
    for (const key of Object.keys(scores[0])) {
      means[key] = slots(4, (j) =>
        Object.fromEntries(
          Object.keys(scores[0][key][j]).map((k) => [
            k,
            scores[0][key][j][k] === null ? null : mean(scores.map((r) => r[key][j][k])),
          ]),
        ),
      )
    }
    const contrasts = {}
    for (const mode of ['free', 'shadow'])
      for (const n of ['A', 'B', 'C', 'G']) {
        const delta = scores.map((r) => r[mode + 'D'][1].correct - r[mode + n][1].correct)
        contrasts[mode + n] = {
          delta,
          mean: mean(delta),
          wins: delta.filter((x) => x > 0).length,
          ties: delta.filter((x) => x === 0).length,
          errors: means[mode + 'D'][1].wrong - means[mode + n][1].wrong,
        }
      }
    report[world] = { means, contrasts }
  }
  const { keep, flip } = report
  report.criteria = {
    value:
      ['freeA', 'freeB', 'freeC', 'freeG'].every((k) => {
        const x = keep.contrasts[k]
        return x.mean >= 2 && x.wins >= 21 && x.errors <= 0
      }) && keep.contrasts.shadowG.mean > 0,
    recovery:
      flip.means.freeD[3].correct - flip.means.freeD[2].correct >= 2 &&
      keep.means.freeD[3].correct - flip.means.freeD[3].correct <= 2,
  }
  return { raw, report }
}
