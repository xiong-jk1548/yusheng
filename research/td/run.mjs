import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  ids,
  createEnv,
  beginCycle,
  currentObs,
  stepDraws,
  helpBonus,
  stepEnv,
} from './env.mjs'
import { arms, createAgent } from './models.mjs'

const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
const weatherCode = { heat: 0, rain: 1, mild: 2 }

export const envConfigs = {
  coupled: { weatherShift: true, polarityFlip: true },
  flipOnly: { weatherShift: false, polarityFlip: true },
  shiftOnly: { weatherShift: true, polarityFlip: false },
}

export function runWorld(envName, seed, arm, cycles = 600) {
  const cfg = envConfigs[envName]
  if (!cfg) throw Error('Unknown env: ' + envName)
  const env = createEnv({ seed, ...cfg })
  const agents = byId(() => createAgent(arm))
  const warmupTO = arm === 'TO' ? agents : byId(() => createAgent('TO'))
  const rounds = []

  for (let c = 1; c <= cycles; c++) {
    if (c > 1) beginCycle(env)
    else beginCycle(env)
    const block = Math.floor((c - 1) / 100) % 2
    const polarity = cfg.polarityFlip && block ? -1 : 1
    let waitCount = 0
    let workCount = 0
    let dangerOpp = 0
    let dangerWait = 0
    let safeOpp = 0
    let safeRuin = 0

    for (let s = 0; s < 6; s++) {
      const obs = currentObs(env)
      const [r0, r1, r2] = stepDraws(env, obs.step)
      const activeAgent = c <= 50 ? warmupTO[obs.id] : agents[obs.id]
      const explore = r0 < activeAgent.eps(obs)
      const bonus = helpBonus(env, obs.id, obs.offerFrom)
      const action = explore
        ? obs.choices[Math.floor(r1 * obs.choices.length)]
        : activeAgent.chooseAction(obs, bonus, r1, polarity)

      if (!explore && !obs.offerFrom) {
        if (obs.moisture <= 1 || obs.moisture === 4 || !obs.tended) {
          dangerOpp++
          if (action === 'wait') dangerWait++
        } else if (obs.step >= 4 && obs.tended && (obs.moisture === 2 || obs.moisture === 3)) {
          safeOpp++
          if (
            (obs.moisture === 3 && (action === 'water' || action === 'ask-water')) ||
            (obs.moisture === 2 && (action === 'drain' || action === 'ask-drain'))
          ) {
            safeRuin++
          }
        }
      }

      const row = stepEnv(env, action, undefined, explore, r2)
      if (action === 'wait') waitCount++
      if (row.job) workCount++
    }

    const rSum = env.steps.reduce((acc, r) => acc + r.r_step, 0)
    assert(
      Math.abs(rSum - env.last.net / 16) < 1e-12,
      `Reward conservation failed: ${envName} ${seed} ${arm} c=${c}`,
    )

    const bloom = Number(env.last.bloom)
    const totalCost = env.last.spent
    const stepsById = byId(() => [])
    for (const row of env.steps) stepsById[row.id].push(row)
    for (const id of ids) {
      if (arm !== 'TO') warmupTO[id].updateCycle(stepsById[id], bloom, totalCost, env.steps)
      agents[id].updateCycle(stepsById[id], bloom, totalCost, env.steps)
    }

    rounds.push([
      weatherCode[env.weather],
      env.initial,
      env.delta,
      bloom,
      env.last.net,
      waitCount,
      workCount,
      dangerOpp,
      dangerWait,
      safeOpp,
      safeRuin,
    ])
  }

  let maxAbsWeight = 0
  let clamped = false
  for (const id of ids) {
    maxAbsWeight = Math.max(maxAbsWeight, agents[id].state.maxAbsWeight)
    if (agents[id].state.clamped) clamped = true
  }
  assert.equal(env.turns, cycles * 6)
  assert.equal(env.calls, 0)
  assert.equal(clamped, false, `Weight clamp triggered in ${envName} seed=${seed} arm=${arm}`)

  const preheatHash = createHash('sha256')
    .update(JSON.stringify(rounds.slice(0, 50)))
    .digest('hex')
    .slice(0, 16)

  return {
    env: envName,
    seed,
    arm,
    rounds,
    meta: {
      maxAbsWeight: Math.round(maxAbsWeight * 1e6) / 1e6,
      clamped,
      turns: env.turns,
      calls: env.calls,
      preheatHash,
    },
  }
}

if (process.argv[2] === 'study' || process.argv[2] === 'verify') {
  const mode = process.argv[2]
  const t0 = Date.now()
  const records = []

  for (const envName of Object.keys(envConfigs)) {
    for (let seed = 9601; seed <= 9620; seed++) {
      let base = null
      for (const arm of arms) {
        const rec = runWorld(envName, seed, arm, 600)
        if (!base) {
          base = rec.rounds
        } else {
          assert.deepEqual(
            rec.rounds.slice(0, 50),
            base.slice(0, 50),
            `Preheat mismatch: ${envName} ${seed} ${arm}`,
          )
          for (let i = 0; i < 600; i++) {
            assert.deepEqual(
              rec.rounds[i].slice(0, 3),
              base[i].slice(0, 3),
              `Exogenous mismatch: ${envName} ${seed} ${arm} c=${i + 1}`,
            )
          }
        }
        records.push(rec)
      }
    }
  }

  const outUrl = new URL('../../results/td/records.json', import.meta.url)
  const text = '[\n' + records.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
  if (mode === 'study') {
    mkdirSync(new URL('../../results/td/', import.meta.url), { recursive: true })
    writeFileSync(outUrl, text, { flag: 'wx' })
  } else {
    assert.ok(readFileSync(outUrl, 'utf8') === text, 'records.json replay mismatch')
  }
  console.log(`td ${mode} ${records.length} worlds in ${Date.now() - t0}ms`)
}
