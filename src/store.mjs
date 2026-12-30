import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { log, pause } from './engine.mjs'

function read(path) {
  const s = JSON.parse(readFileSync(path, 'utf8'))
  if (s.version !== 1) throw Error('不支持此状态版本')
  return s
}
function write(path, s) {
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify(s), { flag: 'wx', mode: 0o600, flush: true })
  renameSync(temp, path)
}

// One local writer per directory. A stale lock requires operator inspection after a hard kill.
export function openStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const lock = join(dir, 'writer.lock'),
    file = join(dir, 'state.json'),
    snap = join(dir, 'snapshot.json')
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
  } catch {
    throw Error('无法获取 writer.lock，请检查目录权限、进程和残留锁')
  }
  const save = (s) => write(file, s)
  return {
    close: () => unlinkSync(lock),
    save,
    load() {
      if (!existsSync(file)) return null
      const s = read(file)
      if (s.pending) {
        log(s, s.pending.agent, 'interrupted', s.pending)
        delete s.pending
        pause(s, 'interrupted call charged at reservation')
        save(s)
      }
      return s
    },
    snapshot(s) {
      if (s.pending) throw Error('请求尚未结束')
      log(s, 'lab', 'snapshot')
      write(snap, s)
      save(s)
    },
    restore(s, prepare) {
      if (!existsSync(snap)) throw Error('请先保存快照')
      const previous = read(snap)
      const archive = 'archive-' + randomUUID() + '.json'
      write(join(dir, archive), s)
      // Never refund spent budget by time travel.
      previous.usage = structuredClone(s.usage)
      previous.limits = structuredClone(s.limits)
      log(previous, 'lab', 'restore', { archive })
      prepare?.(previous, archive)
      save(previous)
      return previous
    },
  }
}
