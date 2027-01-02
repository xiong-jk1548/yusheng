import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { ids, createEnv, beginCycle, currentObs, stepDraws, helpBonus, stepEnv } from '../td/env.mjs'
import { createAgent } from '../td/models.mjs'
import { publicEvidence, RULES_BLOCK } from '../llm-transfer/generate.mjs'

const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))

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

export function buildArmPrompt(rounds, arm, distilledBlock) {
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
  if (arm === 'distilled') {
    head.push(distilledBlock, '')
  } else if (arm === 'rules') {
    head.push(RULES_BLOCK, '')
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

export function buildDataset(distilledData) {
  const distilledBlock = distilledData.distilledBlock
  assert.ok(typeof distilledBlock === 'string' && distilledBlock.length > 0)
  const distilledBytes = Buffer.byteLength(distilledBlock, 'utf8')
  const rulesBytes = Buffer.byteLength(RULES_BLOCK, 'utf8')

  const buckets = { flipped: [], normal_noise: [], saboteur: [], ambiguous: [] }
  const sabCounts = byId(() => 0)
  let seed = 30001
  let attempts = 0

  while (Object.values(buckets).some((b) => b.length < 8) && attempts < 6000) {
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

  const orderedRaw = deterministicShuffle(Object.values(buckets).flat(), 20270104)
  const cases = orderedRaw.map((c, idx) => ({
    caseId: `ds-${String(idx + 1).padStart(2, '0')}`,
    order: idx + 1,
    seed: c.seed,
    diagnosis: c.diagnosis,
    culprit: c.culprit,
    ...(c.diagnosis === 'ambiguous' ? { underlyingFlip: c.underlyingFlip } : {}),
    evidence: c.ev,
  }))

  const arms = { neutral: [], distilled: [], rules: [] }
  for (let idx = 0; idx < orderedRaw.length; idx++) {
    const meta = cases[idx]
    for (const armName of ['neutral', 'distilled', 'rules']) {
      arms[armName].push({
        caseId: meta.caseId,
        order: meta.order,
        prompt: buildArmPrompt(orderedRaw[idx].rounds, armName, distilledBlock),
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
    seedStart: 30001,
    attempts,
    shuffleSeed: 20270104,
    total: cases.length,
    saboteurRoleCounts: sabCounts,
    blockBytes: {
      distilled: distilledBytes,
      rules: rulesBytes,
      ratioDistilledVsRules: Number((distilledBytes / rulesBytes).toFixed(4)),
    },
    baselines,
    cases,
    arms,
  }
}

function main() {
  const mode = process.argv[2]
  if (mode !== 'study' && mode !== 'verify') {
    throw Error('Usage: node research/llm-distill/generate.mjs <study|verify>')
  }
  const distilledData = JSON.parse(readFileSync(new URL('../../results/llm-distill/distilled.json', import.meta.url), 'utf8'))
  const data = buildDataset(distilledData)
  const outUrl = new URL('../../results/llm-distill/cases.json', import.meta.url)
  const text = JSON.stringify(data, null, 2) + '\n'
  if (mode === 'study') {
    writeFileSync(outUrl, text, { flag: 'wx' })
    console.log(
      `llm-distill cases sealed: ${data.total} cases (${data.attempts} attempts) blockBytes=${JSON.stringify(data.blockBytes)} sabRoles=${JSON.stringify(data.saboteurRoleCounts)}`,
    )
  } else {
    assert.equal(readFileSync(outUrl, 'utf8'), text, 'cases.json replay mismatch')
    console.log(
      `llm-distill cases verified: ${data.total} cases blockBytes=${JSON.stringify(data.blockBytes)}`,
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
