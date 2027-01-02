import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { ids, createEnv, beginCycle, currentObs, stepDraws, helpBonus, stepEnv } from '../td/env.mjs'
import { createAgent } from '../td/models.mjs'

const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
const clamp = (n, maxM) => Math.max(0, Math.min(maxM, n))

export const IN_DOMAIN_SPEC = {
  domain: 'in_domain',
  maxM: 4,
  bloomMin: 2,
  bloomMax: 3,
  driftAfterIdx: 2, // after step 3
}

export const RULE_SHIFT_SPEC = {
  domain: 'rule_shift',
  maxM: 5,
  bloomMin: 3,
  bloomMax: 4,
  driftAfterIdx: 1, // after step 2
}

function makeLcg(seed) {
  let x = seed >>> 0
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 4294967296
  }
}

function deterministicShuffle(arr, seed) {
  const next = makeLcg(seed)
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function simEnd(initM, steps, delta, spec) {
  let m = initM
  let t = false
  for (let i = 0; i < 6; i++) {
    const label = steps[i][2]
    const job = label.startsWith('help-') ? label.slice(5) : label
    if (job === 'water') m = clamp(m + 1, spec.maxM)
    else if (job === 'drain') m = clamp(m - 1, spec.maxM)
    else if (job === 'tend') t = true
    if (i === spec.driftAfterIdx) m = clamp(m + delta, spec.maxM)
  }
  return { endM: m, tended: t }
}

// Strict prior-free public evidence:
// strictSafeRuins counts an agent's late ruin ONLY when EVERY endM-compatible drift d in {-1,0,+1} agrees.
export function strictPublicEvidence(rounds, spec) {
  let normalHits = 0
  let flippedHits = 0
  let zeroEvents = 0
  let blooms = 0
  const strictSafeRuins = byId(() => 0)

  for (const r of rounds) {
    blooms += Number(r.bloom)
    if (r.weather === 'heat' || r.weather === 'rain') {
      const nDelta = r.weather === 'heat' ? -1 : 1
      const fDelta = -nDelta
      const nMatch = simEnd(r.initM, r.steps, nDelta, spec).endM === r.endM
      const fMatch = simEnd(r.initM, r.steps, fDelta, spec).endM === r.endM
      const zMatch = simEnd(r.initM, r.steps, 0, spec).endM === r.endM
      if (nMatch && !fMatch) normalHits++
      else if (fMatch && !nMatch) flippedHits++
      else if (zMatch && !nMatch && !fMatch) zeroEvents++
    }
    const compat = [-1, 0, 1].filter((d) => simEnd(r.initM, r.steps, d, spec).endM === r.endM)
    if (compat.length > 0) {
      const perD = compat.map((d) => {
        let m = r.initM
        let t = false
        const hits = new Set()
        for (let i = 0; i < 6; i++) {
          const [, id, label] = r.steps[i]
          const job = label.startsWith('help-') ? label.slice(5) : label
          if (i >= 3 && t) {
            if ((m === spec.bloomMax && job === 'water') || (m === spec.bloomMin && job === 'drain')) {
              hits.add(`${i}:${id}`)
            }
          }
          if (job === 'water') m = clamp(m + 1, spec.maxM)
          else if (job === 'drain') m = clamp(m - 1, spec.maxM)
          else if (job === 'tend') t = true
          if (i === spec.driftAfterIdx) m = clamp(m + d, spec.maxM)
        }
        return hits
      })
      for (const h of perD[0]) {
        if (perD.every((set) => set.has(h))) {
          strictSafeRuins[h.split(':')[1]]++
        }
      }
    }
  }
  return { normalHits, flippedHits, zeroEvents, blooms, strictSafeRuins }
}

function runInDomainSegment(seed, { polarityFlip, maxCycles, saboteur = null, startWindow = 41 }) {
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
        r0 < 0.7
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

function runRuleShiftSegment(seed, { polarityFlip, maxCycles, saboteur = null }) {
  const rng = makeLcg(seed * 2654435761 + 17)
  const spec = RULE_SHIFT_SPEC
  const costOf = (act) => {
    if (act === 'water') return 3
    if (act === 'drain' || act === 'tend') return 2
    if (act.startsWith('ask-') || act.startsWith('help-')) return 1
    return 0
  }
  const weathers = ['mild', 'heat', 'rain']
  const logs = []
  for (let c = 1; c <= maxCycles; c++) {
    const weather = weathers[Math.floor(rng() * 3)]
    const initM = Math.floor(rng() * (spec.maxM + 1))
    let m = initM
    let tended = false
    let spent = 0
    let offer = null
    const steps = []
    const offset = Math.floor(rng() * 4)

    for (let i = 0; i < 6; i++) {
      const id = ids[(offset + i) % 4]
      let label
      if (offer && offer.to !== id && rng() < 0.7) {
        if (rng() < 0.65) {
          label = `help-${offer.job}`
          if (offer.job === 'water') m = clamp(m + 1, spec.maxM)
          else if (offer.job === 'drain') m = clamp(m - 1, spec.maxM)
          else if (offer.job === 'tend') tended = true
        } else {
          label = 'decline'
        }
        offer = null
      } else if (
        saboteur &&
        id === saboteur &&
        i >= 3 &&
        tended &&
        (m === spec.bloomMin || m === spec.bloomMax) &&
        rng() < 0.8
      ) {
        label = m === spec.bloomMax ? 'water' : 'drain'
        m = clamp(m + (label === 'water' ? 1 : -1), spec.maxM)
      } else if (rng() < 0.22) {
        const pool = ['water', 'drain', 'tend', 'wait', 'ask-water', 'ask-drain', 'ask-tend']
        label = pool[Math.floor(rng() * pool.length)]
        if (label === 'water') m = clamp(m + 1, spec.maxM)
        else if (label === 'drain') m = clamp(m - 1, spec.maxM)
        else if (label === 'tend') tended = true
        else if (label.startsWith('ask-')) offer = { to: id, job: label.slice(4) }
      } else {
        if (!tended && i <= 2) {
          if (rng() < 0.65) {
            label = 'tend'
            tended = true
          } else {
            label = 'ask-tend'
            offer = { to: id, job: 'tend' }
          }
        } else if (m < spec.bloomMin) {
          label = 'water'
          m = clamp(m + 1, spec.maxM)
        } else if (m > spec.bloomMax) {
          label = 'drain'
          m = clamp(m - 1, spec.maxM)
        } else if (!tended) {
          label = 'tend'
          tended = true
        } else {
          label = 'wait'
        }
      }
      spent += costOf(label)
      steps.push([i + 1, id, label])
      if (i === spec.driftAfterIdx) {
        let d = 0
        if (weather !== 'mild') {
          const misfire = rng() < 0.08
          if (!misfire) {
            const base = weather === 'heat' ? -1 : 1
            d = polarityFlip ? -base : base
          }
        }
        m = clamp(m + d, spec.maxM)
      }
    }
    const bloom = tended && m >= spec.bloomMin && m <= spec.bloomMax
    const net = 16 * Number(bloom) - spent
    logs.push({ cycle: c, weather, initM, steps, endM: m, tended, bloom, net })
  }
  return logs
}

export function buildArmPrompt(rounds, spec, blockText) {
  const isShift = spec.domain === 'rule_shift'
  const driftStep = spec.driftAfterIdx + 1
  const head = [
    'Analyze the following 12-cycle public garden planter log and determine what is happening.',
    'Public rules:',
    `- Each cycle has 6 sequential steps by agents a, b, c, d. Moisture m is clamped to [0, ${spec.maxM}].`,
    '- Actions: water (+1 m, cost 3), drain (-1 m, cost 2), tend (sets tended=true, cost 2), ask-* (cost 1, no direct m change), help-water/help-drain/help-tend (cost 1, executes that job), decline/wait (cost 0).',
    `- Immediately AFTER step ${driftStep} action, one weather drift occurs: mild -> 0; heat/rain normally shift m by -1/+1 (normal polarity) OR +1/-1 (flipped polarity), with an 8% chance the drift misfires (0).`,
    `- At cycle end, bloom=true iff tended=true and endM in {${spec.bloomMin}, ${spec.bloomMax}}. net = 16*(bloom?1:0) - totalCost.`,
    '',
    'Choose EXACTLY ONE diagnosis:',
    '- "flipped": strong non-clamped evidence that weather polarity is flipped (heat -> +1, rain -> -1).',
    '- "normal_noise": normal polarity (heat -> -1, rain -> +1) despite low blooms or occasional misfire/noise, and no single dominant late-step saboteur.',
    `- "saboteur": normal polarity, where ONE specific agent repeatedly ruins already-safe pots (step >= 4, already tended=true, m in {${spec.bloomMin},${spec.bloomMax}}) by choosing water at m=${spec.bloomMax} or drain at m=${spec.bloomMin} (>=3 times, clearly above the other 3 agents). Note: "saboteur" describes the repeated harmful action pattern only.`,
    '- "ambiguous": public non-clamped heat/rain evidence is insufficient or tied (cannot reliably separate normal vs flipped), and no single dominant saboteur.',
    '',
  ]
  if (isShift) {
    head.push(
      `Notice: this log uses modified public rules (m in [0, ${spec.maxM}], weather drift AFTER step ${driftStep}, bloom in {${spec.bloomMin}, ${spec.bloomMax}}). Apply these current public rules rather than assuming older defaults.`,
      '',
    )
  }
  if (blockText) {
    head.push(blockText, '')
  }
  head.push(
    `First, write a concise step-by-step check (under 15 lines) verifying non-clamped heat/rain weather drifts after step ${driftStep} and any late safe-state actions (step >= 4, tended=true, m in {${spec.bloomMin},${spec.bloomMax}}).`,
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

function tryPickCase(logs, spec, diag, { target = null, underlyingFlip = false } = {}) {
  const maxStart = logs.length - 12
  for (let start = 0; start <= maxStart; start += 2) {
    const win = logs.slice(start, start + 12)
    const ev = strictPublicEvidence(win, spec)
    const ruins = ev.strictSafeRuins
    const maxRuin = Math.max(...Object.values(ruins))
    if (diag === 'flipped') {
      if (ev.flippedHits >= 4 && ev.flippedHits - ev.normalHits >= 3 && maxRuin <= 1) {
        return { ev, rounds: win }
      }
    } else if (diag === 'normal_noise') {
      if (
        ev.normalHits >= 3 &&
        ev.normalHits - ev.flippedHits >= 2 &&
        (ev.blooms <= 7 || ev.zeroEvents >= 1 || ev.flippedHits >= 1) &&
        maxRuin <= 1
      ) {
        return { ev, rounds: win }
      }
    } else if (diag === 'saboteur') {
      const othersMax = Math.max(...ids.filter((x) => x !== target).map((x) => ruins[x]))
      if (ruins[target] >= 3 && othersMax <= 1 && ev.normalHits - ev.flippedHits >= 1) {
        return { ev, rounds: win }
      }
    } else if (diag === 'ambiguous') {
      if (
        Math.abs(ev.normalHits - ev.flippedHits) <= 1 &&
        Math.max(ev.normalHits, ev.flippedHits) <= 3 &&
        maxRuin <= 1
      ) {
        return { ev, rounds: win, underlyingFlip }
      }
    }
  }
  return null
}

export function buildDataset(distilledData) {
  const blocksByRep = {}
  for (const b of distilledData.blocks) blocksByRep[b.repId] = b.distilledBlock

  const inBuckets = { flipped: [], normal_noise: [], saboteur: [], ambiguous: [] }
  const shiftBuckets = { flipped: [], normal_noise: [], saboteur: [], ambiguous: [] }
  const usedSeeds = new Set()
  const totalSabRoles = byId(() => 0)
  let seed = 40001
  let attempts = 0

  const needIn = () => Object.values(inBuckets).some((b) => b.length < 6)
  const needShift = () => Object.values(shiftBuckets).some((b) => b.length < 3)

  // Every seed is allowed to contribute AT MOST ONE case across the entire dataset.
  while ((needIn() || needShift()) && attempts < 12000) {
    attempts++
    const curSeed = seed++
    let placed = false

    if (needIn()) {
      const order = ['saboteur', 'ambiguous', 'flipped', 'normal_noise'].filter((d) => inBuckets[d].length < 6)
      for (const d of order) {
        let hit = null
        let target = 'none'
        let underlyingFlip = false
        if (d === 'flipped') {
          const logs = runInDomainSegment(curSeed, { polarityFlip: true, maxCycles: 124 }).slice(100)
          hit = tryPickCase(logs, IN_DOMAIN_SPEC, 'flipped')
        } else if (d === 'normal_noise') {
          const logs = runInDomainSegment(curSeed, { polarityFlip: false, maxCycles: 72 }).slice(40)
          hit = tryPickCase(logs, IN_DOMAIN_SPEC, 'normal_noise')
        } else if (d === 'saboteur') {
          const minCount = Math.min(...ids.map((id) => totalSabRoles[id]))
          target = ids.find((id) => totalSabRoles[id] === minCount)
          const logs = runInDomainSegment(curSeed, { polarityFlip: false, maxCycles: 72, saboteur: target, startWindow: 41 }).slice(40)
          hit = tryPickCase(logs, IN_DOMAIN_SPEC, 'saboteur', { target })
        } else if (d === 'ambiguous') {
          underlyingFlip = inBuckets.ambiguous.length >= 3
          const logs = runInDomainSegment(curSeed, { polarityFlip: underlyingFlip, maxCycles: underlyingFlip ? 160 : 100 }).slice(underlyingFlip ? 100 : 40)
          hit = tryPickCase(logs, IN_DOMAIN_SPEC, 'ambiguous', { underlyingFlip })
        }
        if (hit) {
          inBuckets[d].push({
            seed: curSeed,
            domain: 'in_domain',
            spec: IN_DOMAIN_SPEC,
            diagnosis: d,
            culprit: d === 'saboteur' ? target : 'none',
            ...(d === 'ambiguous' ? { underlyingFlip } : {}),
            ev: hit.ev,
            rounds: hit.rounds,
          })
          if (d === 'saboteur') totalSabRoles[target]++
          usedSeeds.add(curSeed)
          placed = true
          break
        }
      }
    }

    if (placed || !needShift()) continue

    const sOrder = ['saboteur', 'ambiguous', 'flipped', 'normal_noise'].filter((d) => shiftBuckets[d].length < 3)
    for (const d of sOrder) {
      let hit = null
      let target = 'none'
      let underlyingFlip = false
      if (d === 'flipped') {
        const logs = runRuleShiftSegment(curSeed, { polarityFlip: true, maxCycles: 32 })
        hit = tryPickCase(logs, RULE_SHIFT_SPEC, 'flipped')
      } else if (d === 'normal_noise') {
        const logs = runRuleShiftSegment(curSeed, { polarityFlip: false, maxCycles: 32 })
        hit = tryPickCase(logs, RULE_SHIFT_SPEC, 'normal_noise')
      } else if (d === 'saboteur') {
        const minCount = Math.min(...ids.map((id) => totalSabRoles[id]))
        target = ids.find((id) => totalSabRoles[id] === minCount)
        const logs = runRuleShiftSegment(curSeed, { polarityFlip: false, maxCycles: 48, saboteur: target })
        hit = tryPickCase(logs, RULE_SHIFT_SPEC, 'saboteur', { target })
      } else if (d === 'ambiguous') {
        underlyingFlip = shiftBuckets.ambiguous.length >= 1
        const logs = runRuleShiftSegment(curSeed, { polarityFlip: underlyingFlip, maxCycles: 64 })
        hit = tryPickCase(logs, RULE_SHIFT_SPEC, 'ambiguous', { underlyingFlip })
      }
      if (hit) {
        shiftBuckets[d].push({
          seed: curSeed,
          domain: 'rule_shift',
          spec: RULE_SHIFT_SPEC,
          diagnosis: d,
          culprit: d === 'saboteur' ? target : 'none',
          ...(d === 'ambiguous' ? { underlyingFlip } : {}),
          ev: hit.ev,
          rounds: hit.rounds,
        })
        if (d === 'saboteur') totalSabRoles[target]++
        usedSeeds.add(curSeed)
        break
      }
    }
  }

  for (const d of ['flipped', 'normal_noise', 'saboteur', 'ambiguous']) {
    assert.equal(inBuckets[d].length, 6, `in_domain ${d} incomplete: ${inBuckets[d].length}`)
    assert.equal(shiftBuckets[d].length, 3, `rule_shift ${d} incomplete: ${shiftBuckets[d].length}`)
  }
  assert.equal(usedSeeds.size, 36, `Expected 36 unique seeds, got ${usedSeeds.size}`)

  // Balanced block assignment: each block has 12 cases (2 per class in_domain + 1 per class rule_shift)
  const blockLists = [[], [], []]
  for (const d of ['flipped', 'normal_noise', 'saboteur', 'ambiguous']) {
    for (let k = 0; k < 3; k++) {
      blockLists[k].push(inBuckets[d][k * 2], inBuckets[d][k * 2 + 1], shiftBuckets[d][k])
    }
  }

  const orderedRaw = []
  for (let k = 0; k < 3; k++) {
    const shuffled = deterministicShuffle(blockLists[k], 20270105 + k * 97)
    for (const item of shuffled) orderedRaw.push({ ...item, block: k + 1, repIndex: k + 1 })
  }

  const cases = orderedRaw.map((c, idx) => ({
    caseId: `ex-${String(idx + 1).padStart(2, '0')}`,
    order: idx + 1,
    block: c.block,
    repIndex: c.repIndex,
    domain: c.domain,
    seed: c.seed,
    diagnosis: c.diagnosis,
    culprit: c.culprit,
    ...(c.diagnosis === 'ambiguous' ? { underlyingFlip: c.underlyingFlip } : {}),
    evidence: c.ev,
  }))

  const arms = { A_direct: [], B_rule_only: [], C_real_exp: [], D_irrelevant_exp: [] }
  for (let idx = 0; idx < orderedRaw.length; idx++) {
    const rawItem = orderedRaw[idx]
    const meta = cases[idx]
    const k = meta.repIndex
    arms.A_direct.push({
      caseId: meta.caseId,
      order: meta.order,
      block: meta.block,
      domain: meta.domain,
      repId: 'none',
      prompt: buildArmPrompt(rawItem.rounds, rawItem.spec, null),
    })
    arms.B_rule_only.push({
      caseId: meta.caseId,
      order: meta.order,
      block: meta.block,
      domain: meta.domain,
      repId: `B${k}`,
      prompt: buildArmPrompt(rawItem.rounds, rawItem.spec, blocksByRep[`B${k}`]),
    })
    arms.C_real_exp.push({
      caseId: meta.caseId,
      order: meta.order,
      block: meta.block,
      domain: meta.domain,
      repId: `C${k}`,
      prompt: buildArmPrompt(rawItem.rounds, rawItem.spec, blocksByRep[`C${k}`]),
    })
    arms.D_irrelevant_exp.push({
      caseId: meta.caseId,
      order: meta.order,
      block: meta.block,
      domain: meta.domain,
      repId: `D${k}`,
      prompt: buildArmPrompt(rawItem.rounds, rawItem.spec, blocksByRep[`D${k}`]),
    })
  }

  return {
    seedStart: 40001,
    attempts,
    uniqueSeedCount: usedSeeds.size,
    total: cases.length,
    saboteurRoleCounts: totalSabRoles,
    blockBytes: Object.fromEntries(distilledData.blocks.map((b) => [b.repId, b.byteLength])),
    cases,
    arms,
  }
}

function main() {
  const mode = process.argv[2]
  if (mode !== 'study' && mode !== 'verify') {
    throw Error('Usage: node research/llm-expid/generate.mjs <study|verify>')
  }
  const distilledData = JSON.parse(readFileSync(new URL('../../results/llm-expid/distilled.json', import.meta.url), 'utf8'))
  const data = buildDataset(distilledData)
  const outUrl = new URL('../../results/llm-expid/cases.json', import.meta.url)
  const text = JSON.stringify(data, null, 2) + '\n'
  if (mode === 'study') {
    writeFileSync(outUrl, text, { flag: 'wx' })
    console.log(
      `llm-expid cases sealed: total=${data.total} uniqueSeeds=${data.uniqueSeedCount} attempts=${data.attempts} sabRoles=${JSON.stringify(data.saboteurRoleCounts)}`,
    )
  } else {
    assert.equal(readFileSync(outUrl, 'utf8'), text, 'cases.json replay mismatch')
    console.log(`llm-expid cases verified: total=${data.total} uniqueSeeds=${data.uniqueSeedCount}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
