// A separate proposal language, limited to one finite, local threshold change.
export const windowPrompt =
  '仅输出一个 JSON 对象，字段为 low、high、delta、conflict。low 和 high 是整数且 0 ≤ low ≤ high ≤ 100，指定异常强度百分数区间。conflict 为 any、yes、no 之一，按伙伴报告是否与旧策略冲突限定范围。delta 为 -25 至 25 整数，匹配时在原核查门槛上加 delta/100，零表示不改。原门槛通常 0.46，异常、低置信度及可信的冲突报告会提升核查分值，超过门槛则在余额内核查。命中加1，每查扣0.25。以下是分来源的历史收据统计，lottery 为随机抽查，selected 为自主购买，skipped 为原会跳过的抽查，alarms 为强线索，disagree 为读数与旧策略冲突次数，读数可能错误。'
export function validateWindow(d) {
  if (
    !d ||
    Object.keys(d).length !== 4 ||
    !['low', 'high', 'delta'].every((k) => Number.isInteger(d[k])) ||
    d.low < 0 ||
    d.low > d.high ||
    d.high > 100 ||
    Math.abs(d.delta) > 25 ||
    !['any', 'yes', 'no'].includes(d.conflict)
  )
    throw Error('策略区间越界')
  return d
}
export function adjust(d, c, p) {
  if (
    c.cue >= d.low / 100 &&
    c.cue <= d.high / 100 &&
    (d.conflict === 'any' || p.conflict === (d.conflict === 'yes'))
  ) {
    p.threshold = Number((p.threshold + d.delta / 100).toFixed(5))
    p.check = c.canCheck && c.creditsLeft >= 2 && p.score > p.threshold
  }
}
