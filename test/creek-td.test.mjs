import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runCoupledWorld, decideSandbox } from '../research/creek-td/creek-sandbox.mjs'

test('creek sandbox matches native creek-study.mjs identically on seeds 42..44', () => {
  const native = JSON.parse(readFileSync(new URL('../results/creek.json', import.meta.url), 'utf8'))
  for (const seed of [42, 43, 44]) {
    const expected = native.find((r) => r.seed === seed && r.group === 'base')
    assert(expected)
    const actual = runCoupledWorld({ seed, config: { forceSandbox: true }, steps: 4800 })
    assert.deepEqual(actual.half, expected.half, `half mismatch seed=${seed}`)
    assert.deepEqual(actual.end, expected.end, `end mismatch seed=${seed}`)
  }
})

test('socialFix restricts menu to valid replies when offer is pending', () => {
  const obs = {
    weather: 'mild',
    season: 'wet',
    storm: false,
    energy: 5,
    berries: 1,
    stone: 1,
    water: 2,
    parts: 0,
    notes: {},
    relations: {},
    values: {},
    visits: {},
    canSend: true,
    candidates: ['b', 'c'],
    offer: { type: 'trade', from: 'b', zone: undefined },
  }
  const choice = decideSandbox(obs, [0.9, 0.1, 0.2], { creditFix: false, socialFix: true })
  assert.deepEqual(choice.options, ['decline', 'swap'])
})

test('creditFix and socialFix preserve resource invariants and avoid clamping', () => {
  const res = runCoupledWorld({
    seed: 9801,
    config: { creditFix: true, socialFix: true },
    steps: 4800,
  })
  assert.equal(res.meta.clamped, false)
  assert.equal(res.end.turns, 4800)
})

test('sealed creek-td summary exists, has no clamping, and satisfies identities', () => {
  const s = JSON.parse(readFileSync(new URL('../results/creek-td/summary.json', import.meta.url), 'utf8'))
  assert.equal(s.anyClamped, false)
  const c = s.windows.end.contrasts
  assert.equal(c['combined-frozen:blooms'].wins + c['combined-frozen:blooms'].losses + c['combined-frozen:blooms'].ties, 20)
  for (const arm of s.arms) {
    assert(s.windows.end.summary[arm].used.mean <= s.windows.end.summary[arm].opened.mean * 8 + 1e-6)
  }
})
