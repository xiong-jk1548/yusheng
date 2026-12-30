const $ = (id) => document.getElementById(id)
const labels = {
  solo: '独立学习',
  inbox: '仅收消息',
  absent: '素材暂缺',
  superseded: '被替代',
  cancel: '取消抓抱',
  decision: '选择',
  incoming: '收件',
  outgoing: '寄件',
  guidance: '指导',
  revision: '版本',
  combined: '联合学习',
  fixed: '固定规则',
  independent: '独立学习',
  social: '社会学习',
  mentor: '导师指导',
  lounge: '客厅',
  terrace: '观星露台',
  rest: '休息',
  clear: '晴朗',
  cloudy: '多云',
  walk: '散步',
  stars: '观星',
  visit: '拜访',
  pet: '摸头',
  carry: '抓抱',
  land: '放下',
  idle: '待机',
  active: '生效中',
  rejected: '未采纳',
  revoked: '已撤销',
  expired: '已过期',
  wait: '暂缓',
  peer: '小代理',
  'mentor-sim': '模拟导师',
  operator: '操作者转录',
  'mentor-manual': '人工转交导师',
  'model-transcript': '模型原文转录',
  action: '行动',
  feedback: '反馈',
  message: '消息',
  receive: '接收',
  sent: '已发送',
  interaction: '互动',
  learn: '学习',
  fallback: '动作替代',
  advice: '建议',
  '*': '其他所有伙伴',
}
const label = (key) => (Object.hasOwn(labels, key) ? labels[key] : key)
const room = (key) => (key === 'rest' ? '休息区' : label(key))
const position = (member) => room(member.room) + ' · ' + (member.held ? '被抱起' : label(member.action))
const bonus = (n) => (n > 0 ? '+' : '') + n.toFixed(2)
function time(t) {
  if (typeof t !== 'number') return t
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
function element(tag, text) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}
function row(...columns) {
  const tr = document.createElement('tr')
  for (const column of columns) {
    const cell = element('td', column)
    if (/^[-+]/.test(column)) cell.className = column.startsWith('+') ? 'positive' : 'negative'
    tr.append(cell)
  }
  return tr
}
function timeline(id, records, empty, describe) {
  const list = $(id)
  list.replaceChildren(
    ...records
      .slice()
      .reverse()
      .map((record) => {
        const [title, text] = describe(record)
        const li = document.createElement('li')
        li.append(
          element('small', '#' + record.id + '　' + time(record.time) + '　' + title),
          element('div', text),
        )
        return li
      }),
  )
  if (!records.length) list.append(element('li', empty))
  list.scrollTop = 0
}

let state
let busy = false
function availability() {
  const s = state
  const selected = s?.members.find((m) => m.id === s.id)
  const remaining = s ? s.limits.turns - s.usage.turns : 0
  const teacher = s && ['mentor', 'combined'].includes(s.mode)
  for (const button of document.querySelectorAll('button[data-op]')) {
    const op = button.dataset.op
    button.disabled =
      busy ||
      !s ||
      (s.host && ['step', 'pet', 'carry', 'land'].includes(op)) ||
      (s.paused && !['resume', 'snapshot', 'restore'].includes(op)) ||
      (op === 'step' && remaining < s.members.length * (button.id === 'batch' ? 10 : 1)) ||
      (['pet', 'carry'].includes(op) && selected.held) ||
      (op === 'land' && !selected.held) ||
      (op === 'mentor' && !teacher) ||
      (op === 'undo' && (!teacher || !s.personal.versions.some((v) => v.status === 'active')))
  }
  for (const b of $('members').children) b.disabled = busy
  $('to').disabled =
    $('text').disabled =
    $('send').disabled =
      busy || !s || s.paused || s.members.length < 2 || s.usage.messages >= s.limits.messages
  $('retry').disabled = busy
  $('approve').disabled = busy || !teacher || s.paused || s.usage.guides >= s.limits.guides
  $('transmit').disabled = $('send').disabled
}

function render(s, op) {
  const p = s.personal
  const switched = state?.id !== s.id || op === 'restore'
  const selected = s.members.find((m) => m.id === s.id)
  $('retry').hidden = !s.host
  $('host').hidden = $('light').hidden = !s.host
  $('host').textContent = s.flight
    ? '等待回执 #' + s.flight.id + ' · ' + s.flight.agent + ' · ' + label(s.flight.action)
    : '由可见家园页面驱动，关页停步。点击重新读取以更新。'
  $('calls').textContent = '模型调用 ' + s.usage.calls
  $('status').textContent = s.paused ? '已暂停' : s.host ? '家园接驳' : '手动推进'
  $('status').classList.toggle('stopped', s.paused)
  $('mode').textContent = '模拟时间 · ' + label(s.mode)
  $('round').textContent = '第 ' + s.round + ' 轮'
  $('time').textContent = time(s.time)
  $('turns').textContent = '行动 ' + s.usage.turns + ' / ' + s.limits.turns
  $('messages').textContent = '消息 ' + s.usage.messages + ' / ' + s.limits.messages
  $('pause').dataset.op = s.paused ? 'resume' : 'pause'
  $('pause').textContent = s.paused ? '恢复' : '暂停'
  $('members').replaceChildren(
    ...s.members.map((m) => {
      const b = document.createElement('button')
      b.setAttribute('aria-pressed', m.id === s.id)
      b.append(element('strong', m.id), element('small', position(m)))
      b.onclick = () => request(m.id)
      return b
    }),
  )
  $('name').textContent = s.id
  $('position').textContent = position(selected)
  $('score').textContent = '累计成功 ' + selected.score + ' 次'
  timeline('events', p.events, '推进一轮，查看行动与反馈。', (e) => [label(e.kind), e.text])
  $('policy').replaceChildren(
    ...p.policy.map((a) =>
      row(label(a.context), label(a.action), a.n, a.value.toFixed(2), bonus(a.social), bonus(a.bias)),
    ),
  )
  $('relations').replaceChildren(
    ...Object.entries(p.relations).map(([key, r]) => row(key, r.sent, r.received, r.visits)),
  )
  $('pending').textContent = '待收 ' + p.pending + ' 条'
  timeline('inbox', p.messages, '暂无已送达的留言', (m) => [
    m.from + ' → ' + (m.to === '*' ? '群发' : m.to) + ' · ' + label(m.source),
    m.text,
  ])
  $('sender').textContent = s.id + ' 寄给'
  if (switched) {
    const recipients = s.members.filter((m) => m.id !== s.id)
    $('to').replaceChildren(...recipients.map((m) => new Option(m.id, m.id)))
    if (recipients.length > 1) $('to').append(new Option('群发给其他伙伴', '*'))
  }
  if (switched) {
    $('material').textContent = ''
    $('guide').value = ''
    $('origin').value = ''
    $('model').value = ''
    $('number').value = ''
  }
  if (switched || op === 'send' || op === 'letter') $('text').value = ''
  timeline('versions', p.versions, '暂无建议', (v) => {
    const change =
      v.action && typeof v.bias === 'number'
        ? [label(v.context), label(v.action), bonus(v.bias)].join(' · ')
        : ''
    const evidence = v.evidence?.length ? '依据 ' + v.evidence.map((id) => '#' + id).join('、') : ''
    return [
      label(v.source) + (v.model ? ' · ' + v.model : '') + ' · ' + label(v.status),
      [change, v.reason, evidence].filter(Boolean).join('\n'),
    ]
  })
  $('profile').hidden = false
  state = s
}

const notices = {
  pause: '已暂停，可保存快照或恢复。',
  resume: '已恢复，可继续实验。',
  snapshot: '已保存当前快照。',
  restore: '已恢复快照。已用预算保留。',
  send: '已投递，推进后由对方收取。',
  mentor: '已请求模拟导师，处理结果见导师记录。',
  undo: '已撤销建议，历史版本保留。',
}
async function request(id, op, fields = {}) {
  if (busy) return
  busy = true
  availability()
  $('notice').classList.remove('error')
  $('retry').hidden = true
  try {
    const response = op
      ? await fetch('/do', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Home': '1',
            ...(['manual', 'letter'].includes(op) ? { 'X-Reviewed': 'operator' } : {}),
          },
          body: JSON.stringify({ id, op, ...fields }),
        })
      : await fetch(id ? '/view?id=' + encodeURIComponent(id) : '/view', { cache: 'no-store' })
    const result = await response.json()
    if (!response.ok) throw Error(result.error || '本地服务异常')
    render(result, op)
    $('notice').textContent =
      (result.host && op === 'restore'
        ? '已恢复快照，已用预算保留。请刷新家园页重新连接。'
        : notices[op]) ||
      (op === 'step'
        ? '已推进 ' + fields.steps + ' 轮。'
        : op
          ? id + ' · ' + label(op) + ' 已记录。'
          : '选择伙伴查看个人记录。')
  } catch (error) {
    $('notice').textContent = '请重新读取以核对状态。' + error.message
    $('notice').classList.add('error')
    $('retry').hidden = false
    $('notice').scrollIntoView({ block: 'nearest' })
  } finally {
    busy = false
    availability()
  }
}
for (const button of document.querySelectorAll('button[data-op]')) {
  button.onclick = () => {
    const op = button.dataset.op
    if (op === 'restore' && !confirm('回到快照会替换当前状态，已用预算不会退还。继续吗？')) return
    if (op === 'snapshot' && !confirm('只保留一个快照，保存会覆盖原快照。继续吗？')) return
    request(state.id, op, op === 'step' ? { steps: button.id === 'batch' ? 10 : 1 } : {})
  }
}
$('letter').onsubmit = (event) => {
  event.preventDefault()
  request(state.id, 'send', { to: $('to').value, text: $('text').value })
}
$('retry').onclick = () => request(state?.id)
request()

async function material(entry) {
  const id = state.id
  const url = entry ? 'entry?n=' + encodeURIComponent($('number').value) + '&' : 'brief?'
  try {
    const r = await fetch('/' + url + 'id=' + encodeURIComponent(id), { cache: 'no-store' })
    const data = await r.json()
    if (state.id === id) $('material').textContent = r.ok ? JSON.stringify(data, null, 2) : data.error
  } catch {
    if (state.id === id) $('material').textContent = '读取失败'
  }
}
$('brief').onclick = () => material(false)
$('lookup').onclick = () => material(true)
$('approve').onclick = () => {
  let proposal
  try {
    proposal = JSON.parse($('guide').value)
  } catch {
    $('material').textContent = '请输入完整 JSON'
    return
  }
  if (confirm('仅向 ' + state.id + ' 提议局部偏置，确认记录来源并提交校验？'))
    request(state.id, 'manual', { proposal, ...($('origin').value ? { model: $('origin').value } : {}) })
}
$('transmit').onclick = () => {
  if (confirm('确认原文由所标模型生成，并允许 ' + state.id + ' 传给 ' + $('to').value + '？'))
    request(state.id, 'letter', { model: $('model').value, to: $('to').value, text: $('text').value })
}
