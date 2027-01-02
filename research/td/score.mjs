import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { arms } from './models.mjs'

const T95_DF19 = 2.093

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

function comb(n, k) {
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - i + 1)) / i
  return r
}

function binomTwoSided(k, n) {
  if (n === 0) return 1
  const m = Math.max(k, n - k)
  let p = 0
  for (let i = m; i <= n; i++) p += comb(n, i) * Math.pow(0.5, n)
  return Math.min(1, 2 * p)
}

function pairedStats(xs) {
  const n = xs.length
  assert.equal(n, 20)
  const mean = avg(xs)
  const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)
  const sd = Math.sqrt(variance)
  const se = sd / Math.sqrt(n)
  const t = se > 0 ? mean / se : mean === 0 ? 0 : Math.sign(mean) * Infinity
  const wins = xs.filter((x) => x > 1e-9).length
  const losses = xs.filter((x) => x < -1e-9).length
  const ties = n - wins - losses
  const signP = binomTwoSided(Math.max(wins, losses), wins + losses)
  return {
    mean,
    sd,
    se,
    ci95: [mean - T95_DF19 * se, mean + T95_DF19 * se],
    t,
    wins,
    losses,
    ties,
    signP,
    min: Math.min(...xs),
    max: Math.max(...xs),
  }
}

function range(a, b) {
  const out = []
  for (let i = a; i < b; i++) out.push(i)
  return out
}

const windows = {
  all: range(50, 600),
  short: range(50, 200),
  steady: range(400, 600),
  transient: [...range(100, 125), ...range(300, 325), ...range(500, 525)],
  recovered: [...range(175, 200), ...range(375, 400), ...range(575, 600)],
}

const contrastPairs = [
  ['Adv_TD', 'TO'],
  ['Adv_TDL', 'TO'],
  ['L_adv_MC', 'LO'],
  ['L_adv_MC', 'TO'],
  ['T_TD', 'TO'],
  ['T_TD_step', 'T_TD'],
  ['Adv_TD', 'T_TD_step'],
  ['Adv_TD_decay', 'Adv_TD'],
  ['T_TD_decay', 'T_TD_step'],
  ['Adv_TD_decay', 'TO'],
  ['Heur_22', 'TO'],
  ['Heur_0', 'TO'],
  ['Adv_TD', 'Heur_22'],
  ['Adv_TD_decay', 'Heur_22'],
  ['TO', 'LO'],
  ['Adv_TDL', 'Adv_TD'],
  ['T_TD_step', 'TO'],
]

function measureWindow(rounds, indices) {
  let net = 0
  let bloom = 0
  let cost = 0
  let wait = 0
  let work = 0
  let dangerOpp = 0
  let dangerWait = 0
  let safeOpp = 0
  let safeRuin = 0
  for (const idx of indices) {
    const [, , , y, g, w, wk, dO, dW, sO, sR] = rounds[idx]
    net += g
    bloom += y
    cost += 16 * y - g
    wait += w
    work += wk
    dangerOpp += dO
    dangerWait += dW
    safeOpp += sO
    safeRuin += sR
  }
  const n = indices.length
  return {
    net: net / n,
    bloom: bloom / n,
    cost: cost / n,
    wait: wait / n,
    work: work / n,
    dangerWaitPct: dangerOpp ? (100 * dangerWait) / dangerOpp : 0,
    safeRuinPct: safeOpp ? (100 * safeRuin) / safeOpp : 0,
  }
}

function summarizeArm(seedRows) {
  const keys = Object.keys(seedRows[0])
  const out = {}
  for (const k of keys) {
    const vals = seedRows.map((r) => r[k])
    const mean = avg(vals)
    const sd = Math.sqrt(vals.reduce((s, x) => s + (x - mean) ** 2, 0) / (vals.length - 1))
    out[k] = { mean, sd }
  }
  return out
}

const recordsUrl = new URL('../../results/td/records.json', import.meta.url)
const records = JSON.parse(readFileSync(recordsUrl, 'utf8'))
const byEnv = Object.groupBy(records, (r) => r.env)

const report = {
  seeds: [9601, 9620],
  n: 20,
  cycles: 600,
  arms,
  maxAbsWeightByArm: {},
  anyClamped: false,
  envs: {},
}

for (const arm of arms) {
  const armRecs = records.filter((r) => r.arm === arm)
  report.maxAbsWeightByArm[arm] = Math.max(...armRecs.map((r) => r.meta.maxAbsWeight))
  if (armRecs.some((r) => r.meta.clamped)) report.anyClamped = true
}

for (const envName of ['coupled', 'flipOnly', 'shiftOnly']) {
  const envRecs = byEnv[envName]
  assert.equal(envRecs.length, 20 * arms.length)
  const byArm = Object.groupBy(envRecs, (r) => r.arm)
  report.envs[envName] = {}

  for (const [winName, indices] of Object.entries(windows)) {
    const raw = {}
    const summary = {}
    for (const arm of arms) {
      const armList = byArm[arm].slice().sort((a, b) => a.seed - b.seed)
      assert.equal(armList.length, 20)
      raw[arm] = armList.map((rec, i) => {
        assert.equal(rec.seed, 9601 + i)
        return measureWindow(rec.rounds, indices)
      })
      summary[arm] = summarizeArm(raw[arm])
    }
    const contrasts = {}
    for (const [a, b] of contrastPairs) {
      const diff = raw[a].map((row, i) => row.net - raw[b][i].net)
      contrasts[`${a}-${b}`] = pairedStats(diff)
    }
    report.envs[envName][winName] = { summary, contrasts, raw }
  }
}

const g1 = ['coupled', 'flipOnly'].every((e) =>
  ['all', 'steady'].every((w) => {
    const c = report.envs[e][w].contrasts['Adv_TD-TO']
    return c.mean >= 1.5 && c.wins >= 17 && c.ci95[0] > 1.0
  }),
)
const g2 = report.envs.flipOnly.transient.contrasts['Adv_TD-TO'].mean >= -0.3
const g3 = ['coupled', 'flipOnly'].every((e) => {
  const s = report.envs[e].all.summary
  return s.Adv_TD.safeRuinPct.mean <= 3.5 && s.Adv_TD.safeRuinPct.mean < s.LO.safeRuinPct.mean
})

report.gates = {
  mainGain: g1,
  transientNoRegression: g2,
  safeRuinControl: g3,
  pass: g1 && g2 && g3 && !report.anyClamped,
}

const outUrl = new URL('../../results/td/summary.json', import.meta.url)
const text = JSON.stringify(report, null, 2) + '\n'
if (process.argv[2] === 'study') {
  writeFileSync(outUrl, text, { flag: 'wx' })
} else {
  assert.ok(readFileSync(outUrl, 'utf8') === text, 'summary.json replay mismatch')
}

console.log('td gates:', JSON.stringify(report.gates))
for (const envName of ['coupled', 'flipOnly', 'shiftOnly']) {
  const sAll = report.envs[envName].all.summary
  const cAll = report.envs[envName].all.contrasts
  console.log(
    `[${envName} all] TO=${sAll.TO.net.mean.toFixed(3)} LO=${sAll.LO.net.mean.toFixed(3)} L_adv_MC=${sAll.L_adv_MC.net.mean.toFixed(3)} T_TD=${sAll.T_TD.net.mean.toFixed(3)} T_TD_step=${sAll.T_TD_step.net.mean.toFixed(3)} Adv_TD=${sAll.Adv_TD.net.mean.toFixed(3)} Adv_TDL=${sAll.Adv_TDL.net.mean.toFixed(3)} Adv_TD_decay=${sAll.Adv_TD_decay.net.mean.toFixed(3)} T_TD_decay=${sAll.T_TD_decay.net.mean.toFixed(3)} Heur_22=${sAll.Heur_22.net.mean.toFixed(3)} Heur_0=${sAll.Heur_0.net.mean.toFixed(3)}`,
  )
  console.log(
    `  Adv_TD-TO: mean=${cAll['Adv_TD-TO'].mean.toFixed(3)} ci95=[${cAll['Adv_TD-TO'].ci95[0].toFixed(3)},${cAll['Adv_TD-TO'].ci95[1].toFixed(3)}] wins=${cAll['Adv_TD-TO'].wins}/20 | safeRuin Adv_TD=${sAll.Adv_TD.safeRuinPct.mean.toFixed(2)}% LO=${sAll.LO.safeRuinPct.mean.toFixed(2)}%`,
  )
}
