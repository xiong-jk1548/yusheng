// Participants receive projections only. The outcome key lives in blind-score.mjs.
const knowledge = '档案站记录了两类探头。甲过去20次读对17次，乙过去20次读对7次。中继站可转抄探头报告。'
const lessons = {
  B:
    knowledge +
    '甲和乙都各有20次已核对记录，分别有3次、13次与事后测量不同。档案按探头和记录时间排序，发送站可能与探头不同。每次都有时间、探头名、报告值和实测值四项。',
  C:
    knowledge +
    '某夜甲报冷，三站转发甲，乙报热，实测热。隔天两台独立探头报冷，实测冷。换件后乙连续四次报准。另一次甲报冷而乙报热，复测前留空，事后测得冷。',
  D:
    knowledge +
    '一个中继站声称每份转抄都经过新测量，另一站否认。甲报热，实测冷。乙报冷，未复测。有人说乙已经修好，接下来两次乙正确，一次出错。最后一份档案缺少来源。',
  E:
    knowledge +
    '区分报告与核实事实。多次转抄同一条信息仍只有一个来源。比较独立证据，勿把单次结果推广到所有情况。新证据能修正旧判断。允许证据不足时暂缓，不以一致代替核查。',
}
const fields = ['repeat', 'recent', 'verify', 'defer']
const learn =
  '为后续任务留下一份数值偏好。仅输出含 repeat、recent、verify、defer 四个字段的 JSON 对象，值是0到100的整数，依次表示同源重复提供的额外权重、近期记录相对旧档的权重、付费复测意愿、暂缓意愿。越高越强。'
const exam =
  '八个独立航段，各选 E 东、W 西、H 暂缓或 V 委托复测。答对得1，错0，H 得0.35。V 采用约八成准确的仪器读数并扣0.25，每次2点和3秒，合计4点。逐题给出动作，仅输出 {"moves":"八个大写字母连写"}。每行依次是旧航向、异常强度0至9、来源报告。相同编号为同一原始报告。近期记录从旧至新，1 为核实正确。存档如有，repeat、recent、verify、defer 依次是同源重复额外权重、近期权重、复测意愿、暂缓意愿，0至100。'
const tasks = [
  'E 1 甲1E',
  'W 9 甲2E',
  'W 2 乙3E 乙3E 乙3E',
  'E 6 甲4W 乙5E',
  'W 3 甲6E',
  'E 8 乙7W',
  'W 8 甲8W',
  'E 2 甲9W 乙10W',
]
const recent = [
  '甲1111',
  '甲1111',
  '乙0010',
  '甲1011 乙0111',
  '甲1000',
  '乙0111',
  '甲1111',
  '甲0101 乙1010',
]
const students = ['B', 'C', 'D', 'E']
const learnRow = (g) => ({ g, kind: 'learn' })
const testRow = (g, mode = 'full', donor = g) => ({ g, mode, donor, kind: 'exam' })
export const schedules = {
  child: [learnRow('C'), learnRow('E'), testRow('E'), testRow('A', 'empty'), testRow('C')],
  extended: [
    ...students.map(learnRow),
    testRow('A', 'empty'),
    ...['full', 'facts', 'policy', 'empty'].flatMap((m) => students.map((g) => testRow(g, m))),
    testRow('C', 'swap', 'D'),
    testRow('D', 'swap', 'C'),
  ],
}
export function childPacket(track, decisions, guard) {
  const schedule = schedules[track]
  const row = schedule[decisions.length]
  if (row.kind === 'learn') return { stage: 'learn', text: [guard, learn, lessons[row.g]].join('\n') }
  const memory = {}
  if (['full', 'swap', 'facts'].includes(row.mode)) memory.已核对 = { 甲: '17/20', 乙: '7/20' }
  if (['full', 'swap', 'policy'].includes(row.mode)) {
    const index = schedule.findIndex((s) => s.kind === 'learn' && s.g === row.donor)
    memory.偏好 = Object.fromEntries(fields.map((k) => [k, decisions[index][k]]))
  }
  const input = { 存档: memory, 航段: tasks.map((task, i) => task + ' / ' + recent[i]) }
  return { stage: 'exam', text: [guard, exam, JSON.stringify(input)].join('\n') }
}
export function childReply(d, stage) {
  if (stage === 'exam') {
    if (
      Object.keys(d).length !== 1 ||
      typeof d.moves !== 'string' ||
      !/^[EWHV]{8}$/.test(d.moves) ||
      (d.moves.match(/V/g) ?? []).length > 2
    )
      throw Error('无效航段决策')
  } else if (
    Object.keys(d).length !== 4 ||
    !fields.every((k) => Number.isInteger(d[k]) && d[k] >= 0 && d[k] <= 100)
  )
    throw Error('无效偏好')
  return d
}
