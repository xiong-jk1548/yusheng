import { createAgent as createTdAgent, phiV } from '../td/models.mjs'

export const arms = [
  'TO',
  'Adv_TDL',
  'Adv_TD_decay',
  'Adv_TDL_decay',
  'Adv_TDL_safe',
  'Adv_TDL_safe_decay',
  'Heur_22',
  'Heur_0',
]

const round6 = (x) => Math.round(x * 1e6) / 1e6

export function phiASafe(obs, action, safeMode) {
  const s = obs.moisture
  const t = Number(obs.tended)
  const p = obs.phase
  const j = obs.offerJob
  const act = action === 'help' ? 'help-' + j : action
  const half = obs.step <= 3 ? 'e' : 'l'
  const feats = [act + ':st:' + s + t]
  if (!safeMode || obs.step <= 3) feats.push(act + ':sp:' + s + p)
  feats.push(act + ':sth:' + s + t + half)
  if (obs.step === 6) feats.push(act + ':last:' + s + t)
  return feats
}

function bucket(obs) {
  return 'pot-' + obs.moisture + '-' + Number(obs.tended) + '-' + (obs.step <= 3 ? 'e' : 'l')
}

function sumMap(map, keys) {
  let total = 0
  for (const k of keys) total += map.get(k) ?? 0
  return total
}

function guardWeight(state, raw) {
  if (!Number.isFinite(raw)) throw Error('Non-finite weight detected')
  let v = round6(raw)
  if (Math.abs(v) > state.maxAbsWeight) state.maxAbsWeight = Math.abs(v)
  if (v > 4 || v < -4) {
    state.clamped = true
    v = Math.max(-4, Math.min(4, v))
  }
  return v
}

export function createAgent(arm) {
  if (!arms.includes(arm)) throw Error('Unknown td2 arm: ' + arm)
  if (['TO', 'Adv_TDL', 'Adv_TD_decay', 'Heur_22', 'Heur_0'].includes(arm)) {
    return createTdAgent(arm)
  }

  const isDecay = arm.endsWith('_decay')
  const safeMode = arm.includes('_safe')
  const wV = new Map()
  const wA = new Map()
  const counts = new Map()
  const state = { maxAbsWeight: 0, clamped: false }

  function eps(obs) {
    if (!isDecay) return 0.22
    const c = counts.get(bucket(obs)) ?? 0
    return Math.max(0.04, 0.22 / Math.sqrt(1 + c / 8))
  }

  function predict(obs, action) {
    return sumMap(wV, phiV(obs, true)) + sumMap(wA, phiASafe(obs, action, safeMode))
  }

  function expectedValue(obs) {
    if (!obs) return 0
    const e = eps(obs)
    let sum = 0
    let max = -Infinity
    for (const m of obs.choices) {
      const q = predict(obs, m)
      sum += q
      if (q > max) max = q
    }
    return e * (sum / obs.choices.length) + (1 - e) * max
  }

  function chooseAction(obs, bonus, r1) {
    const scores = obs.choices.map((m) => round6(predict(obs, m) + (m === 'help' ? bonus : 0)))
    const maxScore = Math.max(...scores)
    const pool = obs.choices.filter((_, i) => scores[i] === maxScore)
    return pool[Math.floor(r1 * pool.length)]
  }

  function updateCycle(mySteps, _bloom, _totalCost, allSteps) {
    if (mySteps.length === 0) return
    const targets = mySteps.map((row) => {
      const nextVal = row.nextObs ? expectedValue(row.nextObs) : 0
      const tdTarget = row.r_step + nextVal
      let gRem = 0
      for (const s of allSteps) if (s.step >= row.step) gRem += s.r_step
      return 0.5 * tdTarget + 0.5 * gRem
    })

    for (let i = 0; i < mySteps.length; i++) {
      const row = mySteps[i]
      const target = targets[i]
      if (isDecay) {
        const b = bucket(row.obs)
        counts.set(b, (counts.get(b) ?? 0) + 1)
      }
      const fv = phiV(row.obs, true)
      const fa = phiASafe(row.obs, row.action, safeMode)
      const vPred = sumMap(wV, fv)
      const aPred = sumMap(wA, fa)
      const qPred = vPred + aPred
      const dv = (0.2 / fv.length) * (target - vPred)
      const da = (0.2 / fa.length) * (target - qPred)
      for (const f of fv) wV.set(f, guardWeight(state, (wV.get(f) ?? 0) + dv))
      for (const f of fa) wA.set(f, guardWeight(state, (wA.get(f) ?? 0) + da))
    }
  }

  return { arm, eps, predict, expectedValue, chooseAction, updateCycle, state }
}
