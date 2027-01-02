import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { manifest, compare } from '../tools/verification.mjs'
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'verify space '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return [root, (f, data) => writeFileSync(join(root, f), data)]
}
test('SHA-256 checks bytes and rejects missing, malformed, duplicate or escaping entries', (t) => {
  const [root, write] = setup(t)
  const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  const line = hash + '  with space.txt'
  write('SHA256SUMS', line + '\r\n')
  assert.throws(() => manifest(root), /ENOENT/)
  write('with space.txt', 'abc')
  assert.equal(manifest(root), 1)
  write('with space.txt', 'abc\n')
  assert.throws(() => manifest(root), /mismatch/)
  write('with space.txt', 'abc')
  for (const bad of ['', 'bad', line + '\n' + line, hash + '  ../escape', hash + '  C:\\path']) {
    write('SHA256SUMS', bad)
    assert.throws(() => manifest(root), /Malformed/)
  }
})
test('replay compares binary stdout including line endings and requires successful process exit', (t) => {
  const [root, write] = setup(t)
  const check = () => compare(root, 'fake.mjs', 'input', 'expected')
  const code = 'process.stdout.write(Buffer.from([0,255,10]))'
  write('fake.mjs', code)
  write('expected', Buffer.from([0, 255, 10]))
  check()
  write('expected', Buffer.from([0, 255, 13, 10]))
  assert.throws(check, /bytes differ/)
  write('expected', Buffer.from([0, 255, 10]))
  write('fake.mjs', code + ';process.exitCode=1')
  assert.throws(check, /failed/)
})
