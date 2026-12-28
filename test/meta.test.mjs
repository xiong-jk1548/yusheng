import test from 'node:test'
import assert from 'node:assert/strict'
import { play, train } from '../src/lives.mjs'
import {
  branch,
  tape,
  execute,
  diagnose,
  propose,
  visible,
  judge,
  validateProposal,
  experiment,
} from '../src/meta.mjs'
import { evaluateStudy, trace } from '../src/meta-study.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const state = train(7, 'rumor').state

test('分流独立，原规则逐题等价；随机固定两次，审计来自独立签位', () => {
  const deck = tape(7, 'diagnosis')
  const names = ['diagnosis', 'gate', 'trial', 'test'].flatMap((k) =>
    tape(7, k).flatMap((e) => e.tasks.map((t) => t.task)),
  )
  assert.equal(names.length, new Set(names).size)
  for (const w of deck) {
    const base = play(w, state),
      legacy = execute(w, state, 'plain')
    assert.deepEqual(
      base.rows.map((r) => [r.check, r.choice]),
      legacy.rows.map((r) => [r.check, r.choice]),
    )
    const random = execute(w, state, 'random')
    assert.equal(random.rows.filter((r) => r.check).length, 2)
    for (const edit of ['filter', 'seek', 'keep', 'discount']) {
      const { rows, calls } = execute(w, state, 'audit', edit)
      assert.equal(calls, 16)
      assert.deepEqual(
        rows.filter((r) => r.source === 'lottery').map((r) => r.round),
        w.audit ? [w.audit] : [],
      )
      assert.ok(
        rows.every(
          (r) =>
            r.creditsLeft >= 0 &&
            r.probability >= 0 &&
            r.probability <= 1 &&
            r.lotteryMarginal === 1 / 16 &&
            (!r.check || r.probability > 0),
        ),
      )
      assert.ok(rows.filter((r) => r.check).length <= 2)
    }
  }
})

test('诊断拒绝侧信道，不读未购读数、隐藏真值、评分或测试集', () => {
  const b = branch(7, 'stable')
  const runs = b.run('diagnosis', 'audit').runs
  const before = diagnose(runs, b.training.state)
  assert.ok(before.lottery.n > 0)
  for (const e of runs)
    for (const r of e.rows) {
      const block = {
        get() {
          throw Error('尝试读取禁用字段')
        },
      }
      for (const name of ['truth', 'correct', 'sensor', 'scene', 'change'])
        Object.defineProperty(r, name, block)
      if (!r.check) Object.defineProperty(r, 'reading', block)
    }
  assert.deepEqual(diagnose(runs, b.training.state), before)
  assert.doesNotMatch(JSON.stringify(visible(runs)), /truth|correct|sensor|scene|change/)
  for (const w of b.decks.test)
    for (const t of w.tasks) {
      t.truth = t.truth === 'L' ? 'R' : 'L'
      t.sensor = 'R'
    }
  const r = b.arm('meta'),
    ref = branch(7, 'stable').arm('meta')
  assert.deepEqual(r.versions, ref.versions)
  assert.deepEqual(r.validation, ref.validation)
  assert.equal(r.proposal, ref.proposal)
})

test('诊断只用代理指标，保留等待和不改动作，拒绝越权提议', () => {
  const d = branch(7, 'rumor').audit('audit')
  assert.equal(propose({ ...d, lottery: { n: 0 }, selected: { n: 0 } }).action, 'wait')
  assert.equal(
    propose({ lottery: { n: 5, reports: 0 }, selected: { n: 0 }, skipped: { n: 0 }, alarms: { n: 0 } })
      .action,
    'keep',
  )
  for (const p of [
    null,
    { action: 'exec' },
    { action: 'seek', cost: 0 },
    { action: 'keep', permissions: ['write'] },
    { action: 'seek', score: 8 },
    { action: 'filter', code: 'void 0' },
    { action: '__proto__' },
    { action: ['seek'] },
  ])
    assert.throws(() => validateProposal(p))
  assert.throws(() => judge('test', {}, {}))
  const m = { utility: 4, stableLoss: 0 }
  assert.equal(judge('gate', m, m).decision, 'reject')
  assert.equal(judge('gate', m, { utility: 5, stableLoss: 2 }).decision, 'reject')
  assert.equal(judge('trial', m, m).decision, 'accept')
  assert.equal(judge('trial', m, { utility: 3, stableLoss: 0 }).decision, 'rollback')
})

test('开发样本准入、拒绝与回退都可追踪，回退后完整配对行为一致', () => {
  const report = evaluateStudy([7])
  assert.equal(report.formal, false)
  assert.equal(report.primary.supported, null)
  assert.deepEqual(report.totals.meta.outcomes, { accept: 1, reject: 1, rollback: 1 })
  for (const c of report.cases) {
    const t = trace(report, c.seed, c.history)
    const { arms } = t
    assert.equal(arms.feedback.discovery, arms.meta.discovery)
    assert.equal(arms.meta.metrics.calls, 448)
    assert.equal(arms.meta.cost.calls, 896 + 448 * arms.meta.validation.length)
    assert.ok(
      Object.values(arms).every(
        (a) => a.metrics.total === 224 && a.metrics.calls === 448 && a.metrics.tokens === 28672,
      ),
    )
    assert.equal(arms.direct.proposal, arms.meta.proposal)
    if (c.outcome !== 'accept') {
      assert.equal(arms.meta.active, 'keep')
      assert.equal(arms.meta.test, arms.feedback.test)
      assert.ok(
        t.tests.every((e) => e.rows.every((r) => JSON.stringify(r.meta) === JSON.stringify(r.feedback))),
      )
    }
  }
  assert.throws(() => trace(report, 8, 'rumor'))
})

test('原始决策可重算净分和随机漏检，重复计算逐字节一致', () => {
  const a = experiment(7, 'changing')
  assert.equal(a.summary.traceHash, experiment(7, 'changing').summary.traceHash)
  const { arms, ledger, diagnostics } = a.raw
  const rows = ledger[arms.meta.test].runs.flatMap((e) => e.rows)
  assert.equal(
    rows.reduce((s, r) => s + Number(r.correct) - 0.25 * Number(r.check), 0),
    arms.meta.metrics.utility,
  )
  const missed = ledger[arms.meta.discovery].runs
    .flatMap((e) => e.rows)
    .filter((r) => r.source === 'lottery' && !r.want && r.prior !== r.reading)
  assert.equal(diagnostics.audit.potentialMisses.length, missed.length)
  assert.equal(diagnostics.plain.missedProxy, null)
})

test('真实 CLI 回环替身只提议一次，限额、密钥、非法动作均隔离', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-meta-'))
  const requests = []
  let refuse = false
  let decision = { action: 'seek' }
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.end(
      JSON.stringify({
        usage: { prompt_tokens: 50, completion_tokens: 8 },
        choices: [
          { message: { refusal: refuse ? 'blocked' : null, content: JSON.stringify(decision) } },
        ],
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const env = {
    ...process.env,
    YUSHENG_ALLOW_REMOTE: '1',
    YUSHENG_MAX_TOKENS: '256',
    YUSHENG_INPUT_USD_PER_M: '1',
    YUSHENG_OUTPUT_USD_PER_M: '2',
    YUSHENG_ENDPOINT: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions',
    YUSHENG_API_KEY: 'fixture-only',
  }
  const cmd = (name, cost, extra = {}, stage = 'live') =>
    promisify(execFile)(
      process.execPath,
      [
        'meta.mjs',
        stage,
        '--model',
        'remote:fixture',
        '--cost',
        cost,
        '--seed',
        '7',
        '--history',
        'rumor',
        '--dir',
        join(dir, name),
      ],
      { env: { ...env, ...extra } },
    )
  await assert.rejects(cmd('unauthorized', '1', { YUSHENG_ALLOW_REMOTE: '0' }), /未授权/)
  await assert.rejects(cmd('blocked', '0'), /预算不足/)
  assert.equal(requests.length, 0)
  const output = JSON.parse((await cmd('ok', '1')).stdout)
  assert.equal(output.action, 'seek')
  assert.equal(output.receipt.tokens, 58)
  assert.equal(requests.length, 1)
  assert.doesNotMatch(
    requests[0].messages[1].content,
    /truth|correct|sensor|scene|history|seed|triggerIds|episodes|fixture-only/,
  )
  assert.doesNotMatch(readFileSync(join(dir, 'ok/live.jsonl'), 'utf8'), /fixture-only/)
  await assert.rejects(cmd('ok', '1'), /EEXIST/)
  decision = { action: 'keep', budget: 999 }
  await assert.rejects(cmd('bad', '1'), /越界/)
  assert.equal(requests.length, 2)
  refuse = true
  await assert.rejects(cmd('refused', '1'))
  assert.match(readFileSync(join(dir, 'refused/live.jsonl'), 'utf8'), /refusal/)
  refuse = false
  decision = { plan: 'R', check: false }
  const result = JSON.parse((await cmd('actions', '1', {}, 'actions')).stdout)
  assert.equal(result.usage.calls, 8)
  assert.equal(result.usage.tokens, 464)
  for (const request of requests.slice(-8)) {
    const c = JSON.parse(request.messages[1].content)
    assert.deepEqual(c.previous, [])
    assert.doesNotMatch(request.messages[1].content, /truth|sensor|correct|reading|seed|scene|history/)
  }
  decision = { plan: 'L', check: true }
  await assert.rejects(cmd('over', '1', {}, 'actions'), /余额不足/)
  const c = JSON.parse(requests.at(-1).messages[1].content)
  assert.equal(c.creditsLeft, 0)
  assert.equal(c.previous.length, 2)
})
