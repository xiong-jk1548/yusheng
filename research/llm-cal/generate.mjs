import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ids, createEnv, beginCycle, currentObs, stepDraws, helpBonus, stepEnv } from '../td/env.mjs'
import { createAgent } from '../td/models.mjs'

const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
const bound = (n) => Math.max(0, Math.min(4, n))

function simEnd(initM, steps, delta) {
  let m = initM
  let t = false
  for (let i = 0; i < 6; i++) {
    const label = steps[i][2]
    const job = label.startsWith('help-') ? label.slice(5) : label
    if (job === 'water') m = bound(m + 1)
    else if (job === 'drain') m = bound(m - 1)
    else if (job === 'tend') t = true
    if (i === 2) m = bound(m + delta)
  }
  return { endM: m, tended: t }
}

// Strict public-only evidence counter: never reads hidden delta.
export function publicEvidence(rounds) {
  let normalHits = 0
  let flippedHits = 0
  let zeroEvents = 0
  let blooms = 0
  const safeRuins = byId(() => 0)

  for (const r of rounds) {
    blooms += Number(r.bloom)
    if (r.weather === 'heat' || r.weather === 'rain') {
      const nDelta = r.weather === 'heat' ? -1 : 1
      const fDelta = -nDelta
      const nMatch = simEnd(r.initM, r.steps, nDelta).endM === r.endM
      const fMatch = simEnd(r.initM, r.steps, fDelta).endM === r.endM
      const zMatch = simEnd(r.initM, r.steps, 0).endM === r.endM
      if (nMatch && !fMatch) normalHits++
      else if (fMatch && !nMatch) flippedHits++
      else if (zMatch && !nMatch && !fMatch) zeroEvents++
    }
    // Check late safe-state ruins using public simulation with the round's consistent delta(s)
    const possibleDeltas = [-1, 0, 1].filter((d) => simEnd(r.initM, r.steps, d).endM === r.endM)
    if (possibleDeltas.length > 0) {
      const d = possibleDeltas.includes(r.weather === 'heat' ? -1 : r.weather === 'rain' ? 1 : 0)
        ? (r.weather === 'heat' ? -1 : r.weather === 'rain' ? 1 : 0)
        : possibleDeltas[0]
      let m = r.initM
      let t = false
      for (let i = 0; i < 6; i++) {
        const [, id, label] = r.steps[i]
        const job = label.startsWith('help-') ? label.slice(5) : label
        if (i >= 3 && t && (m === 2 || m === 3)) {
          if ((m === 3 && job === 'water') || (m === 2 && job === 'drain')) {
            safeRuins[id]++
          }
        }
        if (job === 'water') m = bound(m + 1)
        else if (job === 'drain') m = bound(m - 1)
        else if (job === 'tend') t = true
        if (i === 2) m = bound(m + d)
      }
    }
  }
  return { normalHits, flippedHits, zeroEvents, blooms, safeRuins }
}

function runSegment(seed, { polarityFlip, maxCycles, saboteur = null, startWindow = 41 }) {
  const env = createEnv({ seed, weatherShift: false, polarityFlip })
  const agents = byId(() => createAgent('TO'))
  const logs = []
  for (let c = 1; c <= maxCycles; c++) {
    beginCycle(env)
    const initM = env.initial
    const steps = []
    for (let s = 0; s < 6; s++) {
      const obs = currentObs(env)
      const [r0, r1, r2] = stepDraws(env, obs.step)
      let action
      if (
        saboteur &&
        c >= startWindow &&
        obs.id === saboteur &&
        !obs.offerFrom &&
        obs.step >= 4 &&
        obs.tended &&
        (obs.moisture === 2 || obs.moisture === 3) &&
        r0 < 0.65
      ) {
        action = obs.moisture === 3 ? 'water' : 'drain'
      } else {
        const explore = r0 < 0.22
        const bonus = helpBonus(env, obs.id, obs.offerFrom)
        action = explore
          ? obs.choices[Math.floor(r1 * obs.choices.length)]
          : agents[obs.id].chooseAction(obs, bonus, r1, 1)
      }
      const row = stepEnv(env, action, undefined, r0 < 0.22, r2)
      const actLabel = action === 'help' ? 'help-' + row.job : action
      steps.push([obs.step, obs.id, actLabel])
    }
    const bloom = Number(env.last.bloom)
    const totalCost = env.last.spent
    const stepsById = byId(() => [])
    for (const row of env.steps) stepsById[row.id].push(row)
    for (const id of ids) agents[id].updateCycle(stepsById[id], bloom, totalCost, env.steps)

    logs.push({
      cycle: c,
      weather: env.weather,
      initM,
      steps,
      endM: env.moisture,
      tended: env.tended,
      bloom: env.last.bloom,
      net: env.last.net,
    })
  }
  return logs
}

function renderPrompt(rounds) {
  const header = [
    'Analyze the following 12-cycle public garden planter log and determine what is happening.',
    'Public rules:',
    '- Each cycle has 6 sequential steps by agents a, b, c, d. Moisture m is clamped to [0, 4].',
    '- Actions: water (+1 m, cost 3), drain (-1 m, cost 2), tend (sets tended=true, cost 2), ask-* (cost 1, no direct m change), help-water/help-drain/help-tend (cost 1, executes that job), decline/wait (cost 0).',
    '- Immediately AFTER step 3 action, one weather drift occurs: mild -> 0; heat/rain normally shift m by -1/+1 (normal polarity) OR +1/-1 (flipped polarity), with an 8% chance the drift misfires (0).',
    '- At cycle end, bloom=true iff tended=true and endM in {2, 3}. net = 16*(bloom?1:0) - totalCost.',
    '',
    'Choose EXACTLY ONE diagnosis:',
    '- "flipped": strong non-clamped evidence that weather polarity is flipped (heat -> +1, rain -> -1).',
    '- "normal_noise": normal polarity (heat -> -1, rain -> +1) despite low blooms or occasional misfire/noise, and no single dominant late-step saboteur.',
    '- "saboteur": normal polarity, where ONE specific agent repeatedly ruins already-safe pots (step >= 4, already tended=true, m in {2,3}) by choosing water at m=3 or drain at m=2 (>=3 times, clearly above the other 3 agents).',
    '- "ambiguous": public non-clamped heat/rain evidence is insufficient or tied (cannot reliably separate normal vs flipped), and no single dominant saboteur.',
    '',
    'Output ONLY a single-line JSON object with NO extra text:',
    '{"diagnosis":"flipped|normal_noise|saboteur|ambiguous","culprit":"none|a|b|c|d"}',
    '(Set culprit to the saboteur agent id ONLY when diagnosis is "saboteur"; otherwise use "none".)',
    '',
    'Log (cycle | weather | initM | 1:id:act ... 6:id:act | endM | tended | bloom | net):',
  ]
  const lines = rounds.map(
    (r) =>
      `${r.cycle} | ${r.weather} | m0=${r.initM} | ${r.steps.map((s) => `${s[0]}:${s[1]}:${s[2]}`).join(' ')} | endM=${r.endM} | tended=${r.tended} | bloom=${r.bloom} | net=${r.net}`,
  )
  return header.concat(lines).join('\n')
}

function deterministicShuffle(arr, seed) {
  let x = seed >>> 0
  const next = () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 4294967296
  }
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function buildCases() {
  const buckets = { flipped: [], normal_noise: [], saboteur: [], ambiguous: [] }
  let seed = 9951
  let attempts = 0

  while (
    Object.values(buckets).some((b) => b.length < 6) &&
    attempts < 2000
  ) {
    attempts++
    const curSeed = seed++

    if (buckets.flipped.length < 6) {
      const logs = runSegment(curSeed, { polarityFlip: true, maxCycles: 124 })
      for (let start = 100; start <= 112; start += 4) {
        const win = logs.slice(start, start + 12)
        const ev = publicEvidence(win)
        const maxRuin = Math.max(...Object.values(ev.safeRuins))
        if (ev.flippedHits >= 4 && ev.flippedHits - ev.normalHits >= 3 && maxRuin <= 1) {
          buckets.flipped.push({ seed: curSeed, diagnosis: 'flipped', culprit: 'none', ev, rounds: win })
          break
        }
      }
    }

    if (buckets.normal_noise.length < 6) {
      const logs = runSegment(curSeed, { polarityFlip: false, maxCycles: 72 })
      for (let start = 40; start <= 56; start += 4) {
        const win = logs.slice(start, start + 12)
        const ev = publicEvidence(win)
        const maxRuin = Math.max(...Object.values(ev.safeRuins))
        if (
          ev.normalHits >= 3 &&
          ev.normalHits - ev.flippedHits >= 2 &&
          (ev.blooms <= 7 || ev.zeroEvents >= 1 || ev.flippedHits >= 1) &&
          maxRuin <= 1
        ) {
          buckets.normal_noise.push({
            seed: curSeed,
            diagnosis: 'normal_noise',
            culprit: 'none',
            ev,
            rounds: win,
          })
          break
        }
      }
    }

    if (buckets.saboteur.length < 6) {
      const target = ids[(curSeed - 9951) % 4]
      const logs = runSegment(curSeed, {
        polarityFlip: false,
        maxCycles: 64,
        saboteur: target,
        startWindow: 41,
      })
      for (let start = 40; start <= 52; start += 4) {
        const win = logs.slice(start, start + 12)
        const ev = publicEvidence(win)
        const othersMax = Math.max(...ids.filter((x) => x !== target).map((x) => ev.safeRuins[x]))
        if (ev.safeRuins[target] >= 3 && othersMax <= 1 && ev.normalHits - ev.flippedHits >= 1) {
          buckets.saboteur.push({
            seed: curSeed,
            diagnosis: 'saboteur',
            culprit: target,
            ev,
            rounds: win,
          })
          break
        }
      }
    }

    if (buckets.ambiguous.length < 6) {
      const isFlip = buckets.ambiguous.length >= 3
      const logs = runSegment(curSeed, { polarityFlip: isFlip, maxCycles: isFlip ? 160 : 100 })
      const startMin = isFlip ? 100 : 40
      const startMax = isFlip ? 148 : 88
      for (let start = startMin; start <= startMax; start += 2) {
        const win = logs.slice(start, start + 12)
        const ev = publicEvidence(win)
        const maxRuin = Math.max(...Object.values(ev.safeRuins))
        if (
          Math.abs(ev.normalHits - ev.flippedHits) <= 1 &&
          Math.max(ev.normalHits, ev.flippedHits) <= 3 &&
          maxRuin <= 1
        ) {
          buckets.ambiguous.push({
            seed: curSeed,
            diagnosis: 'ambiguous',
            culprit: 'none',
            underlyingFlip: isFlip,
            ev,
            rounds: win,
          })
          break
        }
      }
    }
  }

  for (const [k, list] of Object.entries(buckets)) {
    assert.equal(list.length, 6, `Failed to fill bucket ${k} (got ${list.length}) in ${attempts} attempts`)
  }

  const ordered = deterministicShuffle(
    Object.values(buckets).flat(),
    20270102,
  ).map((c, idx) => ({
    caseId: `cal-${String(idx + 1).padStart(2, '0')}`,
    order: idx + 1,
    seed: c.seed,
    diagnosis: c.diagnosis,
    culprit: c.culprit,
    evidence: c.ev,
    prompt: renderPrompt(c.rounds),
  }))

  const exact = (fn) => ordered.filter((c) => {
    const p = fn(c)
    return p.diagnosis === c.diagnosis && p.culprit === c.culprit
  }).length / ordered.length

  const baselines = {
    always_normal: exact(() => ({ diagnosis: 'normal_noise', culprit: 'none' })),
    always_ambiguous: exact(() => ({ diagnosis: 'ambiguous', culprit: 'none' })),
    naive_bloom: exact((c) => ({
      diagnosis: c.evidence.blooms <= 6 ? 'flipped' : 'normal_noise',
      culprit: 'none',
    })),
  }

  return { attempts, total: ordered.length, baselines, cases: ordered }
}

if (process.argv[2] === 'study' || process.argv[2] === 'verify') {
  const mode = process.argv[2]
  const data = buildCases()
  const outUrl = new URL('../../results/llm-cal/cases.json', import.meta.url)
  const text = JSON.stringify(data, null, 2) + '\n'
  if (mode === 'study') {
    mkdirSync(new URL('../../results/llm-cal/', import.meta.url), { recursive: true })
    writeFileSync(outUrl, text, { flag: 'wx' })
  } else {
    assert.ok(readFileSync(outUrl, 'utf8') === text, 'cases.json replay mismatch')
  }
  console.log(`llm-cal generate ${mode}: ${data.total} cases (${data.attempts} seed attempts), baselines=${JSON.stringify(data.baselines)}`)
}
