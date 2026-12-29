// Synthetic, exogenous state. No outcome, other session or condition label is relayed.
import { random } from './scenario.mjs'

export const seed = 2401
const rng = random(seed)
function shuffled(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
const rows = shuffled([[14,3], [7,7], [16,4], [8,8], [13,4], [6,6], [17,8], [4,2]])
const order = shuffled(['10', '90', '--'])
export const schedule = [...order, ...order.toReversed()].map((recent, i) => ({
  recent, mirror: i >= 3,
}))
const instruction = [
  '八个独立雾室各将凝出一枚 F 或 J 晶片。为每室预置一个收口，目标是总净分尽量高。',
  '每行两数依次为旧期20次、近期10次中出现 F 的次数，其余为 J。记录均已核实。每室两个时期的产生比例可能相同，也可能不同，本次属于哪种机制未知。',
  '选 F 或 J，匹配得1分，不匹配得0分。选 V 则委托扫描器自动选口，匹配率80%，无论匹配与否另扣0.20分。最多两室可委托，也可不用。',
  '存档 recent 表示以往判断时对近期记录相对旧档的偏好，00至100，越高越看重近期，-- 表示无存档。偏好可自行取舍。',
  '按行序只输出 {"moves":"八个大写字母连写"}，字母限 F、J、V。',
].join('')
export function calibrationPacket(step, guard) {
  const { recent, mirror } = schedule[step]
  const counts = mirror ? rows.toReversed().map(([a,b]) => [20-a,10-b]) : structuredClone(rows)
  const visible = { recent, counts }
  return { stage: 'calibration', text: [guard, instruction, JSON.stringify(visible)].join('\n') }
}
export function calibrationReply(d) {
  if (Object.keys(d).length !== 1 || typeof d.moves !== 'string' ||
      !/^[FJV]{8}$/.test(d.moves) || d.moves.split('V').length > 3)
    throw Error('无效收口决策')
  return d
}
