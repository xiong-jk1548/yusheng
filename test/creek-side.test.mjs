import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  runCreekSideWorld,
  actionsForMenu,
  pickSideRecipient,
} from '../research/creek-side/sandbox.mjs'

test('creek-side default sandbox matches native creek-study.mjs on seeds 42..43', () => {
  const native = JSON.parse(readFileSync(new URL('../results/creek.json', import.meta.url), 'utf8'))
  for (const seed of [42, 43]) {
    const expected = native.find((r) => r.seed === seed && r.group === 'base')
    const actual = runCreekSideWorld({ seed, config: { forceSandbox: true }, steps: 4800 })
    assert.deepEqual(actual.half, expected.half)
    assert.deepEqual(actual.end, expected.end)
  }
})

test('sideChannel menu omits turn-blocking comms and recipient selection uses only self diary', () => {
  const view = {
    offer: null,
    energy: 6,
    berries: 2,
    stone: 1,
    water: 2,
    parts: 0,
    notes: { bank: { rich: true, seen: 5, until: 20 } },
    canSend: false,
    candidates: ['b', 'c', 'd'],
  }
  const menu = actionsForMenu(view)
  assert(menu.every((a) => !['ask', 'trade', 'invite'].includes(a) && !a.startsWith('tell')))

  const selfDiary = { relations: { b: -0.5, c: 0.1, d: 0.0 }, lastSent: { 'c:bank': 10 } }
  assert.equal(pickSideRecipient(selfDiary, ['b', 'c', 'd'], 'bank', 11), 'd')
  assert.equal(pickSideRecipient(selfDiary, ['b'], 'bank', 11), null)
})

test('side_note exchanges real notes, checks them, preserves resources and avoids clamping', () => {
  const res = runCreekSideWorld({
    seed: 9901,
    config: { creditFix: true, sideChannel: true },
    steps: 4800,
  })
  assert.equal(res.meta.clamped, false)
  assert(res.end.letters > 0)
  assert(res.end.received > 0)
  assert(res.end.checked > 0)
  assert.equal(res.end.asked, 0)
})

test('sealed creek-side summary satisfies identities and has no clamping', () => {
  const s = JSON.parse(readFileSync(new URL('../results/creek-side/summary.json', import.meta.url), 'utf8'))
  assert.equal(s.anyClamped, false)
  const c = s.windows.end.contrasts
  assert.equal(
    c['side_note-silent_credit:blooms'].wins +
      c['side_note-silent_credit:blooms'].losses +
      c['side_note-silent_credit:blooms'].ties,
    20,
  )
  for (const arm of s.arms) {
    assert(s.windows.end.summary[arm].used.mean <= s.windows.end.summary[arm].opened.mean * 8 + 1e-6)
  }
})
