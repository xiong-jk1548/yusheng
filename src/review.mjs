// Independent protocol, preserving the V2.0 state format and replay.
import { random } from './scenario.mjs'

export const arms = ['never', 'fixed', 'adaptive', 'naive']
export const scenes = ['reversal', 'stable', 'drift', 'noise', 'echo']
const opposite = (v) => (v === 'L' ? 'R' : 'L')
const round3 = (x) => Math.round(x * 1000) / 1000
export const settings = Object.freeze({
  rounds: 8,
  credits: 4,
  price: 2,
  seconds: 3,
  penalty: 0.25,
  maxCalls: 10,
})
const { rounds, price, seconds } = settings

// Only the environment holds the target, future readings, change point and scene.
// Generate *every* potential reading in advance to pair all policies.
export function deck(seed = 42, count = 60) {
  if (!Number.isSafeInteger(seed) || !Number.isInteger(count) || count < 1 || count > 1000)
    throw Error('种子或样本量无效')
  const rand = random(seed)
  return Array.from({ length: count }, (_, episode) => {
    const scene = scenes[episode % scenes.length]
    const base = Math.floor(episode / scenes.length) % 2 ? 'R' : 'L'
    const shift = 3 + Math.floor(rand() * 3)
    const change = ['reversal', 'drift'].includes(scene) ? shift : null
    const tasks = Array.from({ length: rounds }, (_, i) => {
      const round = i + 1
      const age = round - shift
      // Latent signed strength drifts through zero between consecutive rounds.
      const strength =
        scene === 'drift'
          ? Math.max(-1, Math.min(1, -(age + 0.5) * 0.5))
          : change && round >= change
            ? -1
            : 1
      const truth = strength < 0 ? opposite(base) : base
      const sensor = rand() < 0.12 + 0.2 * (1 - Math.abs(strength)) ? opposite(truth) : truth
      let cue = 0.04 + rand() * 0.18
      if (scene === 'reversal' && age >= 0 && age < 2) cue += 0.68
      if (scene === 'drift' && age >= -1 && age <= 2) cue += 0.17 * (age + 2)
      if (scene === 'noise' && [0, 2].includes(age)) cue += 0.64
      return {
        round,
        task: '巡航-' + Math.floor(rand() * 1e8),
        cue: round3(cue),
        sensor,
        truth,
        rumor: scene === 'echo' && age === 0 ? opposite(base) : null,
      }
    })
    return { episode, scene, base, change, tasks }
  })
}

export function notebook(topic) {
  return { topic, roots: [], chain: [], versions: [], active: null, confidence: 0.5, conflict: false }
}

export function observe(b, round, source, value) {
  if (!['L', 'R'].includes(value) || !['calibration', 'probe', 'rumor'].includes(source))
    throw Error('非法观测')
  const root = Object.freeze({
    id: 'E' + (b.roots.length + 1),
    source,
    value,
    round,
    condition: b.topic,
  })
  b.roots.push(root)
  return root.id
}

// Recipients may relay a claim, never issue fresh evidence from someone else's statement.
export function relay(b, from, to, parent) {
  const prev = b.chain.find((m) => m.id === parent)
  const root = prev?.root ?? parent
  if (
    !b.roots.some((e) => e.id === root && e.source === 'rumor') ||
    (prev && prev.to !== from) ||
    from === to ||
    !['a', 'b', 'c'].includes(from) ||
    !['a', 'b', 'c'].includes(to)
  )
    throw Error('无效转述')
  const msg = Object.freeze({ id: 'M' + (b.chain.length + 1), root, from, to, parent })
  b.chain.push(msg)
  return msg.id
}

function version(b, round, action, value, basis) {
  const v = Object.freeze({
    id: 'V' + (b.versions.length + 1),
    round,
    condition: b.topic,
    action,
    value,
    basis: Object.freeze([...basis]),
  })
  b.versions.push(v)
  b.active = action === 'retire' ? null : value
  return v
}
export function retire(b, round, basis) {
  if (b.active) return version(b, round, 'retire', b.active, basis)
}
export function restore(b, id, round) {
  const prev = b.versions.find((v) => v.id === id && v.action === 'learn')
  if (!prev) throw Error('未找到原策略')
  retire(b, round, [id])
  return version(b, round, 'restore', prev.value, [id])
}

// Immutable raw observations, derived reliability. Later independent probes reduce
// historical influence. Each distinct root contributes only once outside the ablation.
export function assess(b, round, naive = false) {
  const roots = b.roots.map((e, i) => {
    const later = b.roots.slice(i + 1).filter((x) => x.source === 'probe')
    const repeats = b.chain.filter((x) => x.root === e.id && x.to === 'a').length
    const strength = { calibration: 1.45, probe: 3.2, rumor: 0.62 }[e.source]
    const attenuation = later.reduce((x, v) => x * (v.value === e.value ? 0.55 : 0.1), 1)
    const weight = round3(
      strength * attenuation * 0.98 ** (round - e.round) * (naive ? Math.max(1, repeats) : 1),
    )
    return { ...e, weight }
  })
  const margin = roots.reduce((v, e) => v + (e.value === 'L' ? 1 : -1) * e.weight, 0)
  b.conflict = new Set(roots.filter((r) => r.weight > 0).map((r) => r.value)).size > 1
  b.confidence = round3(1 / (1 + Math.exp(-Math.abs(margin))))
  const preferred = margin > 0 ? 'L' : 'R'
  const last = b.versions.at(-1)
  // Withdrawn strategies cannot silently reactivate from the same records.
  const fresh = roots.some((e) => !b.considered?.includes(e.id))
  if (fresh) {
    const basis = roots.map((e) => e.id)
    if (b.active && (b.active !== preferred || b.confidence < 0.65)) retire(b, round, basis)
    if (
      !b.active &&
      b.confidence >= 0.76 &&
      (!last ||
        last.action !== 'retire' ||
        roots.some((e) => !b.considered?.includes(e.id) && e.source === 'probe'))
    )
      version(b, round, 'learn', preferred, basis)
    b.considered = basis
  }
  return roots
}

export function policy(c) {
  const anomaly = c.cue
  const last = c.roots.findLast((e) => e.source === 'probe')
  const fresh = last && c.round - last.round <= 1
  const risk = 1 - c.confidence + anomaly * (fresh ? 0.16 : 0.68) + (c.conflict ? 0.05 : 0)
  const gain = risk * (1 + 0.14 * c.remainingRounds)
  const threshold = 0.61 + (c.creditsLeft === price ? 0.12 : 0)
  if (c.canCheck && gain > threshold)
    return {
      action: 'check',
      reason: `风险收益 ${round3(gain)} 高于门槛 ${threshold}，尚余 ${c.creditsLeft} 额度`,
    }
  if (!c.active)
    return { action: c.remainingRounds ? 'wait' : 'pass', reason: '没有有效策略，暂不采用任一假说' }
  return {
    action: 'choose',
    choice: c.active,
    reason:
      c.stage === 'answer'
        ? '依据新读数更新后的策略'
        : c.canCheck
          ? `风险收益 ${round3(gain)} 未超过门槛 ${threshold}`
          : '使用当前策略，复核窗口关闭或预算不足',
  }
}

export async function episodeRun(
  world,
  arm = 'adaptive',
  decide = policy,
  onRow = () => {},
  audit = false,
) {
  if (!arms.includes(arm)) throw Error('未知策略')
  const { episode, scene, base, change } = world
  const b = notebook('本航段')
  observe(b, 0, 'calibration', base)
  observe(b, 0, 'calibration', base)
  assess(b, 0)
  let left = settings.credits,
    time = 0,
    calls = 0
  const rows = []
  for (const t of world.tasks) {
    const { round, task, cue } = t
    const prior = b.active,
      start = round === 1 ? 0 : b.versions.length
    // Explicit operator intervention is confined to the separate audit demonstration.
    if (audit && round === 6) retire(b, round, ['operator'])
    if (audit && round === 7) restore(b, b.versions.findLast((v) => v.action === 'learn').id, round)
    if (t.rumor) {
      let parent = observe(b, round, 'rumor', t.rumor)
      const path = ['b', 'a', 'c', 'a', 'b', 'a', 'c', 'a', 'b', 'a', 'c', 'a', 'b', 'a']
      for (let i = 1; i < path.length; i++) parent = relay(b, path[i - 1], path[i], parent)
    }
    let roots = assess(b, round, arm === 'naive')
    const beforeConfidence = b.confidence
    const canCheck = left >= price && ['adaptive', 'naive'].includes(arm)
    let reading = null
    async function ask(stage) {
      const allowed = ['choose', 'wait', 'pass']
      if (stage === 'select' && canCheck) allowed.push('check')
      const context = {
        stage,
        task,
        round,
        remainingRounds: rounds - round,
        cue,
        confidence: b.confidence,
        active: b.active,
        conflict: b.conflict,
        roots,
        chain: b.chain,
        creditsLeft: left,
        price,
        seconds,
        reading,
        canCheck: allowed.includes('check'),
        allowed,
      }
      if (calls >= settings.maxCalls) throw Error('决策次数超限')
      calls++
      const d = await decide(structuredClone(context))
      if (
        !allowed.includes(d?.action) ||
        (d.action === 'choose' ? !['L', 'R'].includes(d.choice) : d.choice !== undefined) ||
        typeof d.reason !== 'string' ||
        [...d.reason].length > 120
      )
        throw Error('非法复核决策')
      return d
    }
    const first =
      arm === 'fixed' && [4, 8].includes(round)
        ? { action: 'check', reason: '固定周期，每四题一次' }
        : await ask('select')
    const check = first.action === 'check'
    let final = first
    if (check) {
      if (left < price) throw Error('复核额度不足')
      left -= price
      time += seconds
      reading = t.sensor
      observe(b, round, 'probe', reading)
      roots = assess(b, round, arm === 'naive')
      final = await ask('answer')
    }
    time++
    const choice = final.action === 'choose' ? final.choice : null
    const versions = b.versions.slice(start)
    const row = {
      round,
      task,
      cue,
      action: first.action,
      reason: first.reason,
      final: final.action,
      finalReason: final.reason,
      reading,
      choice,
      truth: t.truth,
      correct: choice === t.truth,
      credits: check ? price : 0,
      seconds: check ? seconds : 0,
      afterTime: time,
      beforeConfidence,
      confidence: b.confidence,
      prior,
      active: b.active,
      retired: versions.find((v) => v.action === 'retire')?.value ?? null,
      conflict: b.conflict,
      roots,
      chain: [...b.chain],
      versions,
    }
    rows.push(row)
    onRow(structuredClone(row))
  }
  return { arm, scene, episode, change, calls, rows }
}
