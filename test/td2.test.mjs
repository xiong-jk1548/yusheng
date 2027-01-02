import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createAgent, phiASafe } from '../research/td2/models.mjs'

test('Adv_TDL_safe omits :sp: only on late steps (>=4), splits help, and avoids jfree', () => {
  const early = { step: 2, moisture: 3, tended: false, phase: 'heat', offerJob: 'free' }
  const late = { step: 5, moisture: 3, tended: true, phase: 'late', offerJob: 'free' }
  const lateHelp = { step: 5, moisture: 3, tended: true, phase: 'late', offerJob: 'water' }

  const fEarly = phiASafe(early, 'water', true)
  const fLate = phiASafe(late, 'water', true)
  const fLateHelp = phiASafe(lateHelp, 'help', true)

  assert(fEarly.some((x) => x.includes(':sp:')))
  assert(fLate.every((x) => !x.includes(':sp:')))
  assert(fLate.every((x) => !x.includes('jfree')))
  assert(fLateHelp.every((x) => x.startsWith('help-water:')))
})

test('Adv_TDL_decay exploration decays with visits and respects 0.04 floor', () => {
  const agent = createAgent('Adv_TDL_decay')
  const obs = {
    step: 4,
    moisture: 2,
    tended: true,
    phase: 'late',
    offerJob: 'free',
    context: 'pot-2-1-late-free',
    choices: ['wait', 'water'],
  }
  const e0 = agent.eps(obs)
  assert.equal(e0, 0.22)

  for (let i = 0; i < 40; i++) {
    const row = { obs, action: 'wait', r_step: 0, nextObs: null, step: 4 }
    agent.updateCycle([row], 1, 0, [row])
  }
  const e40 = agent.eps(obs)
  assert(e40 < e0 && e40 >= 0.04)

  for (let i = 0; i < 500; i++) {
    const row = { obs, action: 'wait', r_step: 0, nextObs: null, step: 4 }
    agent.updateCycle([row], 1, 0, [row])
  }
  assert.equal(agent.eps(obs), 0.04)
})

test('sealed td2 summary preserves contrast identities, no clamping, and healthy ceiling', () => {
  const s = JSON.parse(readFileSync(new URL('../results/td2/summary.json', import.meta.url), 'utf8'))
  assert.equal(s.anyClamped, false)
  for (const envName of ['coupled', 'flipOnly', 'shiftOnly']) {
    const c = s.envs[envName].all.contrasts
    const lhs = c['Adv_TDL_safe_decay-TO'].mean
    const rhs = c['Adv_TDL_safe_decay-Adv_TDL_decay'].mean + c['Adv_TDL_decay-TO'].mean
    assert(Math.abs(lhs - rhs) < 1e-9, `Identity mismatch in ${envName}`)
    assert(s.envs[envName].all.summary.Heur_0.bloom.mean >= 0.98)
  }
})
