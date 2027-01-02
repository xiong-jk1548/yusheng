export const arms = [
  'TO',
  'LO',
  'L_adv_MC',
  'T_TD',
  'T_TD_step',
  'Adv_TD',
  'Adv_TDL',
  'Adv_TD_decay',
  'T_TD_decay',
  'Heur_22',
  'Heur_0',
]

const round4 = (x) => Math.round(x * 10000) / 10000
const round6 = (x) => Math.round(x * 1e6) / 1e6
const bound = (n) => Math.max(0, Math.min(4, n))

export function phiV(obs, withStep) {
  const s = obs.moisture
  const t = Number(obs.tended)
  const p = obs.phase
  const j = obs.offerJob
  const feats = ['v:0', 'v:st:' + s + t, 'v:sp:' + s + p, 'v:tp:' + t + p]
  if (withStep) {
    const half = obs.step <= 3 ? 'e' : 'l'
    feats.push('v:step:' + obs.step, 'v:sth:' + s + t + half)
  }
  if (j !== 'free') feats.push('v:j:' + j)
  return feats
}

export function phiA(obs, action, withStep) {
  const s = obs.moisture
  const t = Number(obs.tended)
  const p = obs.phase
  const j = obs.offerJob
  const act = action === 'help' ? 'help-' + j : action
  const feats = [act + ':st:' + s + t, act + ':sp:' + s + p]
  if (withStep) {
    const half = obs.step <= 3 ? 'e' : 'l'
    feats.push(act + ':sth:' + s + t + half)
    if (obs.step === 6) feats.push(act + ':last:' + s + t)
  }
  return feats
}

function linearKeys(context, action) {
  const [, s, t, p, j] = context.split('-')
  return [action, action + ':s' + s, action + ':p' + p, action + ':t' + t, action + ':j' + j]
}

function tableKeys(context, action, withStep, step) {
  const exact = withStep ? action + '|' + context + '|n' + step : action + '|' + context
  const coarse = action + '|' + context.slice(0, 7)
  return [exact, coarse]
}

function bucket(obs) {
  return 'pot-' + obs.moisture + '-' + Number(obs.tended) + '-' + (obs.step <= 3 ? 'e' : 'l')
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

function sumMap(map, keys) {
  let total = 0
  for (const k of keys) total += map.get(k) ?? 0
  return total
}

export function createAgent(arm) {
  if (!arms.includes(arm)) throw Error('Unknown arm: ' + arm)
  const isHeur = arm.startsWith('Heur_')
  const isDecay = arm.endsWith('_decay')
  const isAdv = arm === 'L_adv_MC' || arm.startsWith('Adv_')
  const isTableTD = arm === 'T_TD' || arm === 'T_TD_step' || arm === 'T_TD_decay'
  const withStep = arm === 'T_TD_step' || arm === 'T_TD_decay' || arm.startsWith('Adv_')
  const bank = new Map()
  const wV = new Map()
  const wA = new Map()
  const counts = new Map()
  const state = { maxAbsWeight: 0, clamped: false }

  function eps(obs) {
    if (arm === 'Heur_0') return 0
    if (!isDecay) return 0.22
    const c = counts.get(bucket(obs)) ?? 0
    return Math.max(0.04, 0.22 / Math.sqrt(1 + c / 8))
  }

  function predict(obs, action) {
    if (arm === 'TO') {
      const cell = bank.get(action + obs.context)
      const common = bank.get(action + obs.context.slice(0, 7)) ?? 0
      return cell === undefined ? common : 0.65 * cell + 0.35 * common
    }
    if (arm === 'LO') return sumMap(bank, linearKeys(obs.context, action))
    if (isTableTD) {
      const [exact, coarse] = tableKeys(obs.context, action, withStep, obs.step)
      const cell = bank.get(exact)
      const common = bank.get(coarse) ?? 0
      return cell === undefined ? common : 0.65 * cell + 0.35 * common
    }
    if (isAdv) return sumMap(wV, phiV(obs, withStep)) + sumMap(wA, phiA(obs, action, withStep))
    return 0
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

  function chooseAction(obs, bonus, r1, polarity) {
    if (isHeur) {
      const expDelta =
        obs.step <= 3 ? (obs.phase === 'heat' ? -polarity : obs.phase === 'rain' ? polarity : 0) : 0
      const proj = bound(obs.moisture + expDelta)
      const needWater = proj < 2
      const needDrain = proj > 3
      const needTend = !obs.tended
      if (obs.offerFrom) {
        const j = obs.offerJob
        if ((j === 'water' && needWater) || (j === 'drain' && needDrain) || (j === 'tend' && needTend)) {
          return 'help'
        }
        return 'decline'
      }
      if (needWater && obs.choices.includes('water')) return 'water'
      if (needDrain && obs.choices.includes('drain')) return 'drain'
      if (needTend && obs.choices.includes('tend')) return 'tend'
      return 'wait'
    }
    const useRound4 = arm === 'TO' || arm === 'LO'
    const scores = obs.choices.map((m) => {
      const raw = predict(obs, m) + (m === 'help' ? bonus : 0)
      return useRound4 ? round4(raw) : round6(raw)
    })
    const maxScore = Math.max(...scores)
    const pool = obs.choices.filter((_, i) => scores[i] === maxScore)
    return pool[Math.floor(r1 * pool.length)]
  }

  // Batch-compute targets before mutating weights to remove intra-cycle ordering bias.
  function updateCycle(mySteps, bloom, totalCost, allSteps) {
    if (isHeur || mySteps.length === 0) return
    const y = Number(bloom)
    const gTotal = y - totalCost / 16
    const targets = mySteps.map((row) => {
      if (arm === 'TO' || arm === 'LO') return round4(y - 0.45 - row.cost * 0.06)
      if (arm === 'L_adv_MC') return gTotal
      const nextVal = row.nextObs ? expectedValue(row.nextObs) : 0
      const tdTarget = row.r_step + nextVal
      if (arm === 'Adv_TDL') {
        let gRem = 0
        for (const s of allSteps) if (s.step >= row.step) gRem += s.r_step
        return 0.5 * tdTarget + 0.5 * gRem
      }
      return tdTarget
    })

    for (let i = 0; i < mySteps.length; i++) {
      const row = mySteps[i]
      const target = targets[i]
      if (isDecay) {
        const b = bucket(row.obs)
        counts.set(b, (counts.get(b) ?? 0) + 1)
      }
      if (arm === 'TO') {
        const kExact = row.action + row.context
        const kCoarse = row.action + row.context.slice(0, 7)
        const vExact = bank.get(kExact) ?? 0
        const vCoarse = bank.get(kCoarse) ?? 0
        bank.set(kCoarse, round4(vCoarse + 0.16 * (target - vCoarse)))
        bank.set(kExact, round4(vExact + 0.28 * (target - vExact)))
      } else if (arm === 'LO') {
        const keys = linearKeys(row.context, row.action)
        const pred = sumMap(bank, keys)
        const d = 0.036 * (target - pred)
        for (const f of keys) bank.set(f, round4((bank.get(f) ?? 0) + d))
      } else if (isTableTD) {
        const [exact, coarse] = tableKeys(row.context, row.action, withStep, row.obs.step)
        const vExact = bank.get(exact) ?? 0
        const vCoarse = bank.get(coarse) ?? 0
        bank.set(coarse, guardWeight(state, vCoarse + 0.16 * (target - vCoarse)))
        bank.set(exact, guardWeight(state, vExact + 0.28 * (target - vExact)))
      } else if (isAdv) {
        const fv = phiV(row.obs, withStep)
        const fa = phiA(row.obs, row.action, withStep)
        const vPred = sumMap(wV, fv)
        const aPred = sumMap(wA, fa)
        const qPred = vPred + aPred
        const dv = (0.2 / fv.length) * (target - vPred)
        const da = (0.2 / fa.length) * (target - qPred)
        for (const f of fv) wV.set(f, guardWeight(state, (wV.get(f) ?? 0) + dv))
        for (const f of fa) wA.set(f, guardWeight(state, (wA.get(f) ?? 0) + da))
      }
    }
  }

  return { arm, eps, predict, expectedValue, chooseAction, updateCycle, state }
}
