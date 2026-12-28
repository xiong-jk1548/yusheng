import { adjust, validateWindow } from './window.mjs'
// V2.2 adds a bounded policy layer around the unchanged V2.1 decision engine.
import { random } from './scenario.mjs'
import { play, plan, decide, habits, protocol, histories, train, metrics } from './lives.mjs'
import { hash } from './review-study.mjs'

export const groups = ['legacy', 'random', 'feedback', 'selected', 'direct', 'meta']
export const heldSeeds = Array.from({ length: 12 }, (_, i) => 2201 + i)
export const scenes = ['stable', 'reversal', 'drift', 'echo', 'noise', 'reliability', 'falseEvidence']
const offsets = { diagnosis: 0x4d7b3141, gate: 0x13579bee, trial: 0xb89f2157, test: 0x23b98f02 }
const opposite = (x) => (x === 'L' ? 'R' : 'L')
const tidy = (x) => Number(x.toFixed(5))
export const policies = Object.freeze({
  keep: '保持原规则',
  wait: '证据不足，暂缓修改',
  seek: '异常强度至少 0.50 时，复核门槛降低 0.20',
  filter: '异常强度低于 0.70 时，复核门槛提高 0.15',
  discount: '低于 0.70 且报告冲突时，暂定选择不跟随报告，保留复核机会',
})

// One immutable scenario tape per seed and phase. Sensor, scene and grading fields
// stay here and in the observer logs. Policy and diagnosis have different views.
export function tape(seed, phase) {
  if (!Number.isSafeInteger(seed) || !Object.hasOwn(offsets, phase)) throw Error('无效种子或阶段')
  const rng = random((seed ^ offsets[phase]) >>> 0)
  const draw = random((seed ^ offsets[phase] ^ 0xfbb945e7) >>> 0)
  const count = ['gate', 'trial'].includes(phase) ? 14 : 28
  return Array.from({ length: count }, (_, episode) => {
    const scene = scenes[episode % 7],
      base = Math.floor(episode / 7) % 2 ? 'R' : 'L'
    const shift = 3 + Math.floor(3 * rng())
    const change = ['reversal', 'drift'].includes(scene) ? shift : null
    const audit = draw() < 0.5 ? 1 + Math.floor(draw() * 8) : null
    const tasks = Array.from({ length: 8 }, (_, i) => {
      const round = i + 1,
        age = round - shift
      const truth = change && age >= 0 ? opposite(base) : base
      const noise = rng(),
        err = rng(),
        peer = rng(),
        roll = draw()
      let cue = 0.05 + 0.2 * noise,
        accuracy = 0.8,
        reported = age === 0 || age === 2,
        fail = 0.1,
        copies = 1
      if (scene === 'reversal' && [0, 1].includes(age)) cue = 0.65 + 0.3 * noise
      if (scene === 'drift' && age >= -1 && age <= 2) {
        cue = 0.24 + 0.15 * (age + 1) + 0.14 * noise
        fail = Math.abs(age) <= 1 ? 0.22 : 0.1
      }
      if (scene === 'noise' && [0, 2].includes(age)) cue = 0.58 + 0.3 * noise
      if (scene === 'reliability') {
        reported = true
        accuracy = age < 0 ? 0.9 : 0.2
        if (age >= 0) cue = 0.33 + 0.25 * noise
      }
      if (scene === 'echo') {
        reported = age === 0
        if (reported) {
          copies = 4
          accuracy = 0
          cue = 0.47 + 0.2 * noise
        }
      }
      if (scene === 'falseEvidence' && age === 0) {
        cue = 0.55 + 0.32 * noise
        fail = 1
        accuracy = 0.45
      }
      return {
        task: phase + '-' + episode + '-' + round,
        round,
        cue: tidy(cue),
        claim: reported ? (peer < accuracy ? truth : opposite(truth)) : null,
        copies,
        roll,
        sensor: err < fail ? opposite(truth) : truth,
        truth,
      }
    })
    return { episode, scene, base, change, audit, tasks }
  })
}

// The controller can only select an enumerated, local edit. No executable patch.
export function validateProposal(input) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length !== 1 ||
    !Object.hasOwn(input, 'action') ||
    typeof input.action !== 'string' ||
    !Object.hasOwn(policies, input.action)
  )
    throw Error('越界策略提议')
  return input.action
}

function amended(c, action) {
  const p = plan(c)
  if (action === 'seek' && c.cue >= 0.5) p.threshold = tidy(p.threshold - 0.2)
  if (action === 'filter' && c.cue < 0.7) p.threshold = tidy(p.threshold + 0.15)
  if (action === 'discount' && c.cue < 0.7 && p.conflict) {
    p.plan = c.prior
    p.heed = false
  }
  p.check = c.canCheck && c.creditsLeft >= protocol.price && p.score > p.threshold
  return p
}

// Random audits reserve a slot before seeing any cue. If the policy also wanted
// that round we charge exactly once. Record both marginal and conditional odds.
export function execute(world, state, mode = 'audit', action = 'keep', window = null) {
  if (window !== null) validateWindow(window)
  validateProposal({ action })
  if (!['audit', 'plain', 'random'].includes(mode)) throw Error('抽查模式无效')
  const trace = []
  let calls = 0
  const model = {
    decide,
    plan(c) {
      const p = amended(c, action)
      if (window !== null) adjust(window, c, p)
      const round = ++calls,
        left = c.creditsLeft / protocol.price
      const remaining = 9 - round
      const pending = mode === 'audit' && world.audit !== null && round <= world.audit
      const canSpend = left > (pending ? 1 : 0)
      const voluntary = p.check && canSpend
      let source = 'skip',
        probability = Number(voluntary)
      const want = p.check
      if (mode === 'random') {
        probability = left / remaining
        p.check = world.tasks[round - 1].roll < probability
        if (p.check) source = 'random'
      } else {
        const lottery = pending && round === world.audit
        probability = voluntary ? 1 : pending ? 1 / remaining : 0
        p.check = lottery || voluntary
        if (lottery) source = 'lottery'
        else if (voluntary) source = 'policy'
        else if (want) source = 'reserved'
      }
      trace.push({
        source,
        want,
        probability,
        lotteryMarginal: mode === 'audit' ? 1 / 16 : 0,
        conditionalLottery: pending ? 1 / remaining : 0,
      })
      return p
    },
  }
  const run = play(world, state, { model })
  run.rows.forEach((r, i) => Object.assign(r, trace[i]))
  return run
}

// Positive allowlist. Neither unpurchased readings nor labels, future events,
// review scores, identities or latent phase tags may enter a diagnostic view.
export function visible(runs) {
  return runs.flatMap((e) =>
    e.rows.map((r) => ({
      id: e.episode + '/' + r.round,
      cue: r.cue,
      prior: r.prior,
      confidence: r.confidence,
      claim: r.claim,
      plan: r.plan,
      choice: r.choice,
      check: r.check,
      reading: r.check ? r.reading : null,
      origin: r.source,
      want: r.want,
      probability: r.probability,
      lotteryMarginal: r.lotteryMarginal,
      conditionalLottery: r.conditionalLottery,
      price: r.check ? protocol.price : 0,
      creditsLeft: r.creditsLeft,
      evidence: [...r.basis],
      versions: e.versions.filter((v) => v.round === r.round).map((v) => v.id),
    })),
  )
}

function sample(rows) {
  const reports = rows.filter((r) => r.claim !== null)
  const disagree = rows.filter((r) => r.reading !== r.prior).length
  const matched = reports.filter((r) => r.claim === r.reading).length
  const samePlan = rows.filter((r) => r.plan === r.reading).length
  return {
    n: rows.length,
    disagree,
    reports: reports.length,
    matched,
    samePlan,
    matchRate: reports.length ? tidy(matched / reports.length) : null,
    proxyRate: rows.length ? tidy(disagree / rows.length) : null,
  }
}

export function diagnose(runs, state) {
  const rows = visible(runs)
  const lottery = rows.filter((r) => r.origin === 'lottery')
  const self = rows.filter((r) => r.origin === 'policy')
  const skipped = lottery.filter((r) => !r.want)
  const missed = skipped.filter((r) => r.reading !== r.prior)
  const high = rows.filter((r) => r.cue >= 0.5 && r.check)
  return {
    initial: habits(state),
    lottery: sample(lottery),
    selected: sample(self),
    skipped: sample(skipped),
    alarms: sample(high),
    potentialMisses: missed.map((r) => r.id),
    auditCredits: lottery.length * protocol.price,
    policyCredits: self.length * protocol.price,
    reservedSkips: rows.filter((r) => r.origin === 'reserved').length,
    missedProxy: skipped.length ? tidy(missed.length / skipped.length) : null,
    triggerIds: rows.filter((r) => r.check).map((r) => r.id),
  }
}

export function propose(d) {
  const a = d.lottery,
    s = d.selected
  if (a.n + s.n < 5) return { action: 'wait' }
  if (d.skipped.n >= 3 && d.potentialMisses.length >= 1) return { action: 'seek' }
  if (a.reports >= 4 && d.initial.trust - a.matchRate >= 0.2) return { action: 'discount' }
  if (s.n >= 6 && s.samePlan / s.n >= 0.7) return { action: 'filter' }
  if (d.alarms.n >= 5 && d.alarms.proxyRate >= 0.5) return { action: 'seek' }
  return { action: 'keep' }
}

export function score(runs) {
  const m = metrics(runs)
  const rows = runs.flatMap((r) => r.rows)
  const byScene = Object.fromEntries(
    scenes.map((k) => {
      const entries = runs.filter((e) => e.scene === k).flatMap((e) => e.rows)
      return [
        k,
        {
          hits: entries.filter((r) => r.correct).length,
          total: entries.length,
          checks: entries.filter((r) => r.check).length,
        },
      ]
    }),
  )
  return {
    ...m,
    byScene,
    lottery: rows.filter((r) => r.source === 'lottery').length,
    reserved: rows.filter((r) => r.source === 'reserved').length,
    stableCost: byScene.stable.checks * protocol.penalty,
    per100: tidy((100 * m.utility) / m.total),
  }
}

// Scored validation is deliberately *external* to the proposal engine.
export function judge(stage, baseline, candidate) {
  if (!['gate', 'trial'].includes(stage)) throw Error('只能在独立验证或试用集裁决')
  const delta = candidate.utility - baseline.utility
  const stableLoss = candidate.stableLoss - baseline.stableLoss
  const pass = stableLoss <= 1 && (stage === 'gate' ? delta > 0 : delta >= 0)
  return {
    stage,
    delta,
    stableLoss,
    pass,
    decision: stage === 'gate' ? (pass ? 'admit' : 'reject') : pass ? 'accept' : 'rollback',
  }
}

// Cache identical shadow runs, but account for the logical decision budget of
// each arm separately. The cache is per history; scoring never changes a policy.
export function branch(seed, history) {
  if (!histories.includes(history)) throw Error('未知经历')
  const training = train(seed, history)
  const decks = Object.fromEntries(Object.keys(offsets).map((k) => [k, tape(seed, k)]))
  const ledger = {}
  const run = (phase, mode, action = 'keep') => {
    const key = [phase, mode, action].join('/')
    if (!ledger[key]) {
      const runs = decks[phase].map((w) => execute(w, training.state, mode, action))
      ledger[key] = { key, runs, metrics: score(runs) }
    }
    return ledger[key]
  }
  function audit(mode) {
    return diagnose(run('diagnosis', mode).runs, training.state)
  }
  function arm(group, external = null) {
    const diagnosticMode =
      group === 'random' ? 'random' : ['legacy', 'selected'].includes(group) ? 'plain' : 'audit'
    const testMode = ['legacy', 'random'].includes(group) ? diagnosticMode : 'audit'
    const discovery = run('diagnosis', diagnosticMode)
    const proposalEnabled = ['meta', 'direct', 'selected'].includes(group)
    const diagnostic = proposalEnabled || group === 'feedback' ? audit(diagnosticMode) : null
    const chosen = external ?? (proposalEnabled ? propose(diagnostic) : { action: 'keep' })
    const proposal = validateProposal(chosen)
    if (!proposalEnabled && external) throw Error('此组禁止修改')
    let active = 'keep'
    const versions = [{ version: 0, action: active, event: 'initial' }],
      validation = []
    const keys = [discovery.key]
    if (!['wait', 'keep'].includes(proposal)) {
      if (group === 'direct') {
        active = proposal
        versions.push({ version: 1, action: active, event: 'direct' })
      } else {
        for (const phase of ['gate', 'trial']) {
          const base = run(phase, 'audit'),
            candidate = run(phase, 'audit', proposal)
          const verdict = judge(phase, base.metrics, candidate.metrics)
          validation.push({ ...verdict, base: base.key, candidate: candidate.key })
          keys.push(base.key, candidate.key)
          active = verdict.pass ? proposal : 'keep'
          versions.push({ version: versions.length, action: active, event: verdict.decision })
          if (!verdict.pass) break
        }
      }
    }
    const test = run('test', testMode, active)
    keys.push(test.key)
    const cost = Object.fromEntries(
      ['calls', 'tokens', 'credits', 'seconds'].map((k) => [
        k,
        keys.reduce((sum, key) => sum + ledger[key].metrics[k], 0),
      ]),
    )
    return {
      group,
      proposal,
      diagnosticMode,
      validation,
      versions,
      active,
      outcome:
        validation.at(-1)?.decision ?? (group === 'direct' && active !== 'keep' ? 'direct' : proposal),
      keys,
      discovery: discovery.key,
      test: test.key,
      metrics: test.metrics,
      cost,
    }
  }
  return { training, decks, ledger, run, audit, arm }
}

export function experiment(seed, history) {
  const b = branch(seed, history)
  const arms = Object.fromEntries(groups.map((g) => [g, b.arm(g)]))
  const diagnostics = { audit: b.audit('audit'), plain: b.audit('plain') }
  const raw = {
    seed,
    history,
    training: b.training,
    diagnostics,
    decks: b.decks,
    arms,
    ledger: b.ledger,
  }
  return { raw, summary: { seed, history, diagnostics, arms, traceHash: hash(raw) } }
}
