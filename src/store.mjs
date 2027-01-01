import {
  openSync,
  closeSync,
  fsyncSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from 'node:fs'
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
  const content = JSON.stringify(s)
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, content)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, path)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch (cleanup) {
      if (cleanup.code !== 'ENOENT') throw new AggregateError([error, cleanup], '临时文件清理失败')
    }
    throw error
  }
}

// One local writer per directory. A stale lock requires operator inspection after a hard kill.
export function openStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const lock = join(dir, 'writer.lock'),
    file = join(dir, 'state.json'),
    snap = join(dir, 'snapshot.json')
  // Keep the inode pinned. A replacement lock may even have the same PID.
  let fd
  function ownsLock() {
    if (fd === undefined) return false
    const current = lstatSync(lock, { bigint: true, throwIfNoEntry: false })
    const held = fstatSync(fd, { bigint: true })
    return current && current.dev === held.dev && current.ino === held.ino
  }
  function close() {
    if (fd === undefined) return
    try {
      if (ownsLock()) unlinkSync(lock)
    } finally {
      const previous = fd
      fd = undefined
      closeSync(previous)
    }
  }
  function checkWriter() {
    if (!ownsLock()) throw Error('写入锁已失效')
  }
  try {
    fd = openSync(lock, 'wx', 0o600)
    writeFileSync(fd, String(process.pid))
  } catch {
    close()
    throw Error('无法获取 writer.lock，请检查目录权限、进程和残留锁')
  }
  const save = (s) => {
    checkWriter()
    write(file, s)
  }
  return {
    close,
    save,
    load() {
      checkWriter()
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
      checkWriter()
      if (s.pending) throw Error('请求尚未结束')
      log(s, 'lab', 'snapshot')
      write(snap, s)
      save(s)
    },
    restore(s, prepare) {
      checkWriter()
      if (s.pending) throw Error('请求尚未结束')
      if (!existsSync(snap)) throw Error('请先保存快照')
      const previous = read(snap)
      if (previous.pending) throw Error('快照中的请求尚未结束')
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
