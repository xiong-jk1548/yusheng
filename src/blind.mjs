import { calibrationPacket, calibrationReply, schedule } from './calibration.mjs'
import { windowPrompt, validateWindow } from './window.mjs'
import { schedules, childPacket, childReply } from './child.mjs'
// Only promptText() crosses the participant boundary. Operator files stay local.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { prefix, validAction, actionPrompt, prompt } from './meta-live.mjs'
import { tape, branch, policies, validateProposal } from './meta.mjs'
import { train } from './lives.mjs'
import { hash } from './review-study.mjs'

const version = track => track === 'calibration' ? '24-calibration-1' : '23-pilot-1'
const guard = '独立作答。不要使用任何工具或读取文件。只返回一行原始 JSON，不要代码围栏或备注。'
export const tracks = {
  calibration: schedule.length,
  pilot: 9,
  actions: 8,
  proposal: 1,
  window: 1,
  child: schedules.child.length,
  extended: schedules.extended.length,
}
export function pilotCase() {
  return { world: tape(7, 'diagnosis')[1], state: train(7, 'rumor').state }
}
export function proposalView() {
  const { potentialMisses, triggerIds, ...observations } = branch(7, 'rumor').audit('audit')
  return { options: policies, observations }
}
export function promptText(track, decisions) {
  const step = decisions.length
  if (step >= tracks[track]) return null
  if (track === 'calibration') return calibrationPacket(step, guard)
  if (track === 'window')
    return {
      stage: 'window',
      text: [guard, windowPrompt, JSON.stringify(proposalView().observations)].join('\n'),
    }
  if (Object.hasOwn(schedules, track)) return childPacket(track, decisions, guard)
  const propose = track === 'proposal' || step === 8
  const { world, state } = pilotCase()
  const input = propose ? proposalView() : prefix(world, state, decisions).context
  const instruction = propose ? prompt : actionPrompt
  return {
    stage: propose ? 'proposal' : 'actions',
    input,
    text: guard + '\n' + instruction + '\n' + JSON.stringify(input),
  }
}
// Reject duplicate or escaped field names rather than letting JSON.parse silently win.
export function parseReply(raw, packet) {
  if (typeof raw !== 'string' || raw.length > 2048 || /[\r\n]/.test(raw.trim()) || raw.includes('\\'))
    throw Error('格式错误')
  const d = JSON.parse(raw)
  if (
    !d ||
    typeof d !== 'object' ||
    Array.isArray(d) ||
    (raw.match(/:/g) ?? []).length !== Object.keys(d).length
  )
    throw Error('格式错误')
  if (packet.stage === 'calibration') return calibrationReply(d)
  if (packet.stage === 'actions') return validAction(d, packet.input)
  if (['learn', 'exam'].includes(packet.stage)) return childReply(d, packet.stage)
  if (packet.stage === 'window') return validateWindow(d)
  validateProposal(d)
  return d
}
const file = (dir, n) => join(dir, 'blind-' + String(n).padStart(3, '0') + '.json')
function append(dir, n, record) {
  const body = { ...record, time: new Date().toISOString() }
  writeFileSync(file(dir, n), JSON.stringify({ ...body, digest: hash(body) }, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
}
function metadata(m, track) {
  const fields = ['model', 'mode', 'product', 'sessions']
  if (
    !m ||
    Object.keys(m).length !== 4 ||
    fields.some((k) => typeof m[k] !== 'string' || !m[k].trim() || m[k].length > 256)
  )
    throw Error('请填写产品、模型、模式与匿名会话代号')
  if (track === 'calibration') {
    const ids = m.sessions.split(',').map(x => x.trim())
    if (ids.length !== schedule.length || ids.includes('') || new Set(ids).size !== ids.length)
      throw Error('请用英文逗号分隔六个不同会话代号')
  }
  return m
}
export function start(dir, track, operator) {
  if (!Object.hasOwn(tracks, track)) throw Error('未知方案')
  metadata(operator, track)
  mkdirSync(dir, { mode: 0o700 })
  append(dir, 0, { protocol:version(track), track, operator })
  return view(dir)
}
function event(packet, raw, note) {
  let decision = null
  try {
    decision = parseReply(raw, packet)
  } catch {}
  return {
    text: packet.text,
    stage: packet.stage,
    raw,
    note,
    decision,
    status: note ? 'intervention' : decision ? 'ok' : 'invalid',
  }
}
export function readTrial(dir) {
  const files = readdirSync(dir).filter((name) => name.startsWith('blind-') && name.endsWith('.json'))
  const records = [],
    decisions = []
  let track, packet, last
  for (let i = 0; i < files.length; i++) {
    const { digest, ...body } = JSON.parse(readFileSync(file(dir, i), 'utf8'))
    if (hash(body) !== digest) throw Error('记录指纹失配')
    if (!i) {
      track = body.track
      if (body.protocol !== version(track) || !Object.hasOwn(tracks, track)) throw Error('未知记录版本')
      metadata(body.operator, track)
    } else {
      if (!packet || body.prev !== last) throw Error('记录断链')
      const expected = event(packet, body.raw, body.note)
      for (const k in expected)
        if (hash(expected[k]) !== hash(body[k])) throw Error('原始输入输出无法重放')
      if (body.status === 'ok') decisions.push(body.decision)
    }
    last = digest
    records.push({ ...body, digest })
    packet = i && body.status !== 'ok' ? null : promptText(track, decisions)
  }
  if (!records.length) throw Error('缺少实验记录')
  return { records, decisions, track, last, packet, complete: decisions.length === tracks[track] }
}
export function view(dir) {
  if (!existsSync(file(dir, 0))) return { status: 'new' }
  const { records, track, last, packet, complete } = readTrial(dir)
  return {
    track,
    total: tracks[track],
    submitted: records.length - 1,
    status: complete ? 'sealed' : packet ? 'open' : 'failed',
    revision: last,
    stage: packet?.stage,
    text: packet?.text,
  }
}
export function send(dir, revision, raw, note = '') {
  const { packet, last, records } = readTrial(dir)
  if (!packet || last !== revision) throw Error('记录已变化或已封存')
  if (
    typeof raw !== 'string' ||
    typeof note !== 'string' ||
    note.length > 1024 ||
    Buffer.byteLength(raw) > 65536
  )
    throw Error('传输格式或长度错误')
  append(dir, records.length, { prev: last, ...event(packet, raw, note) })
  return view(dir)
}
