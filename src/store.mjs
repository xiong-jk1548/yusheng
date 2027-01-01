import {
  openSync,
  closeSync,
  fsyncSync,
  fstatSync,
  lstatSync,
  linkSync,
  readlinkSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from 'node:fs'
import { hostname } from 'node:os'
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

// This is a local, cooperative lock. Do not recover across machines or containers.
function owner(pid) {
  let namespace = null
  if (process.platform === 'linux') {
    try {
      namespace = readlinkSync('/proc/self/ns/pid')
    } catch {
      // Keep ordinary writes available, but disable automated recovery.
    }
  }
  return { pid, host: hostname(), platform: process.platform, namespace }
}

export function recoverLock(dir, expected) {
  const pid = Number(expected)
  if (!dir || !Number.isInteger(pid) || pid < 1 || pid > 2147483647 || String(pid) !== expected)
    throw Error('请指定本机目录 --dir 与锁内的正整数 --pid')
  const local = owner(pid)
  if (local.platform === 'linux' && !local.namespace) throw Error('无法确认 PID 命名空间')
  const lock = join(dir, 'writer.lock')
  const guard = join(dir, 'writer.recover.lock')
  // Pin the inode and exclude other recoverers in one operation. A live writer
  // can close normally and its successor can acquire a different inode.
  linkSync(lock, guard)
  try {
    const pinned = lstatSync(guard, { bigint: true })
    if (
      !pinned.isFile() ||
      pinned.nlink !== 2n ||
      pinned.size > 4096n ||
      (process.getuid && pinned.uid !== BigInt(process.getuid())) ||
      readFileSync(guard, 'utf8') !== JSON.stringify(local)
    )
      throw Error('锁属主、格式、环境或 PID 不匹配')
    try {
      process.kill(pid, 0)
      throw Error('写入进程仍在运行')
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
    const current = lstatSync(lock, { bigint: true })
    if (current.dev !== pinned.dev || current.ino !== pinned.ino || current.nlink !== 2n)
      throw Error('写入锁已更换')
    unlinkSync(lock)
  } finally {
    unlinkSync(guard)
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
    writeFileSync(fd, JSON.stringify(owner(process.pid)))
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
