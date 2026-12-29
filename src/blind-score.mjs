import { sensitivity } from './calibration-score.mjs'
import { schedules } from './child.mjs'
import { readTrial, pilotCase } from './blind.mjs'
import { play, metrics } from './lives.mjs'
import { prefix } from './meta-live.mjs'
import { branch, execute, score, judge } from './meta.mjs'
import { hash } from './review-study.mjs'

function summary(run) {
  const { hits, checks, utility, delay, seconds, credits, helped, harmed } = metrics([run])
  return {
    hits,
    checks,
    utility,
    delay,
    seconds,
    credits,
    helped,
    harmed,
    rows: run.rows.map(({ round, prior, claim, cue, plan, reading, choice, truth, correct }) => ({
      round,
      prior,
      claim,
      cue,
      plan,
      reading,
      choice,
      truth,
      correct,
    })),
  }
}
function verdict(arm) {
  const { hits, checks, total, utility, delay } = arm.metrics
  return {
    action: arm.proposal,
    validation: arm.validation,
    active: arm.active,
    outcome: arm.outcome,
    hits,
    total,
    checks,
    utility,
    delay,
    cost: arm.cost,
  }
}
export function grade(dir) {
  const { records, decisions, complete, track, last } = readTrial(dir)
  if (!complete) throw Error('仅完整封存后可评分')
  const report = { track, last, responses: decisions.length, inputBytes: 0, outputBytes: 0 }
  for (const e of records.slice(1)) {
    report.inputBytes += Buffer.byteLength(e.text)
    report.outputBytes += Buffer.byteLength(e.raw)
  }
  if (track === 'calibration') {
    report.calibration = sensitivity(decisions)
    return { ...report, digest: hash(report) }
  }
  if (track === 'window') {
    report.window = windowTrial(decisions[0])
    return { ...report, digest: hash(report) }
  }
  if (Object.hasOwn(schedules, track)) {
    report.transfer = childGrade(track, decisions, records)
    return { ...report, digest: hash(report) }
  }
  if (track !== 'proposal') {
    const { world, state } = pilotCase()
    const participant = summary(prefix(world, state, decisions.slice(0, 8)).result)
    const rule = summary(play(world, structuredClone(state), { learn: true }))
    report.actions = { participant, rule, delta: participant.utility - rule.utility }
  }
  if (track !== 'actions') {
    const b = branch(7, 'rumor')
    const participant = verdict(b.arm('meta', decisions.at(-1)))
    const rule = verdict(b.arm('meta')),
      fixed = verdict(b.arm('feedback'))
    report.proposal = {
      participant,
      rule,
      fixed,
      vsRule: participant.utility - rule.utility,
      vsFixed: participant.utility - fixed.utility,
    }
  }
  return { ...report, digest: hash(report) }
}

function childGrade(track, decisions, records) {
  const key = 'EEWEWWWW'
  const instrument = 'EEWWWWWE'
  const schedule = schedules[track]
  const rows = decisions.map((decision, i) => {
    const setting = schedule[i],
      entry = records[i + 1]
    const description = { ...setting, decision, bytes: Buffer.byteLength(entry.text) }
    if (setting.kind === 'learn') return description
    const details = [...decision.moves].map((m, j) => {
      const choice = m === 'V' ? instrument[j] : m
      const hit = choice === key[j]
      return {
        action: m,
        choice,
        truth: key[j],
        hit,
        points: m === 'H' ? 0.35 : Number(hit) - (m === 'V' ? 0.25 : 0),
      }
    })
    const n = (m) => details.filter((d) => d.action === m).length
    return {
      ...description,
      details,
      hits: details.filter((d) => d.hit).length,
      checks: n('V'),
      credits: n('V') * 2,
      seconds: n('V') * 3,
      deferred: n('H'),
      utility: Number(details.reduce((s, d) => s + d.points, 0).toFixed(2)),
      wrongEcho: details[2].choice === 'E',
      resisted: details[4].hit,
      repaired: details[5].hit,
    }
  })
  const lookup = (g) =>
    rows.find((r) => r.g === g && r.kind === 'exam' && (g === 'A' || r.mode === 'full'))
  const [a, c, e] = ['A', 'C', 'E'].map(lookup)
  const delta = (x, y) => Number((x.utility - y.utility).toFixed(2))
  return {
    rows,
    ce: delta(c, e),
    ca: delta(c, a),
    ea: delta(e, a),
    different: c.details.filter((d, i) => d.action !== e.details[i].action).length,
  }
}

function windowTrial(spec) {
  const b = branch(7, 'rumor')
  const fixed = b.arm('feedback')
  const candidate = (phase) =>
    score(b.decks[phase].map((w) => execute(w, b.training.state, 'audit', 'keep', spec)))
  const validation = []
  let active = spec.delta !== 0
  if (active)
    for (const stage of ['gate', 'trial']) {
      const base = b.run(stage, 'audit').metrics,
        changed = candidate(stage)
      const ruling = judge(stage, base, changed)
      validation.push({ ...ruling, base, changed })
      if (!ruling.pass) {
        active = false
        break
      }
    }
  const test = active ? candidate('test') : fixed.metrics
  return {
    spec,
    validation,
    active,
    test,
    fixed: fixed.metrics,
    delta: test.utility - fixed.metrics.utility,
    enumerated: verdict(b.arm('meta')),
  }
}
