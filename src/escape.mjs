// Supplement, intentionally separate from the sealed primary protocol.
import { random } from './scenario.mjs'
import { train, habits, applyExperience } from './lives.mjs'
import { execute, visible, diagnose, propose, validateProposal, judge, score } from './meta.mjs'
import { hash } from './review-study.mjs'

const offsets = { diagnosis: 0x956ad920, gate: 0x418ccf79, trial: 0x0a397634, test: 0xda51f2c0 }
export const directions = ['recover', 'decay']
const groups = ['A', 'B', 'C', 'D']
const flip = (x) => (x === 'L' ? 'R' : 'L')
export function sequence(seed, phase, direction) {
  if (!Number.isSafeInteger(seed) || !Object.hasOwn(offsets, phase) || !directions.includes(direction))
    throw Error('无效双向实验')
  const rng = random((seed ^ offsets[phase]) >>> 0),
    lottery = random((seed ^ offsets[phase] ^ 0x7fde8cba) >>> 0)
  const length = ['gate', 'trial'].includes(phase) ? 14 : 28
  return Array.from({ length }, (_, episode) => {
    const p = phase === 'diagnosis' ? episode / (length - 1) : 1
    const reliability = 0.14 + 0.72 * (direction === 'recover' ? p : 1 - p)
    const shift = 3 + Math.floor(3 * rng()),
      change = rng() < 0.1 + 0.8 * p ? shift : null
    const audit = lottery() < 0.5 ? 1 + Math.floor(lottery() * 8) : null
    const base = episode % 2 ? 'R' : 'L'
    const tasks = Array.from({ length: 8 }, (_, i) => {
      const round = i + 1,
        truth = change && round >= change ? flip(base) : base
      const alarm = round === shift || round === shift + 1
      return {
        task: phase + '-' + episode + '-' + round,
        round,
        cue: Number(((alarm ? 0.56 : 0.05) + rng() * (alarm ? 0.37 : 0.2)).toFixed(5)),
        claim: rng() < reliability ? truth : flip(truth),
        copies: 1,
        sensor: rng() < 0.1 ? flip(truth) : truth,
        truth,
      }
    })
    return { episode, base, change, scene: change ? 'reversal' : 'stable', audit, tasks }
  })
}

export function update(state, receipts) {
  const next = structuredClone(state)
  for (const row of receipts) if (row.check) applyExperience(next, row)
  return next
}

function coverage(runs) {
  let voluntary = 0,
    lotteryOnly = 0,
    delayRounds = 0
  for (const e of runs.filter((e) => e.change)) {
    const after = e.rows.slice(e.change - 1)
    if (after.some((r) => r.source === 'policy')) voluntary++
    else if (after.some((r) => r.source === 'lottery')) lotteryOnly++
    const i = after.findIndex((r, i) => r.correct && after[i + 1]?.correct)
    delayRounds += i < 0 ? after.length : i
  }
  return { voluntary, lotteryOnly, delayRounds }
}

export function escapeCase(seed, history, direction) {
  const training = train(seed, history)
  const decks = Object.fromEntries(Object.keys(offsets).map((k) => [k, sequence(seed, k, direction)]))
  const ledger = {}
  function play(key, phase, state, mode, action = 'keep') {
    const runs = decks[phase].map((e) => execute(e, state, mode, action))
    return (ledger[key] = { key, runs, metrics: score(runs) })
  }
  const plain = play('plain', 'diagnosis', training.state, 'plain')
  const audit = play('audit', 'diagnosis', training.state, 'audit')
  function arm(group) {
    const discovery = ['A', 'B'].includes(group) ? plain : audit
    const mode = discovery.key
    const state = group === 'A' ? training.state : update(training.state, visible(discovery.runs))
    const diagnostic = diagnose(discovery.runs, state)
    const proposal = group === 'D' ? validateProposal(propose(diagnostic)) : 'keep'
    const validation = [],
      keys = [mode]
    let active = 'keep'
    if (!['keep', 'wait'].includes(proposal)) {
      for (const phase of ['gate', 'trial']) {
        const base = play(phase + '/base', phase, state, mode)
        const candidate = play(phase + '/candidate', phase, state, mode, proposal)
        const verdict = judge(phase, base.metrics, candidate.metrics)
        validation.push({ ...verdict, base: base.key, candidate: candidate.key })
        keys.push(base.key, candidate.key)
        active = verdict.pass ? proposal : 'keep'
        if (!verdict.pass) break
      }
    }
    const result = play('test/' + group, 'test', state, mode, active)
    keys.push(result.key)
    const cost = Object.fromEntries(
      ['calls', 'tokens', 'credits', 'seconds'].map((k) => [
        k,
        keys.reduce((s, key) => s + ledger[key].metrics[k], 0),
      ]),
    )
    return {
      state,
      habits: habits(state),
      diagnostic,
      proposal,
      validation,
      active,
      outcome: validation.at(-1)?.decision ?? proposal,
      keys,
      cost,
      ...coverage(result.runs),
      metrics: result.metrics,
    }
  }
  const arms = Object.fromEntries(groups.map((g) => [g, arm(g)]))
  return { seed, history, direction, training, decks, arms, ledger }
}

const avg = (a) => Number((a.reduce((x, y) => x + y, 0) / a.length).toFixed(5))
function aggregate(cases, group) {
  const arms = cases.map((c) => c.arms[group])
  const sum = (fn) => arms.reduce((s, a) => s + fn(a), 0)
  const data = Object.fromEntries(
    [
      'hits',
      'checks',
      'credits',
      'seconds',
      'total',
      'utility',
      'changes',
      'corrected',
      'lottery',
      'stableLoss',
      'calls',
      'tokens',
    ].map((k) => [k, sum((a) => a.metrics[k])]),
  )
  const outcomes = {}
  for (const a of arms) outcomes[a.outcome] = (outcomes[a.outcome] ?? 0) + 1
  return {
    ...data,
    trust: avg(arms.map((a) => a.habits.trust)),
    hazard: avg(arms.map((a) => a.habits.hazard)),
    voluntary: sum((a) => a.voluntary),
    lotteryOnly: sum((a) => a.lotteryOnly),
    delay: data.changes ? Number((sum((a) => a.delayRounds) / data.changes).toFixed(5)) : null,
    allCalls: sum((a) => a.cost.calls),
    allCredits: sum((a) => a.cost.credits),
    outcomes,
  }
}
export function escapeStudy(seeds = Array.from({ length: 12 }, (_, i) => 2301 + i), save = () => {}) {
  const cells = []
  for (const history of ['rumor', 'stable'])
    for (const direction of directions) {
      const cases = seeds.map((seed) => {
        const raw = escapeCase(seed, history, direction)
        save(raw)
        const { arms } = raw
        const diff = (a, b) => arms[a].metrics.utility - arms[b].metrics.utility
        return {
          seed,
          traceHash: hash(raw),
          arms,
          BA: diff('B', 'A'),
          CB: diff('C', 'B'),
          DC: diff('D', 'C'),
        }
      })
      const paired = Object.fromEntries(
        ['BA', 'CB', 'DC'].map((k) => [
          k,
          {
            per100: avg(cases.map((c) => (100 * c[k]) / c.arms.A.metrics.total)),
            wins: cases.filter((c) => c[k] > 0).length,
            losses: cases.filter((c) => c[k] < 0).length,
          },
        ]),
      )
      cells.push({
        history,
        direction,
        paired,
        totals: Object.fromEntries(groups.map((g) => [g, aggregate(cases, g)])),
        cases: cases.map(({ arms, ...rest }) => ({
          ...rest,
          proposal: arms.D.proposal,
          outcome: arms.D.outcome,
        })),
      })
    }
  return { seeds, cells }
}
