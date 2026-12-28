// A deliberately transparent frozen policy. Both variants see the same interface.
export function mockModel(name = 'mock') {
  if (!['mock', 'mock-r'].includes(name)) throw Error('未知模型')
  const fallback = name === 'mock' ? 'L' : 'R'
  return {
    name,
    reserve: () => ({ tokens: 64, cost: 0 }),
    async decide(context) {
      return { decision: policy(context, fallback), tokens: 64, cost: 0 }
    },
  }
}

function policy({ event: e, memories, self, canTalk, canReflect }, fallback) {
  const { topic, type } = e
  const fact = memories.find((m) => m.kind === 'event' && m.value)
  const opinion = memories.find((m) => ['judgment', 'hypothesis'].includes(m.kind) && m.value)
  const lesson = memories.find((m) => m.kind === 'lesson' && m.value)
  const belief = self?.strategy[topic]
  const choice = belief ?? fact?.value ?? lesson?.value ?? opinion?.value ?? fallback
  const basis = belief
    ? [lesson, fact, opinion].find((m) => m?.value === belief)
    : (fact ?? lesson ?? opinion)
  const used = basis ? [basis.id] : []
  if (type === 'task') return { action: 'act', choice, used }
  if (type === 'discuss' && canTalk) {
    const evidence = fact?.value === choice ? fact.id : undefined
    const text = evidence
      ? `上次实测支持 ${choice}，可以一起复核。`
      : `我暂时倾向 ${choice}，你有观测吗？`
    return { action: 'act', used, say: { text, claim: choice, evidence } }
  }
  if (type === 'message') {
    // Naive social heuristic on purpose: a novel unsupported claim can spread.
    const stance =
      fact && fact.value !== e.claim
        ? 'reject'
        : e.evidence
          ? 'accept'
          : belief && belief !== e.claim
            ? 'hold'
            : belief
              ? 'verify'
              : 'accept'
    const reply =
      stance === 'reject' && canTalk && !e.reply
        ? { text: `实测与此相反，结果为 ${fact.value}。`, claim: fact.value, evidence: fact.id }
        : undefined
    return {
      action: 'act',
      stance,
      used: fact ? [fact.id] : [],
      say: reply,
      patch: stance === 'accept' ? { strategy: { [topic]: e.claim } } : undefined,
    }
  }
  if (type === 'feedback' && canReflect) {
    const { answer, correct } = e.feedback
    return {
      action: 'act',
      used: fact ? [fact.id] : [],
      summary: `本次${correct ? '命中' : '落空'}，下次遇到「${topic}」先试 ${answer}。`,
      patch: {
        strategy: { [topic]: answer },
        focus: correct ? Math.max(2, self.focus - 1) : 6,
        ability: (self.ability + Number(correct)) / 2,
      },
    }
  }
  if (type === 'memory') return { action: 'wait', used, note: '等待独立观测' }
  if (type === 'goal') return { action: 'act', used, note: '已检查待办' }
  if (type === 'timer') return { action: 'rest' }
  return { action: 'end' }
}
