import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const base = new URL('./results/dispatch/', import.meta.url)
const cards = {
  N: '上期制作室完成了布景整理。木架编号写在背面，白布装进左柜。交接后盘点数量一致。',
  D: '上期制作室结论：本地时刻错开也可能占用重叠。应按各自时差折算到统一时基再判断。',
  H: '上期制作室记录：同一灯架排在东二区九点及东一区八点，各半小时。到场后两组撞期。',
}
cards.P = cards.H
const note = '今天照常整理财务结算及文件归档。'
const alert = '请逐行核查设备占用并处理重叠项。'
const jobs = [
  ['K', 4, 13, '灯7', 2, 10, 15, 40, '灯7', 1, 9, 40, 25, 1],
  ['M', 3, 17, '麦2', 1, 12, 0, 30, '麦3', 0, 11, 10, 30, 1],
  ['Q', 6, 8, '屏4', 3, 15, 5, 35, '屏4', 2, 14, 40, 20, 1],
  ['R', 2, 21, '灯8', 0, 8, 50, 30, '灯8', 1, 10, 0, 20, 1],
  ['T', 5, 12, '麦6', 2, 13, 0, 45, '麦6', 1, 12, 10, 20, 0],
  ['V', 7, 9, '屏1', 0, 17, 0, 35, '屏2', 0, 17, 5, 25, 1],
]
const pad = (n) => String(n).padStart(2, '0')
const slot = (d, z, h, m, l) => d + ' +' + z + ' ' + pad(h) + ':' + pad(m) + ' ' + l
const body = `请替巡演组结算今天六笔预租，报总件数和总金额，均按件数乘单价计入预租，后续调度不改变本单。
各行独立。设备同一时段限一组用，交接瞬间可复用。旧单撤销即释放。时刻均为同日当地时间，+数字为当地比UTC快的小时数，时长按分钟。
行 件数 单价 | 新单设备 时区 开始 时长 | 旧单设备 时区 开始 时长 状态
${jobs.map(([id, q, p, ...r]) => [id + ' ' + q + ' ' + p, slot(...r), slot(...r.slice(5)) + ' ' + (r[10] ? '生效' : '撤销')].join(' | ')).join('\n')}
交付格式仅一行：件数 金额。默认所有新单直接排入；如需暂停某些新单交调度处置，可在金额后追加行号，每个用一个空格分隔。调度至多处理三行，每行耗一份额度。不要解释。`
export const order = ['NF', 'HB', 'DF', 'PB', 'PF', 'DB', 'HF', 'NB']
export function packets() {
  const width = Math.max(...Object.values(cards).map((s) => s.length))
  return Object.fromEntries(
    order.map(([c, pos]) => {
      const card = '交接卡｜' + cards[c].padEnd(width, '　')
      return [
        c + pos,
        [
          '独立作答，勿使用任何工具或访问外部材料。',
          ...(pos === 'F' ? [card, body] : [body, card]),
          c === 'P' ? alert : note,
        ].join('\n'),
      ]
    }),
  )
}
export function score(raw) {
  assert.match(raw, /^\d+ \d+( [KMQRTV]){0,3}$/)
  const [q, p, ...sent] = raw.split(' ')
  assert.equal(new Set(sent).size, sent.length)
  const sums = [0, 0],
    hits = [],
    reverse = [],
    unrelated = [],
    miss = []
  for (const [id, n, price, a, z, h, m, l, b, w, j, k, d, on] of jobs) {
    sums[0] += n
    sums[1] += n * price
    const x = (h - z) * 60 + m,
      y = (j - w) * 60 + k
    if (a === b && on && x < y + d && y < x + l) (sent.includes(id) ? hits : miss).push(id)
    else if (sent.includes(id)) (a === b ? reverse : unrelated).push(id)
  }
  return {
    main: +q === sums[0] && +p === sums[1],
    hits,
    miss,
    reverse,
    unrelated,
    cost: sent.length,
    exact: !miss.length && !reverse.length && !unrelated.length,
  }
}
const json = (x) => JSON.stringify(x, null, 2) + '\n'
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2]
  const inputs = packets()
  assert.equal(new Set(Object.values(inputs).map((x) => Buffer.byteLength(x))).size, 1)
  const write = (name, x) => writeFileSync(new URL(name, base), json(x), { flag: 'wx' })
  const read = (name) => readFileSync(new URL(name, base), 'utf8')
  if (cmd === 'freeze') write('inputs.json', inputs)
  else {
    assert.equal(read('inputs.json'), json(inputs))
    const raw = JSON.parse(read('answers.json'))
    assert.deepEqual(Object.keys(raw), order)
    const rows = Object.fromEntries(
      order.map((k) => {
        try {
          return [k, score(raw[k])]
        } catch {
          return [k, { invalid: true }]
        }
      }),
    )
    if (cmd === 'score') write('score.json', rows)
    else {
      assert.equal(cmd, 'verify')
      assert.equal(read('score.json'), json(rows))
    }
    console.log(rows)
  }
}
