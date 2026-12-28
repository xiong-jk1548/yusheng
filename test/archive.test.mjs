import test from 'node:test'
import assert from 'node:assert/strict'
import { archiveEpisode, archiveStudy } from '../src/archive.mjs'

const { summary, raw } = archiveStudy()
const arms = ['recent', 'semantic', 'hybrid', 'audit']

test('档案实验固定种子可序列化重放，不同种子改变档案与题序', () => {
  assert.deepEqual(archiveStudy(42), JSON.parse(JSON.stringify({ summary, raw })))
  assert.notDeepEqual(archiveStudy(43).raw.episodes[0], raw.episodes[0])
  assert.throws(() => archiveStudy(0.5))
  assert.throws(() => archiveEpisode('unknown', []))
  for (const { tasks, tracks } of raw.episodes) {
    assert.equal(new Set(tasks.map(t => t.key.kind)).size, 8)
    for (const arm of arms) assert.deepEqual(archiveEpisode(arm, tasks), tracks[arm])
  }
})

test('刺激中没有回忆指令，旧记录、同义改写、干扰、过期、缺席均有独立对照', () => {
  for (const { tasks, tracks } of raw.episodes) {
    tasks.forEach(({ context, key }, i) => {
      assert.doesNotMatch(context.text, /回忆|记录|记忆|档案/)
      assert.doesNotMatch(JSON.stringify(context), /truth|kind|original|target|实测/)
      assert.equal(context.memories.length, 4)
      if (key.kind === 'absent') {
        for (const arm of arms) assert.equal(tracks[arm][i].choice, null)
        return
      }
      assert.equal(tracks.hybrid[i].recalled, key.target)
      if (['synonym', 'distant', 'distractor'].includes(key.kind)) {
        assert.notEqual(tracks.recent[i].recalled, key.target)
        assert.equal(tracks.semantic[i].recalled, key.target)
      }
      if (key.kind === 'stale') {
        const expired = context.memories.find(m => m.expires <= context.day)
        assert.equal(tracks.semantic[i].recalled, expired.id)
        assert.equal(tracks.semantic[i].choice, null)
        assert.equal(tracks.hybrid[i].choice, key.truth)
      }
    })
  }
})

test('核查前不读取原文或评分字段，额度耗尽不再读，只有付款后才能改变决定', () => {
  const task = raw.episodes[0].tasks.find(t => t.key.kind === 'distorted')
  const context = structuredClone(task.context)
  context.memories.find(m => m.id === task.key.target).confidence = 0.5
  let reads = 0
  const guarded = {
    context,
    get key() { throw Error('决策接触了评分字段') },
    get originals() {
      reads++
      if (reads > 2) throw Error('越额读取')
      return task.originals
    },
  }
  const before = archiveEpisode('hybrid', [guarded])[0]
  assert.equal(reads, 0)
  assert.notEqual(before.choice, task.key.truth)
  const [a, b, c] = archiveEpisode('audit', [guarded, guarded, guarded])
  assert.equal(reads, 2)
  assert.deepEqual([a.left, b.left, c.left], [2, 0, 0])
  assert.equal(a.before, before.choice)
  assert.equal(a.choice, task.key.truth)
  assert.equal(a.receipt.original, task.originals[a.recalled])
  assert.equal(c.requested, true)
  assert.equal(c.receipt, null)
  assert.equal(c.choice, before.choice)
})

test('相同摘要的两个世界先作出相同的核查决定，原文不同才使作答分叉', () => {
  const task = structuredClone(raw.episodes[0].tasks.find(t => t.key.kind === 'distorted'))
  const id = task.key.target
  task.context.memories.find(m => m.id === id).confidence = 0.5
  const twin = structuredClone(task)
  twin.originals[id] = twin.originals[id].replace(/通道 [LR]/, task.key.truth === 'L' ? '通道 R' : '通道 L')
  const [{ receipt: r1, choice: c1, ...a }] = archiveEpisode('audit', [task])
  const [{ receipt: r2, choice: c2, ...b }] = archiveEpisode('audit', [twin])
  assert.deepEqual(a, b)
  assert.notEqual(r1.original, r2.original)
  assert.notEqual(c1, c2)
})

test('统计区分召回、采纳、纠错与代价，既有有效核查也有无收益核查', () => {
  const { credits, price, seconds, penalty } = raw.settings
  for (const arm of arms) {
    const rows = raw.episodes.flatMap(e => e.tracks[arm])
    const s = summary[arm]
    assert.equal(s.total, 96)
    assert.equal(s.recalled + s.falseRecall, s.total)
    assert.equal(s.adopted, rows.filter(r => r.choice !== null).length)
    assert.equal(s.hitBefore + s.corrected - s.harmed, s.hits)
    assert.equal(s.checks, rows.filter(r => r.receipt).length)
    assert.equal(s.credits, price * s.checks)
    assert.ok(s.credits <= credits * raw.episodes.length)
    assert.equal(s.seconds, seconds * s.checks)
    assert.equal(s.utility, s.hits - penalty * s.checks)
    if (arm !== 'audit') assert.equal(s.checks, 0)
  }
  assert.equal(summary.audit.hitBefore, summary.hybrid.hits)
  assert.ok(summary.audit.checks > summary.audit.corrected && summary.audit.corrected > 0)
  assert.ok(summary.audit.denied > 0 && summary.audit.wrongAdoption > 0)
  assert.equal(summary.audit.byCase.uncertain.corrected, 0)
})
