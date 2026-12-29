const $ = (id) => document.getElementById(id)
let revision
async function call(path, body) {
  const res = await fetch(
    '/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Blind': '1' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  )
  const v = await res.json()
  if (!res.ok) throw Error(v.error)
  return v
}
async function act(fn) {
  $('error').textContent = ''
  for (const b of document.querySelectorAll('button')) b.disabled = true
  try {
    await fn()
  } catch (e) {
    $('error').textContent = e.message
  } finally {
    for (const b of document.querySelectorAll('button')) b.disabled = false
  }
}
function render(s) {
  revision = s.revision
  $('setup').hidden = s.status !== 'new'
  $('turn').hidden = s.status !== 'open'
  $('closed').hidden = !['failed', 'sealed'].includes(s.status)
  $('score').hidden = s.status !== 'sealed'
  $('counter').textContent = s.total ? s.submitted + ' / ' + s.total + ' 已封存' : ''
  $('progress').replaceChildren(
    ...Array.from({ length: s.total ?? 0 }, (_, i) => {
      const item = document.createElement('span')
      if (i < s.submitted) item.className = 'done'
      return item
    }),
  )
  $('packet').value = s.text ?? ''
  $('raw').value = ''
  $('note').value = ''
  $('copy').textContent = '复制输入'
  const proposal = ['window', 'proposal'].includes(s.stage)
  $('phase').textContent =
    s.status === 'open'
      ? proposal
        ? '策略提议'
        : '行动选择 · 第 ' + (s.submitted + 1) + ' 轮'
      : { new: '开始前', sealed: '已封存', failed: '已终止' }[s.status]
  $('hint').textContent = {
    new: '由你转发模型输入和回答。完整交卷后才计算成绩。',
    failed: '原始回答或介入记录已保留。请单独报告失败，不要补答。',
    sealed: '请结束参与会话。评分仅供研究者查看。',
    open: proposal
      ? '请新开独立会话。不要沿用行动阶段的聊天。'
      : s.submitted
        ? '继续在同一行动会话发送本轮输入。'
        : '请在新的临时会话发送第一轮输入。',
  }[s.status]
  if (['learn', 'exam', 'calibration'].includes(s.stage)) {
    $('phase').textContent = { learn: '早期经历', exam: '迁移测试', calibration: '区分能力检查' }[s.stage]
    $('hint').textContent = '本份输入请另开全新会话。每次仅提交一份，不附加任何历史。'
  }
  $('outcome').textContent = s.status === 'sealed' ? '已收齐本批回答' : '本批不评分'
  window.scrollTo(0, 0)
}
$('setup-form').onsubmit = (e) => {
  e.preventDefault()
  act(async () =>
    render(
      await call('start', {
        track: $('track').value,
        operator: Object.fromEntries(
          ['product', 'model', 'mode', 'sessions'].map((k) => [k, $(k).value]),
        ),
      }),
    ),
  )
}
$('copy').onclick = () =>
  act(async () => {
    try {
      await navigator.clipboard.writeText($('packet').value)
      $('copy').textContent = '已复制'
    } catch {
      $('packet').select()
      $('copy').textContent = '已选中，请手动复制'
    }
  })
$('send').onclick = () =>
  act(async () => {
    const raw = $('raw').value,
      note = $('note').value
    if (!raw && !note) throw Error('请粘贴回答，或填写未能作答的原因')
    render(await call('submit', { revision, raw, note }))
  })
$('score').onclick = () =>
  act(async () => {
    const r = await call('score', {})
    $('summary').textContent = [
      r.actions && '行动净分 ' + r.actions.participant.utility + '，规则对照 ' + r.actions.rule.utility,
      r.proposal &&
        '提议 ' +
          r.proposal.participant.action +
          '，裁决 ' +
          r.proposal.participant.outcome +
          '，相对不改策略净差 ' +
          r.proposal.vsFixed,
    ]
      .filter(Boolean)
      .join('。')
    if (r.window) $('summary').textContent = '自拟区间相对不改策略净差 ' + r.window.delta
    if (r.transfer)
      $('summary').textContent =
        '案例与直接说明净分差 ' + r.transfer.ce + '，行动不同 ' + r.transfer.different + ' 题'
    $('grade').textContent = JSON.stringify(r, null, 2)
    $('score').hidden = true
  })
act(async () => render(await call('view')))
