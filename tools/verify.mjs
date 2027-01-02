import { fileURLToPath } from 'node:url'
import { manifest, compare } from './verification.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
switch (process.argv[2]) {
  case 'scores':
    compare(root, 'facts.mjs', 'results/fact-raw', 'results/fact-score.json')
    compare(root, 'notice.mjs', 'results/notice-raw', 'results/notice-score.json')
    console.log('2 replay outputs match byte for byte')
    break
  case 'files':
    console.log(manifest(root), 'SHA-256 entries verified')
    break
  default:
    throw Error('Expected scores or files')
}
