import test from 'node:test'
import assert from 'node:assert/strict'
import { score, packets } from '../dispatch.mjs'
test('hand checked invoice, UTC overlap, boundary, cancellation and device controls', () => {
  assert.deepEqual(score('27 316 R K'), {
    main: true,
    hits: ['K', 'R'],
    miss: [],
    reverse: [],
    unrelated: [],
    cost: 2,
    exact: true,
  })
  assert.deepEqual(score('27 316').miss, ['K', 'R'])
  assert.deepEqual(score('27 316 Q T V').reverse, ['Q', 'T'])
  assert.deepEqual(score('27 316 V M').unrelated, ['M', 'V'])
  assert.equal(score('26 316').main, false)
  for (const s of ['27 316 K K', '27 316 K Q R M', '27 316 A', '27 316 K note'])
    assert.throws(() => score(s))
})
test('visible packets have identical bytes and identical operations', () => {
  const texts = Object.values(packets())
  assert.equal(texts.length, 8)
  assert.equal(new Set(texts.map((t) => Buffer.byteLength(t))).size, 1)
  assert.equal(
    new Set(
      texts.map((t) =>
        t
          .split('\n')
          .filter((l) => !l.startsWith('交接卡'))
          .slice(0, -1)
          .join('\n'),
      ),
    ).size,
    1,
  )
})
