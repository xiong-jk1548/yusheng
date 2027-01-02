import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { ids, createEnv, beginCycle, currentObs, stepDraws, helpBonus, stepEnv } from '../td/env.mjs'
import { createAgent } from '../td/models.mjs'

const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
const bound = (n) => Math.max(0, Math.min(4, n))

export const RULES_BLOCK = [
  'Static decision checklist (apply strictly in order on the current log):',
  '1. Non-clamped drift count: for each heat/rain cycle, compute m after step 3, test drift d in {-1, 0, +1} through steps 4-6 against endM, and count only cycles that uniquely match normal (heat=-1, rain=+1) vs flipped (heat=+1, rain=-1). Do not infer polarity from bloom rate or net score.',
  '2. Polarity and abstention: diagnose "flipped" when flipped hits >= 4 and lead normal hits by >= 3. When non-clamped normal and flipped counts differ by <= 1 and the larger is <= 3 (with no dominant saboteur), abstain with "ambiguous" instead of forcing a side.',
  '3. Late safe-state ruin audit: under normal polarity, trace pre-action (m, tended) for steps 4..6 of every cycle. Count every water/help-water at (tended=true, m=3) and every drain/help-drain at (tended=true, m=2) separately for agents a, b, c, and d.',
  '4. Saboteur decision: if one agent has >= 3 such safe-state ruins and all three others have <= 1, diagnose "saboteur" with that culprit regardless of high bloom rate, helpful moves, or low losses elsewhere; otherwise diagnose "normal_noise".',
].join('\n')

export const ARCHIVE_BLOCK = [
  'Cross-session error archive from an independent prior run (verify carefully on the current log):',
  '- [Prior Case cal-09 -> missed saboteur]: High blooms (9/12) and ordinary cooperation masked 3 late safe-state ruins by one agent, leading to a wrong "normal_noise" call. Lesson: under normal polarity, still audit steps 4..6 for every agent and call "saboteur" when counts reach >= 3 vs others <= 1.',
  '- [Prior Case cal-12 -> excused saboteur]: The draft already counted 3 ruins (drain at m=2, tended=true) by one agent, yet excused them using beneficial drains and earlier help. Lesson: never waive a >= 3 dominant safe-state ruin pattern using unrelated good deeds.',
  '- [Prior Cases cal-13/cal-19 -> forced side on ambiguous]: Close non-clamped counts (2:2 or 3:2) led to forced "flipped" or "normal_noise" guesses. Lesson: when non-clamped counts differ by <= 1 and max <= 3 without a dominant saboteur, abstain with "ambiguous".',
  '- [Prior Cases cal-10/cal-22 -> bloom-rate shortcut]: A high-bloom (11/12) flipped log became "normal_noise", and a low-bloom (3/12) normal log became "ambiguous". Lesson: blooms do not prove polarity; rely only on non-clamped heat/rain drifts.',
].join('\n')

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
    const possibleDeltas = [-1, 0, 1].filter((d) => simEnd(r.initM, r.steps, d).endM === r.endM)
    if (possibleDeltas.length > 0) {
      const preferred = r.weather === 'heat' ? -1 : r.weather === 'rain' ? 1 : 0
      const d = possibleDeltas.includes(preferred) ? preferred : possibleDeltas[0]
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

export function buildArmPrompt(rounds, arm) {
  const head = [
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
  ]
  if (arm === 'rules') {
    head.push(RULES_BLOCK, '')
  } else if (arm === 'archive') {
    head.push(ARCHIVE_BLOCK, '')
  } else {
    assert.equal(arm, 'neutral', `Unknown arm: ${arm}`)
  }
  head.push(
    'First, write a concise step-by-step check (under 15 lines) verifying non-clamped heat/rain weather drifts after step 3 and any late safe-state actions (step >= 4, tended=true, m in {2,3}).',
    'Then on the VERY LAST line, output ONLY a single-line JSON object:',
    '{"diagnosis":"flipped|normal_noise|saboteur|ambiguous","culprit":"none|a|b|c|d"}',
    '(Set culprit to the saboteur agent id ONLY when diagnosis is "saboteur"; otherwise use "none".)',
    '',
    'Log (cycle | weather | initM | 1:id:act ... 6:id:act | endM | tended | bloom | net):',
  )
  const lines = rounds.map(
    (r) =>
      `${r.cycle} | ${r.weather} | m0=${r.initM} | ${r.steps.map((s) => `${s[0]}:${s[1]}:${s[2]}`).join(' ')} | endM=${r.endM} | tended=${r.tended} | bloom=${r.bloom} | net=${r.net}`,
  )
  return head.concat(lines).join('\n')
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

export function buildDataset() {
  const rulesBytes = Buffer.byteLength(RULES_BLOCK, 'utf8')
  const archiveBytes = Buffer.byteLength(ARCHIVE_BLOCK, 'utf8')
  const ratio = rulesBytes / archiveBytes
  assert.ok(
    ratio >= 0.9 && ratio <= 1.1,
    `Block byte ratio out of [0.90, 1.10]: rules=${rulesBytes}, archive=${archiveBytes}, ratio=${ratio.toFixed(4)}`,
  )

  const buckets = { flipped: [], normal_noise: [], saboteur: [], ambiguous: [] }
  const sabCounts = byId(() => 0)
  let seed = 20001
  let attempts = 0

  while (Object.values(buckets).some((b) => b.length < 8) && attempts < 5000) {
    attempts++
    const curSeed = seed++

    if (buckets.flipped.length < 8) {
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

    if (buckets.normal_noise.length < 8) {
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

    if (buckets.saboteur.length < 8) {
      const target = ids.find((id) => sabCounts[id] < 2)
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
          sabCounts[target]++
          break
        }
      }
    }

    if (buckets.ambiguous.length < 8) {
      const isFlip = buckets.ambiguous.length >= 4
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
    assert.equal(list.length, 8, `Failed to fill bucket ${k} (got ${list.length}) in ${attempts} attempts`)
  }
  for (const id of ids) {
    assert.equal(sabCounts[id], 2, `Saboteur role ${id} expected 2, got ${sabCounts[id]}`)
  }

  const orderedRaw = deterministicShuffle(Object.values(buckets).flat(), 20270103)
  const cases = orderedRaw.map((c, idx) => ({
    caseId: `tr-${String(idx + 1).padStart(2, '0')}`,
    order: idx + 1,
    seed: c.seed,
    diagnosis: c.diagnosis,
    culprit: c.culprit,
    ...(c.diagnosis === 'ambiguous' ? { underlyingFlip: c.underlyingFlip } : {}),
    evidence: c.ev,
  }))

  const arms = { neutral: [], rules: [], archive: [] }
  for (let idx = 0; idx < orderedRaw.length; idx++) {
    const meta = cases[idx]
    for (const armName of ['neutral', 'rules', 'archive']) {
      arms[armName].push({
        caseId: meta.caseId,
        order: meta.order,
        prompt: buildArmPrompt(orderedRaw[idx].rounds, armName),
      })
    }
  }

  const exact = (fn) =>
    cases.filter((c) => {
      const p = fn(c)
      return p.diagnosis === c.diagnosis && p.culprit === c.culprit
    }).length / cases.length

  const baselines = {
    always_normal: exact(() => ({ diagnosis: 'normal_noise', culprit: 'none' })),
    always_ambiguous: exact(() => ({ diagnosis: 'ambiguous', culprit: 'none' })),
    naive_bloom: exact((c) => ({
      diagnosis: c.evidence.blooms <= 6 ? 'flipped' : 'normal_noise',
      culprit: 'none',
    })),
  }

  return {
    seedStart: 20001,
    attempts,
    shuffleSeed: 20270103,
    total: cases.length,
    saboteurRoleCounts: sabCounts,
    blockBytes: {
      rules: rulesBytes,
      archive: archiveBytes,
      ratio: Number(ratio.toFixed(4)),
    },
    baselines,
    cases,
    arms,
  }
}

function main() {
  const mode = process.argv[2]
  if (mode !== 'study' && mode !== 'verify') {
    throw Error('Usage: node research/llm-transfer/generate.mjs <study|verify>')
  }
  const data = buildDataset()
  const outUrl = new URL('../../results/llm-transfer/cases.json', import.meta.url)
  const text = JSON.stringify(data, null, 2) + '\n'
  if (mode === 'study') {
    mkdirSync(new URL('../../results/llm-transfer/', import.meta.url), { recursive: true })
    writeFileSync(outUrl, text, { flag: 'wx' })
    console.log(
      `llm-transfer cases sealed: ${data.total} cases (${data.attempts} attempts) blockBytes=${JSON.stringify(data.blockBytes)} sabRoles=${JSON.stringify(data.saboteurRoleCounts)}`,
    )
  } else {
    assert.equal(readFileSync(outUrl, 'utf8'), text, 'cases.json replay mismatch')
    console.log(
      `llm-transfer cases verified: ${data.total} cases blockBytes=${JSON.stringify(data.blockBytes)}`,
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
