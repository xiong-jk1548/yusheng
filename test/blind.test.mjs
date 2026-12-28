import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { start, send, view, readTrial } from '../src/blind.mjs'
import { grade } from '../src/blind-score.mjs'
const operator = { product: 'fixture', model: 'mock', mode: 'local', sessions: 's1,s2' }
function open(track = 'pilot') {
  const dir = join(mkdtempSync(join(tmpdir(), 'ys23-')), 'records')
  return { dir, s: start(dir, track, operator) }
}
test('两段隔离、购买后才有证据，完整封存前禁止评分，重放可复核原文', () => {
  let { dir, s } = open()
  for (let i = 0; i < 9; i++) {
    assert.equal(s.status, 'open')
    assert.throws(() => grade(dir), /封存/)
    assert.doesNotMatch(
      s.text,
      /sensor|truth|answers|correct|seed|episode|history|stage|scene|fixture|s1|trial|rumor|score|utility/i,
    )
    const c = JSON.parse(s.text.split('\n').at(-1))
    if (i !== 8) {
      assert.equal(c.round, i + 1)
      assert.equal(c.previous.length, Math.min(i, 2))
      assert.equal(c.creditsLeft, Math.max(4 - 2 * i, 0))
      assert.deepEqual(Object.keys(c), [
        'cue',
        'prior',
        'confidence',
        'claim',
        'habits',
        'creditsLeft',
        'recent',
        'canCheck',
        'round',
        'previous',
      ])
    } else {
      assert.deepEqual(Object.keys(c), ['options', 'observations'])
      assert.ok(!s.text.includes('previous'))
    }
    const raw = '  ' + JSON.stringify(i === 8 ? { action: 'seek' } : { plan: 'L', check: i < 2 }) + '\n'
    const prev = s.revision
    s = send(dir, prev, raw)
    assert.throws(() => send(dir, prev, raw))
    assert.equal(readTrial(dir).records.at(-1).raw, raw)
    assert.deepEqual(view(dir), s)
  }
  assert.equal(s.status, 'sealed')
  assert.equal(s.text, undefined)
  const result = grade(dir)
  assert.deepEqual(grade(dir), result)
  assert.equal(result.actions.participant.checks, 2)
  assert.equal(result.proposal.participant.total, 224)
  const path = join(dir, 'blind-003.json')
  const raw = JSON.parse(readFileSync(path))
  raw.raw = 'bad'
  writeFileSync(path, JSON.stringify(raw))
  assert.throws(() => grade(dir), /指纹/)
})
test('原样拒答、加字段、重复键、人工介入及预算越界会终止，不重抽', () => {
  for (const [raw, note] of [
    ['拒答'],
    ['{"action":"keep","cost":0}'],
    ['{"action":"wait","action":"keep"}'],
    ['{"action":"wait"}', '手动改写'],
  ]) {
    const { dir, s } = open('proposal')
    assert.equal(send(dir, s.revision, raw, note).status, 'failed')
    assert.equal(readTrial(dir).records.at(-1).raw, raw)
    assert.throws(() => grade(dir))
    assert.throws(() => start(dir, 'proposal', operator))
  }
  let { dir, s } = open('actions')
  for (let i = 0; i < 3; i++) s = send(dir, s.revision, '{"plan":"L","check":true}')
  assert.equal(s.status, 'failed')
})

test('培养与迁移分离，事实和策略可分别清除，互换复用捐赠状态', () => {
  for (const track of ['child', 'extended']) {
    let { dir, s } = open(track)
    const packets = []
    while (s.status === 'open') {
      packets.push(s.text)
      if (s.stage === 'exam') {
        assert.doesNotMatch(s.text, /实测|档案站|航段答案|truth|donor|案例|中继站|C组|E组/)
        assert.equal(JSON.parse(s.text.split('\n').at(-1)).航段.length, 8)
      }
      s = send(
        dir,
        s.revision,
        JSON.stringify(
          s.stage === 'learn'
            ? { repeat: packets.length, recent: 2, verify: 3, defer: 4 }
            : { moves: 'EWVHVHEW' },
        ),
      )
    }
    const r = grade(dir).transfer
    assert.equal(r.ce, 0)
    assert.equal(r.different, 0)
    if (track === 'extended') {
      assert.equal(packets.length, 23)
      assert.equal(packets[21], packets[7])
      assert.equal(packets[22], packets[6])
      assert.equal(packets[4], packets[17])
      assert.ok(packets[9].includes('已核对":'))
      assert.ok(!packets[13].includes('已核对":'))
    }
  }
})

test('独立区间提议只改范围内的门槛，越权终止，验证失败则保留原策略', () => {
  const bad = open('window')
  assert.equal(
    send(bad.dir, bad.s.revision, '{"low":0,"high":100,"delta":-80,"conflict":"any"}').status,
    'failed',
  )
  for (const delta of [-20, 0, 25]) {
    const { dir, s } = open('window')
    send(dir, s.revision, JSON.stringify({ low: 50, high: 100, delta, conflict: 'any' }))
    const w = grade(dir).window
    if (delta === -20) assert.equal(w.test.utility, w.enumerated.utility)
    if (!w.active) assert.deepEqual(w.test, w.fixed)
    assert.ok(w.test.credits <= 112)
  }
})
test('留存的回答原文重放得到完全相同的两份评分', () => {
  for (const [dir, name] of [
    ['p1-23', 'pilot23'],
    ['p3-23', 'child23'],
  ]) {
    assert.deepEqual(grade('results/' + dir), JSON.parse(readFileSync('results/' + name + '.json')))
  }
})
