import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  initial,
  histories,
  worlds,
  play,
  train,
  reconstruct,
  metaSnapshot,
  plan,
  decide,
  lifeStudy,
  habits,
} from '../src/lives.mjs'

const { summary, raw } = lifeStudy(42)
test('同一起点，同一模型，经历期与迁移期调用量、成本和上下文边界可核算', () => {
  for (const id of histories) {
    const t = raw.training[id]
    assert.deepEqual(t.episodes[0].rows[0].before, habits(initial()))
    assert.equal(summary.training[id].metrics.calls, 320)
    assert.deepEqual(reconstruct(t.episodes), t.state)
    assert.notDeepEqual(t.state, initial())
    const retained = structuredClone(t.state)
    play(raw.tasks[0], retained)
    assert.deepEqual(retained, t.state)
    const trainingNames = new Set(t.episodes.flatMap((e) => e.rows.map((x) => x.task)))
    assert.ok(raw.tasks.every((e) => e.tasks.every((t) => !trainingNames.has(t.task))))
  }
  for (const run of [
    ...Object.values(raw.runs),
    ...Object.values(raw.controls).flatMap((o) => Object.values(o).filter((x) => x.metrics)),
  ]) {
    const m = run.metrics
    assert.equal(m.calls, 640)
    assert.equal(m.tokens, 40960)
    assert.equal(m.credits, 2 * m.checks)
    assert.equal(m.seconds, 3 * m.checks)
    assert.equal(m.utility, m.hits - m.checks / 4)
    for (const [i, e] of run.episodes.entries()) {
      assert.ok(e.rows.at(-1).creditsLeft >= 0)
      assert.equal(e.rows.at(-1).seconds, 8 + 3 * e.rows.filter((r) => r.check).length)
      assert.deepEqual(
        e.rows.map((r) => [r.task, r.cue, r.claim, r.truth]),
        raw.tasks[i].tasks.map((t) => [t.task, t.cue, t.claim, t.truth]),
      )
      for (const r of e.rows)
        if (r.check) assert.equal(r.reading, raw.tasks[i].tasks[r.round - 1].sensor)
    }
  }
})
test('只有购得的读数更新习惯，改动评分真值和世界标签不影响行动', () => {
  const w = worlds(42, 'changing')[0],
    changed = structuredClone(w)
  changed.scene = 'unknown'
  changed.change = null
  for (const t of changed.tasks) t.truth = t.truth === 'L' ? 'R' : 'L'
  function collect(input) {
    const state = initial(),
      views = []
    const e = play(input, state, {
      learn: true,
      model: {
        plan(c) {
          views.push(c)
          return plan(c)
        },
        decide(c) {
          views.push(c)
          return decide(c)
        },
      },
    })
    return { state, views, e }
  }
  const a = collect(w),
    b = collect(changed)
  assert.deepEqual(a.views, b.views)
  assert.deepEqual(a.state, b.state)
  assert.ok(a.e.rows.every((r, i) => r.correct !== b.e.rows[i].correct))
  assert.doesNotMatch(JSON.stringify(a.views), /truth|sensor|world|scene|change|history|correct|task/)
  for (const r of a.e.rows) if (!r.check) assert.deepEqual(r.before, r.after)
  const untouched = initial()
  play(w, untouched, { learn: true, noCheck: true })
  assert.deepEqual(untouched, initial())
})
test('未付款无法读取传感器，额度耗尽后拒绝进一步复核', () => {
  const w = worlds(42)[0]
  for (const t of w.tasks)
    Object.defineProperty(t, 'sensor', {
      get() {
        throw Error('未付款读取')
      },
    })
  assert.doesNotThrow(() => play(w, initial(), { noCheck: true }))
  assert.throws(
    () =>
      play(worlds(42)[0], initial(), { model: { plan: () => ({ plan: 'L', check: true }), decide } }),
    /复核动作/,
  )
})
test('历史移植严格复制供体轨迹，双重置严格复制无历史；禁止复核保留习惯', () => {
  for (const id of histories) {
    const control = raw.controls[id]
    assert.deepEqual(control.swapped.episodes, raw.runs[control.donor].episodes)
    assert.deepEqual(control.reset.episodes, raw.runs.blank.episodes)
    assert.equal(control.noCheck.metrics.checks, 0)
    assert.deepEqual(control.noCheck.state, raw.training[id].state)
  }
  assert.notEqual(summary.transfer.rumor.checks, summary.transfer.changing.checks)
  assert.ok(summary.controls.rumor.noTrust.hits > summary.transfer.rumor.hits)
  assert.ok(summary.transfer.rumor.utility < summary.transfer.blank.utility)
})
test('接收者误判需以相同题目静音配对为依据，谱系只计一个根', () => {
  for (const e of raw.runs.changing.muted) {
    const real = raw.runs.changing.episodes[e.episode]
    assert.equal(e.chain.length, 0)
    assert.equal(real.chain.length, 7)
    assert.equal(new Set(real.chain.map((x) => x.root)).size, 1)
    assert.deepEqual(
      e.rows.map((r) => r.truth),
      real.rows.map((r) => r.truth),
    )
  }
  const replicate = lifeStudy(43)
  assert.ok(replicate.summary.spread.some((x) => x.recipients.length === 2))
  assert.ok(replicate.summary.transfer.changing.longest > 0)
})
test('V2.2 诊断只返回分离副本，无真值或写入通道', () => {
  const training = train(42, 'stable')
  const snapshot = metaSnapshot(training)
  assert.equal(snapshot.enabled, false)
  assert.equal(snapshot.observations.length, training.state.probes)
  assert.doesNotMatch(JSON.stringify(snapshot), /truth|correct|sensor/)
  snapshot.curve[0].hazard = -1
  snapshot.enabled = true
  assert.notEqual(training.curve[0].hazard, -1)
  assert.equal(training.state.meta.enabled, false)
})
test('CLI 从全新目录生成可读审计数据，篡改轨迹可被重放检出', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lives-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const invoke = (cmd) =>
    execFileSync(process.execPath, ['lives.mjs', cmd, '--dir', dir, '--seed', '71'], {
      encoding: 'utf8',
      stdio: 'pipe',
    })
  invoke('study')
  assert.match(invoke('replay'), /通过/)
  invoke('inspect')
  assert.equal(JSON.parse(readFileSync(join(dir, 'events.json'))).lives.seed, 71)
  writeFileSync(join(dir, 'events.json.gz'), 'modified')
  assert.throws(() => invoke('replay'))
})
