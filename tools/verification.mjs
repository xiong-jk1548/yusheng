import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function manifest(root) {
  const lines = readFileSync(join(root, 'SHA256SUMS'), 'utf8')
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
  const seen = new Set()
  for (const line of lines) {
    const [, expected, file] = /^([a-f0-9]{64})  (.+)$/.exec(line) ?? []
    if (
      !file ||
      /[:\\]/.test(file) ||
      file.split('/').some((p) => !p || p === '..' || p === '.') ||
      seen.has(file)
    )
      throw Error('Malformed or duplicate SHA256SUMS entry')
    seen.add(file)
    const actual = createHash('sha256')
      .update(readFileSync(join(root, file)))
      .digest('hex')
    if (actual !== expected) throw Error('Checksum mismatch: ' + file)
  }
  return seen.size
}

export function compare(root, script, input, expected) {
  const child = spawnSync(process.execPath, [script, 'replay', input], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 16 * 1024 * 1024,
  })
  if (child.error) throw child.error
  if (child.status !== 0) throw Error('Replay failed: ' + script)
  if (!readFileSync(join(root, expected)).equals(child.stdout))
    throw Error('Replay bytes differ: ' + expected)
}
