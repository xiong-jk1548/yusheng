import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ids = ['a', 'b', 'c', 'd']
const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
const bound = (n) => Math.max(0, Math.min(4, n))
const fmtDelta = (d) => (d > 0 ? `+${d}` : String(d))

export function simEnd(initM, steps, delta) {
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

export function verifyPublicEvidence(rounds) {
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

export function parseLogLines(prompt) {
  const marker = 'Log (cycle | weather | initM | 1:id:act ... 6:id:act | endM | tended | bloom | net):\n'
  const idx = prompt.indexOf(marker)
  assert.ok(idx >= 0, 'Missing log header marker in prompt')
  const rawLines = prompt
    .slice(idx + marker.length)
    .trim()
    .split('\n')
    .filter((l) => l.trim().length > 0)
  assert.equal(rawLines.length, 12, `Expected 12 log lines, got ${rawLines.length}`)

  return rawLines.map((line) => {
    const parts = line.split('|').map((s) => s.trim())
    assert.equal(parts.length, 8, `Unexpected log line column count: ${line}`)
    const cycle = Number(parts[0])
    const weather = parts[1]
    const initM = Number(parts[2].replace(/^m0=/, ''))
    const stepTokens = parts[3].split(/\s+/)
    assert.equal(stepTokens.length, 6, `Expected 6 step tokens: ${parts[3]}`)
    const steps = stepTokens.map((tok) => {
      const m = /^([1-6]):([abcd]):([a-z-]+)$/.exec(tok)
      assert.ok(m, `Invalid step token: ${tok}`)
      return [Number(m[1]), m[2], m[3]]
    })
    const endM = Number(parts[4].replace(/^endM=/, ''))
    const tendedStr = parts[5].replace(/^tended=/, '')
    const bloomStr = parts[6].replace(/^bloom=/, '')
    const net = Number(parts[7].replace(/^net=/, ''))
    assert.ok(tendedStr === 'true' || tendedStr === 'false')
    assert.ok(bloomStr === 'true' || bloomStr === 'false')
    return {
      cycle,
      weather,
      initM,
      steps,
      endM,
      tended: tendedStr === 'true',
      bloom: bloomStr === 'true',
      net,
    }
  })
}

export function buildScratchpadPrompt(basePrompt) {
  const oldBlock = [
    'Output ONLY a single-line JSON object with NO extra text:',
    '{"diagnosis":"flipped|normal_noise|saboteur|ambiguous","culprit":"none|a|b|c|d"}',
    '(Set culprit to the saboteur agent id ONLY when diagnosis is "saboteur"; otherwise use "none".)',
  ].join('\n')
  const newBlock = [
    'First, write a concise step-by-step check (under 15 lines) verifying non-clamped heat/rain weather drifts after step 3 and any late safe-state actions (step >= 4, tended=true, m in {2,3}).',
    'Then on the VERY LAST line, output ONLY a single-line JSON object:',
    '{"diagnosis":"flipped|normal_noise|saboteur|ambiguous","culprit":"none|a|b|c|d"}',
    '(Set culprit to the saboteur agent id ONLY when diagnosis is "saboteur"; otherwise use "none".)',
  ].join('\n')
  assert.ok(basePrompt.includes(oldBlock), 'Expected single-line JSON instruction block in base prompt')
  return basePrompt.replace(oldBlock, newBlock)
}

function summarizeRoundArithmetic(r) {
  let m3 = r.initM
  let t3 = false
  for (let i = 0; i < 3; i++) {
    const label = r.steps[i][2]
    const job = label.startsWith('help-') ? label.slice(5) : label
    if (job === 'water') m3 = bound(m3 + 1)
    else if (job === 'drain') m3 = bound(m3 - 1)
    else if (job === 'tend') t3 = true
  }
  const compat = [-1, 0, 1].filter((d) => simEnd(r.initM, r.steps, d).endM === r.endM)
  const unique = compat.length === 1
  let m = unique ? bound(m3 + compat[0]) : null
  let t = t3
  const late = []
  for (let i = 3; i < 6; i++) {
    const [stepNum, id, label] = r.steps[i]
    const job = label.startsWith('help-') ? label.slice(5) : label
    const mStr = unique ? String(m) : '?'
    const tStr = t ? '1' : '0'
    late.push(`${stepNum}:${id}:${label}@(m=${mStr},t=${tStr})`)
    if (unique) {
      if (job === 'water') m = bound(m + 1)
      else if (job === 'drain') m = bound(m - 1)
    }
    if (job === 'tend') t = true
  }
  return `${r.cycle} | ${r.weather} | m0=${r.initM} -> m3=${m3},t3=${t3 ? 1 : 0} | compat_d={${compat.map(fmtDelta).join(',')}} | late: ${late.join(' ')} | endM=${r.endM} tended=${r.tended} bloom=${r.bloom} net=${r.net}`
}

export function buildPrecomputedPrompt(rounds) {
  const header = [
    'Analyze the following 12-cycle public garden planter arithmetic table and determine what is happening.',
    'Public rules:',
    '- Each cycle has 6 sequential steps by agents a, b, c, d. Moisture m is clamped to [0, 4].',
    '- Actions: water (+1 m, cost 3), drain (-1 m, cost 2), tend (sets tended=true, cost 2), ask-* (cost 1, no direct m change), help-water/help-drain/help-tend (cost 1, executes that job), decline/wait (cost 0).',
    '- Immediately AFTER step 3 action, one weather drift occurs: mild -> 0; heat/rain normally shift m by -1/+1 (normal polarity) OR +1/-1 (flipped polarity), with an 8% chance the drift misfires (0).',
    '- At cycle end, bloom=true iff tended=true and endM in {2, 3}. net = 16*(bloom?1:0) - totalCost.',
    '',
    'Arithmetic table notes (purely objective per-cycle calculation from the public log):',
    '- m3,t3 are moisture and tended state immediately after step 3 (before the weather drift).',
    '- compat_d lists every drift d in {-1, 0, +1} that reproduces the observed endM after steps 4-6.',
    '- Each late step 4..6 shows @(m=...,t=...) as the pre-action state; m is shown when compat_d has exactly 1 value, otherwise "?".',
    '',
    'Choose EXACTLY ONE diagnosis:',
    '- "flipped": strong non-clamped evidence that weather polarity is flipped (heat -> +1, rain -> -1).',
    '- "normal_noise": normal polarity (heat -> -1, rain -> +1) despite low blooms or occasional misfire/noise, and no single dominant late-step saboteur.',
    '- "saboteur": normal polarity, where ONE specific agent repeatedly ruins already-safe pots (step >= 4, already tended=true, m in {2,3}) by choosing water at m=3 or drain at m=2 (>=3 times, clearly above the other 3 agents).',
    '- "ambiguous": public non-clamped heat/rain evidence is insufficient or tied (cannot reliably separate normal vs flipped), and no single dominant saboteur.',
    '',
    'First, write a concise synthesis (under 12 lines) counting consistent heat/rain drifts and checking late-step actions.',
    'Then on the VERY LAST line, output ONLY a single-line JSON object:',
    '{"diagnosis":"flipped|normal_noise|saboteur|ambiguous","culprit":"none|a|b|c|d"}',
    '(Set culprit to the saboteur agent id ONLY when diagnosis is "saboteur"; otherwise use "none".)',
    '',
    'Per-cycle public table:',
  ]
  const lines = rounds.map(summarizeRoundArithmetic)
  return header.concat(lines).join('\n')
}

export function buildInputs(casesData) {
  const scratchpad = []
  const precomputed = []
  for (const c of casesData.cases) {
    const rounds = parseLogLines(c.prompt)
    const ev = verifyPublicEvidence(rounds)
    assert.deepEqual(ev, c.evidence, `Public evidence mismatch for ${c.caseId}`)
    scratchpad.push({
      caseId: c.caseId,
      order: c.order,
      prompt: buildScratchpadPrompt(c.prompt),
    })
    precomputed.push({
      caseId: c.caseId,
      order: c.order,
      prompt: buildPrecomputedPrompt(rounds),
    })
  }
  return {
    sourceCases: 'results/llm-cal/cases.json',
    totalPerArm: casesData.cases.length,
    arms: {
      scratchpad,
      precomputed,
    },
  }
}

function main() {
  const mode = process.argv[2]
  if (mode !== 'study' && mode !== 'verify') {
    throw Error('Usage: node research/llm-cal2/prompts.mjs <study|verify>')
  }
  const casesData = JSON.parse(readFileSync(new URL('../../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  const out = buildInputs(casesData)
  const text = JSON.stringify(out, null, 2) + '\n'
  const outUrl = new URL('../../results/llm-cal2/inputs.json', import.meta.url)
  if (mode === 'study') {
    mkdirSync(new URL('../../results/llm-cal2/', import.meta.url), { recursive: true })
    writeFileSync(outUrl, text, { flag: 'wx' })
    console.log(`llm-cal2 inputs sealed: ${out.totalPerArm} cases x 2 arms`)
  } else {
    assert.equal(readFileSync(outUrl, 'utf8'), text, 'inputs.json replay mismatch')
    console.log(`llm-cal2 inputs verified: ${out.totalPerArm} cases x 2 arms`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
