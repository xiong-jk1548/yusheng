import { enqueue, hypothesize } from './engine.mjs'

export function random(seed) {
  let n = seed >>> 0
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296
}

export function task(s, id, topic, label, answer, delay = 0, learn = true) {
  enqueue(s, id, {
    type: 'task',
    topic,
    text: label + ' · ' + topic + ' · 选择 L 或 R',
    answer,
    delay,
    learn,
  })
}
export function event(s, id, type, topic, text, delay = 0) {
  enqueue(s, id, { type, topic, text, delay })
}

export function populate(s, days = 7) {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw Error('天数应为 1–365')
  const rand = random(s.seed + s.seq)
  for (let day = 0; day < days; day++) {
    const start = day * 86400
    const topic = ['蓝星', '雾灯', '银环', '潮汐'][day % 4]
    const answer = rand() < 0.5 ? 'R' : 'L'
    const first = day % 2 ? 'b' : 'a',
      second = day % 2 ? 'a' : 'b'
    if (!day && s.time === 0) hypothesize(s, second, topic, answer === 'R' ? 'L' : 'R')
    task(s, first, topic, '校准望远镜', answer, start)
    event(s, second, 'environment', topic, '露台收到新信号', start + 2)
    if (s.mode === 'D') {
      event(s, second, 'discuss', topic, '报告初步判断', start + 5)
      event(s, first, 'discuss', topic, '分享校准结果', start + 10)
    }
    task(s, second, topic, '为巡航器选航道', answer, start + 20)
    event(s, second, 'goal', topic, '检查尚未完成的观测记录', start + 40)
    event(s, first, 'timer', topic, '夜间休息窗口', start + 80)
  }
}
