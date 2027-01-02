import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { newWorld } from '../src/shared-home.mjs'
import { householdEvents } from '../src/nursery.mjs'
import { createGarden, takeGardenTurn } from '../src/garden.mjs'
import { createEnv, beginCycle, currentObs, stepDraws, helpBonus, stepEnv } from '../research/td/env.mjs'
import { createAgent, phiA, phiV } from '../research/td/models.mjs'
import { runWorld } from '../research/td/run.mjs'

const weatherCode = { heat: 0, rain: 1, mild: 2 }

test('sandbox TO matches native src/garden.mjs step-for-step across seeds 9501..9503', () => {
  for (const seed of [9501, 9502, 9503]) {
    const w = newWorld(
      ['a', 'b', 'c', 'd'],
      { initial: (ids) => Object.fromEntries(ids.map((id) => [id, { room: 'lounge', x: 0, y: 0 }])) },
      0,
    )
    w.garden = createGarden({ seed })
    const rec = runWorld('coupled', seed, 'TO', 200)

    for (let c = 1; c <= 200; c++) {
      for (let s = 0; s < 6; s++) {
        w.garden.slot = true
        assert(takeGardenTurn(w, w.brain.time, householdEvents, () => {}))
      }
      const g = w.garden
      const row = rec.rounds[c - 1]
      assert.equal(row[0], weatherCode[g.weather], `weather seed=${seed} c=${c}`)
      assert.equal(row[1], g.initial, `initial seed=${seed} c=${c}`)
      assert.equal(row[2], g.delta, `delta seed=${seed} c=${c}`)
      assert.equal(row[3], Number(g.last.bloom), `bloom seed=${seed} c=${c}`)
      assert.equal(row[4], g.last.net, `net seed=${seed} c=${c}`)
      assert.equal(
        row[5],
        g.steps.filter((x) => x.action === 'wait').length,
        `waitCount seed=${seed} c=${c}`,
      )
      assert.equal(
        row[6],
        g.steps.filter((x) => x.job).length,
        `workCount seed=${seed} c=${c}`,
      )
    }
  }
})

test('decoupled environments separate weatherShift from polarityFlip', () => {
  function inspect(envName) {
    let block0Rain = 0
    let block1Rain = 0
    let block0Flip = 0
    let block1Flip = 0
    for (let seed = 9601; seed <= 9610; seed++) {
      const env = createEnv({
        seed,
        weatherShift: envName !== 'flipOnly',
        polarityFlip: envName !== 'shiftOnly',
      })
      for (let c = 1; c <= 200; c++) {
        beginCycle(env)
        const b1 = c > 100
        if (env.weather === 'rain') {
          if (b1) block1Rain++
          else block0Rain++
          if (env.delta === -1) {
            if (b1) block1Flip++
            else block0Flip++
          }
        }
      }
    }
    return { block0Rain, block1Rain, block0Flip, block1Flip }
  }

  const flip = inspect('flipOnly')
  assert(Math.abs(flip.block0Rain - flip.block1Rain) < 60, 'flipOnly should keep weather distribution')
  assert.equal(flip.block0Flip, 0)
  assert(flip.block1Flip > 100, 'flipOnly must flip rain polarity in block 1')

  const shift = inspect('shiftOnly')
  assert(shift.block1Rain > shift.block0Rain + 200, 'shiftOnly must increase rain in block 1')
  assert.equal(shift.block0Flip, 0)
  assert.equal(shift.block1Flip, 0, 'shiftOnly must keep polarity constant')
})

test('no delta leakage into observations and illegal actions throw', () => {
  const envA = createEnv({ seed: 9601, weatherShift: true, polarityFlip: true })
  const envB = createEnv({ seed: 9601, weatherShift: true, polarityFlip: true })
  beginCycle(envA)
  beginCycle(envB)
  envB.delta = envA.delta === 0 ? 1 : -envA.delta
  const agent = createAgent('Adv_TD')

  for (let s = 0; s < 3; s++) {
    const obsA = currentObs(envA)
    const obsB = currentObs(envB)
    assert.deepEqual(obsA, obsB)
    assert.equal('delta' in obsA, false)
    const [, r1, r2] = stepDraws(envA, obsA.step)
    const actA = agent.chooseAction(obsA, helpBonus(envA, obsA.id, obsA.offerFrom), r1, 1)
    const actB = agent.chooseAction(obsB, helpBonus(envB, obsB.id, obsB.offerFrom), r1, 1)
    assert.equal(actA, actB)
    if (s < 2) {
      stepEnv(envA, actA, undefined, false, r2)
      stepEnv(envB, actB, undefined, false, r2)
    }
  }

  assert.throws(() => stepEnv(envA, 'help', undefined, false, 0.1), /Illegal action/)
  assert.throws(() => stepEnv(envA, 'nonexistent', undefined, false, 0.1), /Illegal action/)
})

test('reward conservation holds and advantage features avoid jfree collinearity and split help', () => {
  const obsFree = {
    step: 2,
    moisture: 2,
    tended: false,
    phase: 'heat',
    offerJob: 'free',
    context: 'pot-2-0-heat-free',
  }
  const obsWater = { ...obsFree, offerJob: 'water', context: 'pot-2-0-heat-water' }
  const obsDrain = { ...obsFree, offerJob: 'drain', context: 'pot-2-0-heat-drain' }

  for (const withStep of [false, true]) {
    assert(phiV(obsFree, withStep).every((f) => !f.includes('j:free')))
    assert(phiA(obsFree, 'wait', withStep).every((f) => !f.includes('jfree')))
    assert.notDeepEqual(phiA(obsWater, 'help', withStep), phiA(obsDrain, 'help', withStep))
    assert(phiA(obsWater, 'help', withStep).every((f) => f.startsWith('help-water:')))
    assert(phiA(obsDrain, 'help', withStep).every((f) => f.startsWith('help-drain:')))
  }

  const env = createEnv({ seed: 9602, weatherShift: true, polarityFlip: true })
  for (let c = 1; c <= 20; c++) {
    beginCycle(env)
    for (let s = 0; s < 6; s++) {
      const obs = currentObs(env)
      const [, r1, r2] = stepDraws(env, obs.step)
      stepEnv(env, obs.choices[Math.floor(r1 * obs.choices.length)], undefined, true, r2)
    }
    const rSum = env.steps.reduce((acc, r) => acc + r.r_step, 0)
    assert(Math.abs(rSum - env.last.net / 16) < 1e-12)
  }
})

test('sealed td summary preserves contrast identities and avoids weight clamping', () => {
  const summary = JSON.parse(readFileSync(new URL('../results/td/summary.json', import.meta.url), 'utf8'))
  assert.equal(summary.anyClamped, false)
  for (const envName of ['coupled', 'flipOnly', 'shiftOnly']) {
    const c = summary.envs[envName].all.contrasts
    const lhs = c['Adv_TD-TO'].mean
    const rhs = c['Adv_TD-T_TD_step'].mean + c['T_TD_step-T_TD'].mean + c['T_TD-TO'].mean
    assert(Math.abs(lhs - rhs) < 1e-9, `Identity mismatch in ${envName}: ${lhs} vs ${rhs}`)
    assert(summary.envs[envName].all.summary.Heur_0.bloom.mean >= 0.98)
  }
})
