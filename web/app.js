const $ = (id) => document.getElementById(id)
const sections = {
  logs: '活动时间线',
  memories: '记忆库',
  changes: '自我变化',
  messages: '伙伴原话',
  summaries: '经验总结',
  results: '对照实验',
}
const mode = { A: '仅当前情境', B: '持久记忆', C: '记忆、自我与反思', D: '记忆、自我、反思与交流' }
const kinds = {
  wake: '唤醒',
  decision: '决策',
  result: '任务结果',
  usage: '用量',
  pause: '暂停',
  resume: '恢复',
  snapshot: '保存快照',
  restore: '回到快照',
  act: '行动',
  wait: '等待',
  rest: '休息',
  end: '结束',
  accept: '接受',
  reject: '拒绝',
  hold: '保留',
  verify: '待验证',
  event: '事件',
  message: '伙伴消息',
  judgment: '判断',
  hypothesis: '推测',
  lesson: '经验',
  task: '任务',
  feedback: '反馈',
  discuss: '讨论',
  memory: '记忆',
  goal: '目标',
  timer: '计时',
  environment: '环境',
  hearsay: '转述',
  report: '转述',
  focus: '回忆上限',
  strategy: '策略',
  ability: '能力',
  interests: '兴趣',
  habits: '习惯',
  preferences: '偏好',
  goals: '目标',
  changes: '自我变化',
  summaries: '经验总结',
  messages: '伙伴原话',
  budget: '预算',
  error: '错误',
  revision: '可信度调整',
  switch: '切换模型',
  undo: '撤回变更',
  self: '自主形成',
  prior: '先验',
  simulator: '模拟环境',
  operator: '手动操作',
  'model error': '模型错误',
  'reserve exceeded': '用量超出预留',
}
const fields = {
  id: '编号',
  time: '模拟秒',
  agent: '伙伴',
  kind: '类型',
  to: '接收者',
  topic: '情境',
  text: '文本',
  source: '来源',
  confidence: '可信度',
  links: '关联记录',
  value: '取值',
  evidence: '证据',
  claim: '主张',
  before: '变更前',
  after: '变更后',
  basis: '依据',
  trigger: '触发',
  recalled: '唤起',
  used: '采用',
  action: '行动',
  stance: '态度',
  choice: '选择',
  answer: '答案',
  correct: '命中',
  field: '字段',
  tokens: 'Token',
  cost: '费用 (USD)',
  model: '模型',
  note: '备注',
  patch: '状态提议',
  summary: '总结',
  decision: '决策',
  wake: '唤醒',
  message: '消息',
  strategy: '当前策略',
  strategyChange: '策略变更',
  replyTo: '回复原文',
  cue: '提醒记忆',
  target: '调整对象',
  expires: '过期时刻',
  reason: '原因',
  event: '事件编号',
  task: '任务',
  learn: '提供反馈',
  focus: '回忆上限',
}
const records = new Map()
const revisions = new Map()
const history = []
let state,
  serialized,
  busy = false,
  online = false,
  refreshing = false
let section = 'logs',
  actor = '',
  limit = 32
const num = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 8 })
const fmt = (value) => (typeof value === 'number' ? num.format(value) : (value ?? '—'))
const stringify = (value) => (typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—'))
const label = (key) => (Object.hasOwn(kinds, key) ? kinds[key] : stringify(key))
const who = (id) => (id === 'a' || id === 'b' ? '伙伴 ' + id.toUpperCase() : '系统')
const refs = [
  'recalled',
  'used',
  'basis',
  'links',
  'evidence',
  'decision',
  'wake',
  'message',
  'strategyChange',
  'replyTo',
  'target',
  'cue',
]
const array = (val) => (Array.isArray(val) ? val : [val])
const time = (n) => 'T+' + fmt(n) + ' s'

function el(tag, text, cls) {
  const element = document.createElement(tag)
  if (text != null) element.textContent = text
  if (cls) element.className = cls
  return element
}
function button(text, click, cls = 'link') {
  const b = el('button', text, cls)
  b.type = 'button'
  b.onclick = click
  return b
}
function badge(id) {
  return el('span', who(id), 'badge ' + id)
}
function readable(v) {
  if (Array.isArray(v)) return v.join('、') || '暂无'
  if (v && typeof v === 'object') {
    return (
      Object.entries(v)
        .map(([k, x]) => k + ' ' + stringify(x))
        .join(' · ') || '暂无'
    )
  }
  return fmt(v)
}

function renderMetrics() {
  const results = state.logs.filter((x) => x.kind === 'result')
  const metrics = [
    ['任务命中', results.filter((x) => x.correct).length, results.length],
    ...[
      ['calls', '模型调用'],
      ['tokens', 'Token'],
      ['cost', '费用 · USD'],
    ].map(([key, name]) => [name, state.usage[key], state.limits[key]]),
  ]
  $('metrics').replaceChildren(
    ...metrics.map(([name, val, max]) => {
      const box = el('div', null, 'metric')
      const progress = el('progress')
      progress.setAttribute('aria-label', name)
      progress.max = max || 1
      progress.value = val || 0
      if (max && val >= max && name !== '任务命中') progress.className = 'full'
      box.append(el('p', name), el('strong', fmt(val)), el('span', ' / ' + fmt(max)), progress)
      return box
    }),
  )
}

function renderSide() {
  $('agents').replaceChildren(
    ...Object.entries(state.agents).map(([id, { model, self, relations }]) => {
      const box = el('div', null, 'agent')
      const row = el('div', null, 'row')
      row.append(
        badge(id),
        el('strong', model),
        button('筛选记录', () => {
          section = 'logs'
          actor = id
          switchTab()
          $('tabs').scrollIntoView()
        }),
      )
      const dl = el('dl')
      for (const [key, val] of Object.entries(self ?? {})) {
        if (Array.isArray(val) && !val.length) continue
        dl.append(el('dt', label(key)), el('dd', readable(val)))
      }
      const social = Object.entries(relations).map(([other, n]) => who(other) + ' · ' + n + ' 条')
      dl.append(el('dt', '收到消息'), el('dd', social.join('、') || '暂无'))
      const details = el('details')
      details.append(el('summary', '完整自我模型'), el('pre', JSON.stringify(self, null, 2)))
      box.append(row, dl, details)
      return box
    }),
  )
  $('count').textContent = state.queue.length
  const next = [...state.queue].sort((a, b) => a.at - b.at).slice(0, 6)
  $('queue').replaceChildren(
    ...next.map((e) => {
      const box = el('div', null, 'event')
      box.append(
        el('time', time(e.at)),
        badge(e.agent),
        el('p', [label(e.type), e.topic].filter(Boolean).join(' · ')),
      )
      return box
    }),
  )
  if (!next.length) $('queue').append(el('p', '队列已清空', 'empty'))
  if (next.length < state.queue.length) $('queue').append(el('small', '仅显示最近 6 项', 'muted'))
}

function reference(id) {
  const match = records.get(id)
  if (!match) return el('span', stringify(id), 'muted')
  const b = button('#' + id + ' ' + label(match.record.kind ?? match.table), () => inspect(id), 'ref')
  b.title = match.record.text ?? match.record.topic ?? ''
  return b
}
function inspect(id) {
  if (!records.has(id)) return
  const { table, record } = records.get(id)
  history.push(id)
  $('title').textContent = '#' + id + ' · ' + label(record.kind ?? table)
  $('back').hidden = history.length < 2
  const dl = el('dl')
  for (const [key, val] of Object.entries(record)) {
    const dd = el('dd')
    if (refs.includes(key) && val != null && array(val).length) dd.append(...array(val).map(reference))
    else dd.textContent = stringify(val)
    dl.append(el('dt', Object.hasOwn(fields, key) ? fields[key] : key), dd)
  }
  $('content').replaceChildren(dl)
  const linked = [...records.values()].filter(({ record: r }) =>
    refs.some((k) => array(r[k]).includes(id)),
  )
  if (linked.length) {
    $('content').append(el('h3', '引用此记录的后续活动'), ...linked.map((x) => reference(x.record.id)))
  }
  if (!$('detail').open) $('detail').showModal()
  $('detail').scrollTop = 0
  $('close').focus()
}
$('close').onclick = () => $('detail').close()
$('detail').onclose = () => {
  history.length = 0
}
$('back').onclick = () => {
  history.pop()
  inspect(history.pop())
}

function describe(r) {
  if (section === 'changes') return [label(r.field), readable(r.before) + ' → ' + readable(r.after)]
  if (section === 'messages') return ['发给' + who(r.to) + (r.claim ? ' · 主张 ' + r.claim : ''), r.text]
  if (r.kind === 'revision') return ['可信度调整至 ' + fmt(r.confidence), r.reason]
  if (section === 'memories') {
    const origin = ['a', 'b'].includes(r.source) ? who(r.source) : label(r.source)
    const current = revisions.get(r.id)
    return [
      r.kind === 'judgment' ? label(r.text) : r.text,
      '来源 ' +
        origin +
        ' · 可信度 ' +
        fmt(r.confidence) +
        (current ? ' → ' + fmt(current.confidence) : '') +
        (r.expires <= state.time ? ' · 已过期' : ''),
    ]
  }
  if (section === 'summaries') return [r.text]
  switch (r.kind) {
    case 'wake':
      return [
        '触发依据 · ' + label(r.trigger) + ' · 唤起 ' + (r.recalled?.length ?? 0) + ' 条记忆',
        r.text,
      ]
    case 'result':
      return [
        (r.correct ? '命中' : '未命中') +
          ' · 选择 ' +
          stringify(r.choice) +
          ' / 答案 ' +
          stringify(r.answer),
      ]
    case 'decision':
      return [
        [label(r.action), r.choice && '选择 ' + r.choice, r.stance && label(r.stance)]
          .filter(Boolean)
          .join(' · '),
        [r.strategy && '当前策略 ' + r.strategy, r.note].filter(Boolean).join(' · '),
      ]
    case 'pause':
      return [label(r.reason)]
    case 'usage':
      return [[r.model, fmt(r.tokens) + ' Token', fmt(r.cost) + ' USD'].filter(Boolean).join(' · ')]
    default:
      return [r.text ?? r.note ?? r.reason ?? r.error]
  }
}
function renderRecord(r) {
  const row = el('article', null, 'record ' + r.agent)
  const top = el('div', null, 'top')
  top.append(badge(r.agent), el('time', time(r.time)))
  if (r.kind) top.append(el('strong', label(r.kind)))
  if (r.topic) top.append(el('span', r.topic))
  top.append(button('#' + r.id + ' 详情 ↗', () => inspect(r.id)))
  row.append(top)
  const [title, body] = describe(r)
  const tone = r.kind === 'result' ? (r.correct ? 'good' : 'bad') : ''
  if (title) row.append(el('h3', title, tone))
  if (body) row.append(el('p', body))
  for (const key of refs) {
    if (r[key] == null || !array(r[key]).length) continue
    const div = el('div')
    div.append(el('small', fields[key] + '  ', 'muted'), ...array(r[key]).map(reference))
    row.append(div)
  }
  return row
}

function renderStream() {
  if (!state || section === 'results') return
  const rows =
    section === 'memories'
      ? [...state.memories, ...(state.revisions ?? [])].sort((a, b) => a.id - b.id)
      : state[section]
  const kind = $('kind')
  const previous = kind.value
  const types = [...new Set(rows.map((r) => r.kind).filter(Boolean))]
  kind.hidden = !types.length
  kind.replaceChildren(new Option('全部类型', ''), ...types.map((t) => new Option(label(t), t)))
  kind.value = types.includes(previous) ? previous : ''
  for (const b of $('people').children) b.setAttribute('aria-pressed', b.dataset.agent === actor)
  const query = $('query').value.trim().toLowerCase()
  const matches = rows
    .filter(
      (r) =>
        (!actor || r.agent === actor || r.to === actor) &&
        (!kind.value || kind.value === r.kind) &&
        (!query ||
          ('#' + r.id + ' ' + label(r.kind) + ' ' + JSON.stringify(r)).toLowerCase().includes(query)),
    )
    .reverse()
  $('heading').textContent = matches.length + ' 条记录 · 最新在前 · 点击编号追溯来源'
  $('stream').replaceChildren(...matches.slice(0, limit).map(renderRecord))
  if (!matches.length)
    $('stream').append(el('p', rows.length ? '没有符合筛选的记录' : '暂无记录', 'empty'))
  $('more').hidden = matches.length <= limit
}
function resetStream() {
  limit = 32
  renderStream()
}
$('kind').onchange = $('query').oninput = resetStream
$('more').onclick = () => {
  limit += 32
  renderStream()
}
for (const id of ['', 'a', 'b']) {
  const b = button(
    id ? who(id) : '全部',
    () => {
      actor = id
      resetStream()
    },
    '',
  )
  b.dataset.agent = id
  $('people').append(b)
}

async function request(path, method = 'GET') {
  const res = await fetch('/' + path, { method, headers: { 'X-Lab': '1' }, cache: 'no-store' })
  const data = await res.json()
  if (!res.ok || data.error) throw Error(data.error ?? res.statusText)
  return data
}
function table(caption, headers, rows) {
  const box = el('div', null, 'table-box')
  const grid = el('table')
  grid.createCaption().textContent = caption
  const head = grid.createTHead().insertRow()
  for (const title of headers) head.append(el('th', title))
  const body = grid.createTBody()
  for (const row of rows) {
    const tr = body.insertRow()
    row.forEach((value, i) => {
      const cell = el(i ? 'td' : 'th')
      cell.append(value)
      tr.append(cell)
    })
  }
  box.append(grid)
  return box
}

function reportSummary({ lives: l, ablation, social: s, retrieval, continuity: c }) {
  const ratio = ({ hits, total }) => hits + '/' + total
  const yes = (flag) => (flag ? '是' : '否')
  const card = (title, ...content) => {
    const box = el('section', null, 'finding')
    box.append(el('h2', title), ...content)
    return box
  }
  const entries = Object.entries(ablation)
  const totals = entries.map(([key, row]) => {
    const score = el('div', ratio(row) + ' · ' + fmt((100 * row.hits) / row.total) + '%', 'score')
    const bar = el('progress')
    bar.setAttribute('aria-label', key + ' 组命中率')
    bar.max = row.total
    bar.value = row.hits
    score.append(bar)
    return [key + ' · ' + mode[key], score, fmt(row.calls), fmt(row.tokens), fmt(row.cost)]
  })
  const groups = entries.map(([key, row]) => [
    key,
    ...['recent', 'expired', 'partner', 'shift'].map((group) => ratio(row[group])),
  ])
  const variants = {
    related: '相关',
    irrelevant: '无关',
    false: '错误推测',
    expired: '已过期',
    corrected: '已纠正',
  }
  const memoryRows = Object.entries(retrieval).map(([key, r]) => [
    variants[key] ?? key,
    r.recalled.length,
    r.used.length,
    r.choice,
    el('span', r.correct ? '命中' : '未命中', r.correct ? 'good' : 'bad'),
  ])
  const cards = el('div', null, 'report')
  cards.append(
    el(
      'p',
      '本报告来自独立的离线规则模拟。结果只验证程序如何使用历史、反馈和消息，不能据此推断真实模型的认知能力。',
      'scope',
    ),
    card(
      '01　相同模型，不同人生',
      el(
        'p',
        '两位伙伴收到相反的历史反馈，再完成相同的新任务。' +
          l.pairs +
          ' 对测试中，双方有 ' +
          l.disagree +
          ' 对选择不同。共 ' +
          l.tests +
          ' 次选择，其中 ' +
          l.followsHistory +
          ' 次符合各自的历史。',
      ),
    ),
    card(
      '02　认知机制消融',
      table('新任务命中情况与全程开销', ['模式', '命中率', '调用', 'Token', 'USD'], totals),
      el(
        'p',
        '四组使用相同测试题和预算上限。表中列出实际模拟调用次数，Token 为规则计量值，包含学习及交流等开销。',
        'muted',
      ),
      table('分情境命中数 / 题数', ['组别', '近期', '过期', '伙伴独有', '规则反转'], groups),
      el('p', '当规则反转，保留下来的策略也可能误导后续判断。'),
    ),
    card(
      '03　相互塑造',
      el(
        'p',
        '伙伴 B 听到未经验证的传言前后，选择从 ' +
          s.original +
          ' 变为 ' +
          s.afterRumor +
          '。' +
          s.rounds +
          ' 轮中双方有 ' +
          s.agreement +
          ' 轮意见相同。独立复测前，双方合计命中 ' +
          ratio(s.early) +
          '，复测后命中 ' +
          ratio(s.late) +
          '。',
      ),
      el(
        'p',
        '关闭交流时，同样两段各命中 ' + ratio(s.control.early) + ' 和 ' + ratio(s.control.late) + '。',
      ),
      el(
        'p',
        '共 ' +
          s.messages +
          ' 条消息，接受有证据的主张 ' +
          s.supportedAccepts +
          ' 次，无证据的主张 ' +
          s.unsupportedAccepts +
          ' 次，拒绝 ' +
          s.dissent +
          ' 次。另一个情境中能否保留正确的独立判断？' +
          yes(s.independentCorrect) +
          '。',
      ),
    ),
    card(
      '04　跨会话认知唤起',
      table('重载状态后，每种条件各测一次', ['条件', '唤起数', '采用数', '选择', '结果'], memoryRows),
      el('p', '每次测试都加入无关记录。即使唤起并采用记忆，也可能因记忆错误而选错。'),
    ),
    card(
      '05　认知连续性',
      el(
        'p',
        '序列化重载后状态一致（' +
          yes(c.preserved) +
          '），继续运行的轨迹一致（' +
          yes(c.identicalContinuation) +
          '），待办已重新唤醒（' +
          yes(c.goalResumed) +
          '）。',
      ),
      table(
        '伙伴 B 换用另一套模拟规则',
        ['线索', '原规则', '替换后'],
        ['熟悉', '陌生'].map((text, i) => [text, c.original[i], c.swapped[i]]),
      ),
      el(
        'p',
        '更换规则后自我模型一致（' +
          yes(c.sameState) +
          '）。收到的消息数按来源统计为 ' +
          Object.entries(c.relationships)
            .map(([key, n]) => who(key) + ' ' + n + ' 条')
            .join('、') +
          '。',
      ),
    ),
  )
  return cards
}

async function showReport() {
  $('heading').textContent = '加载中…'
  $('stream').replaceChildren()
  try {
    const report = await request('results')
    if (section !== 'results') return
    $('heading').textContent = '独立实验报告 · ' + report.model + ' · 种子 ' + report.seed
    const raw = el('details')
    raw.append(el('summary', '查看原始 JSON 和重放校验值'), el('pre', JSON.stringify(report, null, 2)))
    $('stream').replaceChildren(raw)
    $('stream').prepend(reportSummary(report))
  } catch (error) {
    if (section === 'results') $('heading').textContent = '读取报告失败 · ' + error.message
  }
}
function switchTab() {
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.table === section)
  document.querySelector('.filters').hidden = section === 'results'
  document.querySelector('.columns').classList.toggle('report-view', section === 'results')
  $('kind').value = $('query').value = ''
  $('more').hidden = true
  if (section === 'results') showReport()
  else resetStream()
}
for (const [key, name] of Object.entries(sections)) {
  const b = button(
    name,
    () => {
      section = key
      switchTab()
    },
    '',
  )
  b.dataset.table = key
  $('tabs').append(b)
}

function render() {
  records.clear()
  revisions.clear()
  state.revisions = (state.revisions ?? []).map((r) => ({ ...r, kind: 'revision' }))
  for (const record of state.revisions) {
    records.set(record.id, { table: 'revisions', record })
    revisions.set(record.target, record)
  }
  for (const table of Object.keys(sections)) {
    if (table !== 'results') for (const record of state[table]) records.set(record.id, { record, table })
  }
  $('clock').textContent = time(state.time)
  $('mode').textContent = '模式 ' + state.mode + ' · ' + mode[state.mode] + '　种子 ' + state.seed
  $('status').textContent = state.paused ? '已暂停' : '手动推进'
  $('status').classList.toggle('paused', state.paused)
  $('toggle').dataset.op = state.paused ? 'resume' : 'pause'
  $('toggle').textContent = state.paused ? '解除暂停' : '暂停'
  renderMetrics()
  renderSide()
  renderStream()
}
function updateControls() {
  for (const b of document.querySelectorAll('[data-op]')) {
    b.disabled = busy || !online || (b.dataset.op === 'step' && (state.paused || !state.queue.length))
  }
}
function notice(text, bad = false) {
  $('notice').textContent = text
  $('notice').classList.toggle('bad', bad)
}
async function refresh() {
  if (refreshing) return
  refreshing = true
  try {
    const next = await request('state')
    const raw = JSON.stringify(next)
    if (raw !== serialized) {
      if ($('detail').open) $('detail').close()
      state = next
      render()
      serialized = raw
    }
    if (!online) notice('在此手动推进，每步处理一个事件')
    online = true
    $('connection').textContent = '本地已连接'
    $('connection').className = 'online'
  } catch (error) {
    online = false
    $('connection').textContent = '连接中断'
    $('connection').className = 'offline'
    notice('读取失败 · ' + error.message, true)
  } finally {
    refreshing = false
    updateControls()
  }
}
const actions = {
  snapshot: '保存快照',
  restore: '回到快照',
  pause: '暂停',
  resume: '解除暂停',
  step: '推进一步',
}
async function operate(op) {
  if (busy) return
  if (op === 'restore' || op === 'snapshot') {
    const dialog = $('confirm')
    $('question').textContent = actions[op] + '？'
    $('warning').textContent =
      op === 'restore'
        ? '系统会先自动存档当前状态，再恢复快照。预算上限保持不变，已消耗的调用次数、Token 和费用不会退回。'
        : '将当前状态保存为快照，覆盖已有快照。'
    dialog.returnValue = 'cancel'
    dialog.onclose = () => {
      if (dialog.returnValue === 'ok') run(op)
    }
    dialog.showModal()
  } else await run(op)
}
async function run(op) {
  busy = true
  updateControls()
  notice(actions[op] + '…')
  try {
    await request(op, 'POST')
    notice(actions[op] + '完成')
  } catch (error) {
    notice(actions[op] + '失败 · ' + error.message, true)
  } finally {
    busy = false
    await refresh()
    updateControls()
  }
}
for (const b of document.querySelectorAll('[data-op]')) b.onclick = () => operate(b.dataset.op)
switchTab()
refresh()
setInterval(() => {
  if (!document.hidden && !busy) refresh()
}, 3000)

// Read-only replay. This view never sends an action to the running lab.
const arms = {
  never: '从不复核',
  fixed: '定期复核',
  adaptive: '自主复核',
  naive: '自主复核 · 重复计权',
}
const scenes = { stable: '稳定', drift: '漂移', reversal: '反转', noise: '噪声', echo: '同源转述' }
const reviewActions = { choose: '直接选择', check: '主动复核', wait: '等待', pass: '跳过' }
const versionActions = { learn: '采纳', retire: '撤销', restore: '恢复' }
const origins = { calibration: '初始校准', probe: '复核读数', rumor: '传言' }
const percent = (p) => (p == null ? '—' : fmt(Math.round(p * 1000) / 10) + '%')
const decimal = (n) => (typeof n === 'number' ? fmt(Math.round(n * 100) / 100) : '—')

function compareArms(data, settings) {
  const panel = el('section', null, 'panel review-panel')
  const entries = Object.entries(data)
  const overview = entries.map(([key, v]) => [
    arms[key],
    v.hits + '/' + v.total + ' · ' + percent(v.hits / v.total),
    fmt(v.checks),
    fmt(v.credits),
    fmt(v.seconds),
    decimal(v.utility),
    decimal(v.efficiency),
  ])
  const resource = entries.map(([key, v]) => [
    arms[key],
    fmt(v.calls),
    fmt(v.tokens),
    fmt(v.stableWaste),
    fmt(v.wrongReadings),
    fmt(v.wrongSpread) + '/' + fmt(v.exposed),
    fmt(v.corrected) + '/' + fmt(v.changes),
    decimal(v.delay),
  ])
  const byScene = entries.map(([key, v]) => [
    arms[key],
    ...Object.keys(scenes).map((scene) => {
      const group = v.byScene[scene]
      return group.hits + '/' + group.total + ' · ' + group.checks + ' 次'
    }),
  ])
  const extended = el('details')
  extended.append(
    el('summary', '分场景命中、纠错延迟与模拟调用开销'),
    table('各场景命中数 / 题数 · 复核次数', ['策略', ...Object.values(scenes)], byScene),
    table(
      '全程资源与错误传播',
      [
        '策略',
        '调用',
        'Token',
        '稳定期额度消耗',
        '错误读数',
        '与错误传言同向',
        '已纠正 / 变化',
        '平均延迟（题）',
      ],
      resource,
    ),
    el('p', '延迟从环境变化算到首次连续答对两题的起点。未纠正时计入剩余全部题数。', 'muted'),
    el(
      'p',
      '“与错误传言同向”仅统计同源转述场景中接触传言后的选择。该指标不能单独证明传言导致失误，同向选择也可能来自传感器误读。',
      'muted',
    ),
  )
  panel.append(
    el('h2', '复核的代价'),
    table(
      '同一组任务，四种策略',
      ['策略', '命中', '复核次数', '消耗额度', '复核耗时（秒）', '净效用', '每百次决策净效用'],
      overview,
    ),
    el(
      'p',
      '净效用 = 命中数 − ' +
        (settings?.penalty ?? 0.25) +
        ' × 复核次数。重复计权组按伙伴 A 收到同源转述的次数重复计入证据。',
      'muted',
    ),
    extended,
  )
  if (settings)
    panel.querySelector('caption').textContent =
      '每场 ' +
      settings.rounds +
      ' 题，共 ' +
      settings.credits +
      ' 额度。每次复核消耗 ' +
      settings.price +
      ' 额度和 ' +
      settings.seconds +
      ' 秒。'
  return panel
}

function evidence(row) {
  const box = el('section', null, 'lineage')
  box.append(
    el('h3', '证据谱系'),
    el(
      'p',
      '截至本轮共有 ' +
        row.roots.length +
        ' 个根来源、' +
        row.chain.length +
        ' 条传播记录。同一根来源下的转述不构成独立观测。',
      'muted',
    ),
  )
  for (const root of row.roots) {
    const src = el('article', null, 'origin')
    const copies = row.chain.filter((item) => item.root === root.id)
    src.append(
      el('strong', '#' + root.id + ' · ' + (origins[root.source] ?? root.source) + ' → ' + root.value),
      el('span', '权重 ' + fmt(root.weight), 'badge'),
    )
    for (const item of copies) {
      src.append(
        el(
          'p',
          '↳ #' +
            item.id +
            '　' +
            item.from +
            ' → ' +
            item.to +
            (item.parent != null ? '　上游 #' + item.parent : ''),
          'muted',
        ),
      )
    }
    box.append(src)
  }
  return box
}

function reviewRound(row, audit) {
  const box = el('section', null, 'round-view')
  const before = el('div', null, 'review-stage')
  before.append(
    el('h3', '01　决策前'),
    el('strong', '轮初观点 ' + (row.prior ?? '尚未形成')),
    el('p', '线索强度 ' + fmt(row.cue)),
    el('p', '接收本轮信息后置信度 ' + percent(row.beforeConfidence)),
  )
  const during = el('div', null, 'review-stage')
  during.append(
    el('h3', '02　行动与依据'),
    el('strong', reviewActions[row.action] + (row.reading == null ? '' : ' · 读数 ' + row.reading)),
    el('p', row.reason),
    el(
      'p',
      '复核消耗 ' +
        fmt(row.credits) +
        ' 额度 · 额外 ' +
        fmt(row.seconds) +
        ' 秒 · 累计 ' +
        fmt(row.afterTime) +
        ' 秒',
      'muted',
    ),
  )
  const after = el('div', null, 'review-stage')
  after.append(
    el('h3', '03　行动后'),
    el(
      'strong',
      '生效观点 ' +
        (row.active ?? '无') +
        ' · 选择 ' +
        (row.choice ?? reviewActions[row.final] ?? '未作答'),
    ),
    el('p', '置信度 ' + percent(row.confidence)),
    el('span', row.conflict ? '证据冲突' : '无冲突', row.conflict ? 'badge b' : 'badge a'),
  )
  if (row.finalReason && row.finalReason !== row.reason) after.append(el('p', row.finalReason, 'muted'))
  const score = el('div', null, 'review-score')
  score.append(
    el('strong', audit ? '演示对照 · 不计分' : '事后评分'),
    el('span', '答案 ' + row.truth),
    el(
      'strong',
      row.choice == null ? '未作答' : row.correct ? '命中' : '未命中',
      row.correct ? 'good' : 'bad',
    ),
    el('span', '答案仅供评分，决策时不可见。', 'muted'),
  )
  const versions = el('section', null, 'versions')
  versions.append(el('h3', '观点变化与撤销结果'))
  if (!row.versions.length) versions.append(el('p', '本轮无版本变更。', 'muted'))
  for (const v of row.versions) {
    versions.append(
      el(
        'p',
        '#' +
          v.id +
          ' · ' +
          (v.round === 0 ? '初始化 · ' : '') +
          versionActions[v.action] +
          ' ' +
          v.value +
          '　依据 ' +
          (v.basis.includes('operator') ? '人工操作' : readable(v.basis)),
      ),
    )
  }
  versions.append(
    el('p', '当前生效 ' + (row.active ?? '无') + ' · 本轮撤下 ' + (row.retired ?? '无'), 'muted'),
  )
  const stages = el('div', null, 'review-stages')
  stages.append(before, during, after)
  box.append(el('h3', '第 ' + row.round + ' 轮 · ' + row.task), stages, score, versions, evidence(row))
  return box
}

function replayExamples(examples) {
  const panel = el('section', null, 'panel review-panel')
  const buttons = el('div', null, 'review-buttons')
  const description = el('p', null, 'muted')
  const rounds = el('div', null, 'review-rounds')
  const detail = el('div')
  let audit = false
  function showRound(row, index) {
    for (const [i, b] of Array.from(rounds.children).entries())
      b.setAttribute('aria-pressed', i === index)
    detail.replaceChildren(reviewRound(row, audit))
  }
  function showExample(example, index) {
    const manual = example.rows.findIndex((row) =>
      row.versions.some((v) => v.basis.includes('operator')),
    )
    audit = manual >= 0
    for (const [i, b] of Array.from(buttons.children).entries())
      b.setAttribute('aria-pressed', i === index)
    description.textContent = [
      arms[example.arm],
      scenes[example.scene],
      '样本 ' + example.episode,
      '点击轮次查看详情',
    ].join(' · ')
    rounds.replaceChildren(
      ...example.rows.map((row, i) => {
        const change = row.versions.some((v) => v.action === 'restore')
          ? '恢复'
          : i === manual
            ? '撤销'
            : null
        const b = button(
          '第 ' + row.round + ' 轮 · ' + (change ?? reviewActions[row.action]),
          () => showRound(row, i),
          '',
        )
        b.title = row.task
        return b
      }),
    )
    const focus = audit
      ? manual
      : example.rows.findIndex(
          (row) => row.retired != null || row.chain.length || row.action === 'check' || !row.correct,
        )
    if (example.rows.length) showRound(example.rows[Math.max(focus, 0)], Math.max(focus, 0))
    else detail.replaceChildren(el('p', '没有已完成的轮次。', 'empty'))
  }
  examples.forEach((example, i) =>
    buttons.append(button(example.title, () => showExample(example, i), '')),
  )
  panel.append(el('h2', '逐轮回放'), buttons, description, rounds, detail)
  if (examples.length) showExample(examples[0], 0)
  else description.textContent = '暂无已完成的示例。'
  return panel
}

async function viewRoute() {
  const review = location.hash === '#review'
  const lives = location.hash === '#lives'
  const meta = location.hash === '#meta'
  $('meta').hidden = !meta
  $('meta-link').textContent = meta ? '返回实验室' : '策略审计'
  $('lab').hidden = review || lives || meta
  $('review').hidden = !review
  $('lives').hidden = !lives
  $('lives-link').textContent = lives ? '返回实验室' : '三种人生'
  $('review-link').textContent = review ? '返回实验室' : '主动复核'
  if (meta) return showMeta()
  if (lives) return showLives()
  document.title = review ? '主动复核 · 余生' : '余生 · 认知实验室'
  if (!review) return
  $('review-seed').textContent = ''
  $('review-body').replaceChildren(el('p', '正在读取本地回放…', 'empty'))
  try {
    const data = await request('review')
    $('review-seed').textContent =
      '种子 ' + data.seed + ' · ' + data.trials + ' 个配对场次 · ' + data.examples.length + ' 条回放'
    $('review-body').replaceChildren(
      compareArms(data.arms, data.settings),
      replayExamples(data.examples),
    )
  } catch (error) {
    $('review-body').replaceChildren(
      el('p', '读取回放失败 · ' + error.message, 'bad'),
      button('重新读取', viewRoute),
    )
  }
}
$('review-link').onclick = () => {
  location.hash = $('review').hidden ? 'review' : ''
}
$('lives-link').onclick = () => {
  location.hash = $('lives').hidden ? 'lives' : ''
}

// Paired life histories are independent of the two live agents.
const histories = { stable: '平稳经历', changing: '多变经历', rumor: '传言经历', blank: '无经历' }
const lifeOrder = ['stable', 'changing', 'rumor']
const withBlank = [...lifeOrder, 'blank']
const lifeControl = {
  noHazard: '变化估计回到 50%',
  noTrust: '伙伴信任回到 50%',
  noCheck: '禁止复核',
  reset: '两项均回到 50%',
  swapped: '替换习惯',
}
const lifePanel = (title, ...items) => {
  const panel = el('section', null, 'panel review-panel life-panel')
  panel.append(el('h2', title), ...items)
  return panel
}
function habitCurve(curve) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 320 90')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', '变化估计和伙伴信任随场次变化。纵轴从 0 到 100%。')
  function line(cls, points) {
    const path = document.createElementNS(svg.namespaceURI, 'polyline')
    path.setAttribute('points', points)
    path.setAttribute('class', cls)
    svg.append(path)
  }
  for (const y of [5, 45, 85]) line('grid-line', '2,' + y + ' 318,' + y)
  for (const key of ['hazard', 'trust']) {
    line(
      key,
      curve
        .map((point, i) => 2 + (316 * i) / Math.max(1, curve.length - 1) + ',' + (85 - point[key] * 80))
        .join(' '),
    )
  }
  return svg
}

function lifeTraining(training) {
  const cards = el('div', null, 'life-curves')
  for (const key of lifeOrder) {
    const { habits, metrics, curve } = training[key]
    const card = el('article')
    const values = el('div', null, 'life-values')
    values.append(
      el('span', '变化估计 ' + percent(habits.hazard), 'hazard'),
      el('span', '伙伴信任 ' + percent(habits.trust), 'trust'),
    )
    card.append(el('h3', histories[key]), values)
    if (curve.length) {
      card.append(
        habitCurve(curve),
        el('p', '按时间排列的 ' + curve.length + ' 场 · 纵轴 0–100%', 'muted'),
      )
    }
    const valuesTable = el('details')
    valuesTable.append(
      el('summary', '查看逐场数值'),
      table(
        '每场结束时的估计',
        ['编号', '变化估计', '伙伴信任'],
        curve.map((p) => [p.episode, percent(p.hazard), percent(p.trust)]),
      ),
    )
    card.append(
      el('p', '经历期命中 ' + metrics.hits + '/' + metrics.total + ' · 复核 ' + metrics.checks + ' 次'),
      valuesTable,
    )
    cards.append(card)
  }
  return lifePanel(
    '01　习惯如何形成',
    el(
      'p',
      '两项估计都从 50% 开始。只有主动复核时才更新。变化估计看独立读数与原策略不同的比例，伙伴信任看伙伴报告与读数相符的比例。两项都经过平滑处理，读数本身也可能出错。',
      'muted',
    ),
    cards,
  )
}

function lifeTransfer(transfer, penalty) {
  const paired = withBlank.map((key) => [histories[key], transfer[key]])
  const breakdown = el('details')
  breakdown.append(
    el('summary', '分场景结果、纠错延迟与传言干扰'),
    table(
      '每格为命中数 / 题数 · 复核次数',
      ['经历', ...Object.values(scenes)],
      paired.map(([name, v]) => [
        name,
        ...Object.keys(scenes).map((scene) => {
          const m = v.byScene[scene]
          return m.hits + '/' + m.total + ' · ' + m.checks + ' 次'
        }),
      ]),
    ),
    table(
      '纠错与代价',
      ['经历', '已纠正 / 变化', '平均延迟（题）', '平稳损失', '额度', '复核秒数', '调用', 'Token'],
      paired.map(([name, v]) => [
        name,
        v.corrected + '/' + v.changes,
        fmt(v.delay),
        fmt(v.stableLoss),
        v.credits,
        v.seconds,
        v.calls,
        fmt(v.tokens),
      ]),
    ),
    el(
      'p',
      '延迟从变化算到首次连续两题答对的起点，未纠正时计剩余全部题数。平稳损失是平稳场景相对全对且不复核的净分差额。',
      'muted',
    ),
    table(
      '撤销之后的行为 · 仅统计还有下一轮的撤销',
      ['经历', '撤销次数', '下一轮选择不同于撤销策略'],
      paired.map(([name, v]) => [name, v.retired, v.changedAfter]),
    ),
    table(
      '同源转述场景相对配对静音组新增的误判',
      ['经历', '场次', '题数', '最长连续题数'],
      paired.map(([name, v]) => [name, v.wrongEpisodes, v.wrongRounds, v.longest]),
    ),
    el('p', '这里仅测接收者听到传言后的选择，无法据此判断传言在社交网络中的传播范围。', 'muted'),
  )
  return lifePanel(
    '02　迁移到相同的新任务',
    table(
      '保留各自习惯，与无经历组并列比较',
      ['经历', '命中', '命中率', '复核次数', '改对', '改错', '净效用'],
      paired.map(([name, v]) => [
        name,
        v.hits + '/' + v.total,
        percent(v.hits / v.total),
        v.checks,
        v.helped,
        v.harmed,
        fmt(v.utility),
      ]),
    ),
    el(
      'p',
      '迁移期不再更新两项习惯。“改对”和“改错”比较同一轮复核前后的选择。净效用 = 命中数 − ' +
        penalty +
        ' × 复核次数。',
      'muted',
    ),
    breakdown,
  )
}

function optionsBar(items, select, cls, initial = 0) {
  const bar = el('div', null, cls)
  const pick = (i) => {
    Array.from(bar.children).forEach((b, j) => b.setAttribute('aria-pressed', i === j))
    select(i)
  }
  items.forEach((label, i) => bar.append(button(label, () => pick(i), '')))
  if (items.length) pick(initial)
  return bar
}

function lifeControls(controls, transfer) {
  const target = el('div')
  const bar = optionsBar(
    lifeOrder.map((k) => histories[k]),
    (i) => {
      const key = lifeOrder[i]
      const group = controls[key]
      const base = transfer[key]
      const rows = [
        ['保留习惯', base],
        ...Object.entries(lifeControl).map(([k, title]) => [
          k === 'swapped' ? '换用' + histories[group.donor] + '的习惯' : title,
          group[k],
        ]),
      ]
      target.replaceChildren(
        table(
          '净效用差值均以同一经历的原始迁移结果为基准',
          ['处理', '命中', '复核次数', '改对', '改错', '净效用', '差值'],
          rows.map(([name, v]) => {
            const delta = v.utility - base.utility
            return [
              name,
              v.hits + '/' + v.total,
              v.checks,
              v.helped,
              v.harmed,
              fmt(v.utility),
              el(
                'strong',
                (delta > 0 ? '+' : '') + fmt(delta),
                delta > 0 ? 'good' : delta < 0 ? 'bad' : 'muted',
              ),
            ]
          }),
        ),
      )
    },
    'life-controls',
  )
  return lifePanel('03　消融与习惯替换', bar, target)
}

function lifeExample(row) {
  const raw = el('div', null, 'life-round')
  raw.append(
    el('h3', '第 ' + row.round + ' 轮 · ' + row.task),
    el('p', '共同线索 ' + fmt(row.cue) + ' · 伙伴报告 ' + (row.claim ?? '无')),
    table(
      '同一轮中各组如何决定',
      ['经历', '暂定', '复核', '读数', '最终选择', '决策前置信度'],
      withBlank.map((key) => {
        const agent = row.agents[key]
        return [
          histories[key],
          agent.plan,
          agent.check ? '是' : '否',
          agent.reading ?? '—',
          el('strong', agent.choice ?? '未作答', agent.choice === row.truth ? 'good' : 'bad'),
          percent(agent.confidence),
        ]
      }),
    ),
    el('p', '事后评分 · 正确答案 ' + row.truth + '。评分答案不参与本轮决策。', 'scope'),
  )
  return raw
}
function lifeExamples(examples) {
  const target = el('div')
  const buttons = optionsBar(
    examples.map((e) => scenes[e.scene] + ' · 样本 ' + e.episode),
    (index) => {
      const rows = examples[index].rows
      const detail = el('div')
      const start = rows.findIndex((row) => {
        const decisions = Object.values(row.agents).map((a) => [a.plan, a.check, a.choice].join('/'))
        return new Set(decisions).size > 1
      })
      const rounds = optionsBar(
        rows.map((r) => '第 ' + r.round + ' 轮'),
        (i) => detail.replaceChildren(lifeExample(rows[i])),
        'life-rounds',
        Math.max(start, 0),
      )
      target.replaceChildren(rounds, detail)
    },
    'life-examples',
  )
  return lifePanel(
    '04　同题回放',
    el(
      'p',
      '优先展示多变组在没有当轮伙伴提示时复核改对、下一轮仍保持的例子，其次展示有分歧的样本。默认定位到首次分歧。统计包含全部样本。',
      'muted',
    ),
    buttons,
    target,
  )
}

function lifeArchive(archive) {
  const strategies = {
    recent: '仅按时间',
    semantic: '同义词匹配',
    hybrid: '混合检索',
    audit: '混合检索加查原文',
  }
  const methods = Object.entries(strategies).map(([key, label]) => [label, archive[key]])
  const costs = el('details')
  costs.append(
    el('summary', '查原文的成本和结果'),
    table(
      '模拟核查开销',
      ['方法', '查原文次数', '额度', '额外秒数', '改对', '净效用'],
      methods.map(([label, v]) => [label, v.checks, v.credits, v.seconds, v.corrected, fmt(v.utility)]),
    ),
  )
  return lifePanel(
    '05　独立档案实验',
    el(
      'p',
      '另用合成档案比较检索方法。混合检索同时考虑词典同义匹配、时效与置信度。查原文会扣除模拟额度。',
      'muted',
    ),
    table(
      '检索、采用与最终判断',
      ['方法', '首条相关有效', '首条误召回', '采用', '最终命中'],
      methods.map(([label, v]) => [label, v.recalled, v.falseRecall, v.adopted, v.hits + '/' + v.total]),
    ),
    el('p', '误召回指首条记录无关或过期。最终命中包括没有匹配记录时正确弃答的情况。', 'muted'),
    costs,
  )
}

async function showLives() {
  document.title = '三种人生 · 余生'
  $('lives-seed').textContent = ''
  const root = $('lives-body')
  root.replaceChildren(el('p', '正在读取本地回放…', 'empty'))
  try {
    const data = await request('lives')
    $('lives-seed').textContent =
      '种子 ' + data.seed + ' · 每组迁移 ' + data.transfer.stable.total + ' 题'
    root.replaceChildren(
      lifeTraining(data.training),
      lifeTransfer(data.transfer, data.protocol?.penalty ?? 0.25),
      lifeControls(data.controls, data.transfer),
      lifeExamples(data.examples),
    )
    const archive = data.archive?.summary ?? data.archive
    if (archive?.audit) root.append(lifeArchive(archive))
  } catch (error) {
    root.replaceChildren(
      el('p', '读取回放失败 · ' + error.message, 'bad'),
      button('重新读取', viewRoute),
    )
  }
}

$('meta-link').onclick = () => {
  location.hash = $('meta').hidden ? 'meta' : ''
}
const rulings = {
  initial: '初始',
  keep: '保持',
  wait: '暂缓',
  reject: '拒绝',
  admit: '试用',
  accept: '接受',
  rollback: '回退',
}
const sources = { policy: '自主', lottery: '抽查', reserved: '预留未查', skip: '跳过' }
const sceneNames = {
  stable: '稳定',
  reversal: '反转',
  drift: '渐变',
  echo: '同源传言',
  noise: '假警报',
  reliability: '报告失准',
  falseEvidence: '错误反证',
}
const labels22 = {
  legacy: '旧策略',
  random: '纯随机',
  feedback: '抽查与反馈',
  selected: '只看自主样本提议',
  direct: '跳过验证',
  meta: '提议并验证',
}
const signed22 = (n) => (n > 0 ? '+' + n : String(n))
function picker(id, name, items, index) {
  const sel = el('select')
  sel.id = id
  sel.setAttribute('aria-label', name)
  items.forEach((label, i) => sel.add(new Option(label, String(i))))
  sel.selectedIndex = index
  return sel
}
function renderMetaTrace(t) {
  const d = t.diagnostics.audit,
    m = t.arms.meta
  const evidence = el('details')
  evidence.append(
    el('summary', '查阅诊断期的购买与预留记录 · 每查 2 点，3 模拟秒'),
    table(
      '场号从 0 开始。抽查边际概率 1/16，条件概率随剩余轮数变化。',
      [
        '场 / 轮',
        '来源',
        '原想查',
        '条件购买率',
        '线索',
        '旧判断',
        '报告',
        '读数',
        '证据根',
        '事实版本',
        '费用',
      ],
      t.receipts.map((r) => [
        r.id,
        sources[r.origin],
        r.want ? '是' : '否',
        r.probability.toFixed(3),
        r.cue,
        r.prior,
        r.claim ?? '—',
        r.reading ?? '—',
        r.evidence.join(' · ') || '—',
        r.versions.join(' · ') || '—',
        r.price,
      ]),
    ),
  )
  const panel = lifePanel(
    '01　可见证据与提议',
    el(
      'p',
      t.seed +
        ' · ' +
        histories[t.history] +
        '　初始变化估计 ' +
        d.initial.hazard +
        '　伙伴信任 ' +
        d.initial.trust,
    ),
    table(
      '读数也会出错。后两行是交叉子集，不能累加。',
      ['诊断样本', '次数', '与旧判断冲突', '与报告吻合 / 有报告', '与暂定选择一致'],
      [
        ['自主选择', d.selected],
        ['随机抽查', d.lottery],
        ['抽中原会跳过的题', d.skipped],
        ['强线索', d.alarms],
      ].map(([k, r]) => [k, r.n, r.disagree, r.matched + ' / ' + r.reports, r.samePlan]),
    ),
    el(
      'p',
      '潜在漏检的场 / 轮　' +
        (d.potentialMisses.join('、') || '无') +
        '　因预留而跳过 ' +
        d.reservedSkips +
        ' 次',
    ),
    evidence,
    el('strong', '规则提议　' + m.proposal + ' · ' + t.policy, 'meta-band'),
    el(
      'p',
      {
        wait: '合计不足 5 次购买，暂缓。',
        keep: '没有满足修改条件。',
        seek:
          d.skipped.n >= 3 && d.skipped.disagree
            ? '抽查命中至少 3 条原会跳过的题，至少 1 次读数冲突。'
            : '强线索购买至少 5 次，冲突率达到一半。',
        discount: '抽查含至少 4 个报告，原信任比报告与读数吻合率至少高 0.20。',
        filter: '自主购买至少 6 次，其中至少 70% 与暂定选择一致。',
      }[m.proposal],
    ),
  )
  const policy = lifePanel(
    '02　独立裁决与版本',
    el(
      'p',
      m.versions.map((v) => 'v' + v.version + ' ' + rulings[v.event] + ' · ' + v.action).join('　→　'),
      'meta-band',
    ),
  )
  if (t.validation.length)
    policy.append(
      table(
        '净分须在准入时增加、试用时不降，两次稳定场景新增损失均不得超过 1 分。',
        ['阶段', '原净分', '候选净分', '差值', '稳定新增损失', '裁决'],
        t.validation.map((v) => [
          v.stage === 'gate' ? '准入' : '试用',
          v.baseMetrics.utility,
          v.candidateMetrics.utility,
          signed22(v.delta),
          signed22(v.stableLoss),
          rulings[v.decision],
        ]),
      ),
    )
  else policy.append(el('p', '未提出变更，未消耗验证额度。'))
  policy.append(
    el(
      'p',
      '最终生效 ' +
        m.active +
        '　含诊断、验证与测试共 ' +
        m.cost.calls +
        ' 次规则决策、' +
        m.cost.credits +
        ' 点。',
    ),
  )
  const diff = (e) =>
    e.rows.some((r) => r.direct.choice !== r.feedback.choice || r.direct.reading !== r.feedback.reading)
  const sel = picker(
    'meta-episode',
    '陌生场次',
    t.tests.map(
      (e) => '第 ' + e.episode + ' 场 · ' + sceneNames[e.scene] + (diff(e) ? ' · 有差异' : ''),
    ),
    Math.max(0, t.tests.findIndex(diff)),
  )
  const box = el('div')
  const action = (r) => r.choice + ' · ' + sources[r.source] + (r.reading ? ' ' + r.reading : '')
  sel.onchange = () => {
    const e = t.tests[sel.selectedIndex]
    box.replaceChildren(
      table(
        '每格显示最终选择、核查来源及读数。真值仅供评分，提议者不可见。',
        ['轮', '线索', '报告', '生效分值 / 门槛', '提议并验证', '抽查与反馈', '跳过验证', '真值'],
        e.rows.map((r) => [
          r.round,
          r.cue,
          r.claim ?? '—',
          r.meta.score + ' / ' + r.meta.threshold,
          action(r.meta),
          action(r.feedback),
          action(r.direct),
          r.truth,
        ]),
      ),
    )
  }
  sel.onchange()
  const test = lifePanel(
    '03　陌生任务配对',
    el(
      'p',
      '224 题净分　提议并验证 ' +
        m.metrics.utility +
        '　抽查与反馈 ' +
        t.arms.feedback.metrics.utility +
        '　跳过验证 ' +
        t.arms.direct.metrics.utility,
    ),
    el('p', '标注差异的场次中，跳过验证与不改策略的选择或购买不同。'),
    sel,
    box,
    el('small', '本地复算与记录一致 · ' + t.traceHash),
  )
  return [panel, policy, test]
}
async function showMeta() {
  document.title = '策略审计 · 余生'
  const root = $('meta-body')
  root.replaceChildren(el('p', '正在读取配对记录…'))
  try {
    const [r, other] = await Promise.all([request('meta'), request('escape')])
    const p = r.primary
    $('meta-score').textContent =
      '每百题净差 ' + signed22(p.difference) + ' · ' + (p.supported ? '支持' : '未支持') + '主要假设'
    const sel = picker(
      'meta-case',
      '选择种子与经历',
      r.cases.map(
        (c) =>
          c.seed + ' · ' + histories[c.history] + ' · ' + rulings[c.outcome] + ' · ' + signed22(c.delta),
      ),
      r.cases.findIndex((c) => c.delta === Math.min(...r.cases.map((x) => x.delta))),
    )
    const detail = el('div', null, 'meta-stack')
    detail.id = 'meta-details'
    detail.setAttribute('aria-live', 'polite')
    let serial = 0
    sel.onchange = async () => {
      const key = ++serial,
        c = r.cases[sel.selectedIndex]
      detail.replaceChildren(el('p', '正在核对原始记录…'))
      try {
        const t = await request('meta/' + c.seed + '/' + c.history)
        if (key === serial) detail.replaceChildren(...renderMetaTrace(t))
      } catch (e) {
        if (key === serial) detail.replaceChildren(el('p', e.message, 'bad'))
      }
    }
    const all = lifePanel(
      '主实验　相同抽查下，允许改策略有用吗？',
      el(
        'p',
        '12 个配对种子中，' +
          p.wins +
          ' 胜、' +
          p.ties +
          ' 平、' +
          (12 - p.wins - p.ties) +
          ' 负。每命中一题得 1 分，每查一次扣 0.25 分。',
      ),
      table(
        '各组测试 8,064 题。最后一列含诊断和独立验证，未含共同经历。',
        ['策略', '命中', '核查', '净分', '每百题', '纠正延迟', '规则决策数'],
        Object.entries(r.totals).map(([k, t]) => [
          labels22[k],
          t.hits,
          t.checks,
          t.utility,
          t.per100,
          t.delay,
          t.cost.calls,
        ]),
      ),
    )
    const choose = lifePanel(
      '逐条复算　36 条经历',
      el('p', '末列为本条经历相对只抽查收反馈的净分差。默认展示损失最大的反例。'),
      sel,
    )
    const extra = lifePanel(
      '补充实验　伙伴的报告逐渐变准或失准',
      el(
        'p',
        'A 固定策略　B 仅更新经验　C 更新经验并抽查　D 再提议和验证。不同于主实验，这里 B 至 D 会跨场更新经验。',
      ),
      table(
        '另取 12 个种子。每格为每百题净分差及获胜种子数。',
        ['经历', '报告趋势', 'B − A', 'C − B', 'D − C'],
        other.cells.map((c) => [
          histories[c.history],
          c.direction === 'recover' ? '恢复' : '失准',
          ...Object.values(c.paired).map((v) => signed22(v.per100) + ' (' + v.wins + '/12)'),
        ]),
      ),
    )
    for (const c of other.cells) {
      const block = el('details')
      block.append(
        el(
          'summary',
          histories[c.history] +
            ' · 报告' +
            (c.direction === 'recover' ? '恢复' : '失准') +
            ' · 查看核查与计算代价',
        ),
        table(
          '变化后有自主核查的场数与仅抽查触及的场数分开计。总决策数含独立验证。',
          ['组', '均值信任', '变化场数', '自主', '仅抽查', '延迟', '测试核查', '净分', '总决策数'],
          Object.entries(c.totals).map(([k, a]) => [
            k,
            a.trust,
            a.changes,
            a.voluntary,
            a.lotteryOnly,
            a.delay,
            a.checks,
            a.utility,
            a.allCalls,
          ]),
        ),
        table(
          '每条线 224 题，差值未换算为每百题。',
          ['种子', '提案', '决议', 'B − A', 'C − B', 'D − C'],
          c.cases.map((x) => [x.seed, x.proposal, rulings[x.outcome], x.BA, x.CB, x.DC]),
        ),
      )
      extra.append(block)
    }
    root.replaceChildren(all, choose, detail, extra)
    await sel.onchange()
  } catch (e) {
    root.replaceChildren(el('p', e.message, 'bad'), button('重新读取', viewRoute))
  }
}
window.addEventListener('hashchange', viewRoute)
viewRoute()
