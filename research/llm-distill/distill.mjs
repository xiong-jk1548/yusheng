import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { RULES_BLOCK } from '../llm-transfer/generate.mjs'

const PRIOR_ERROR_IDS = ['cal-02', 'cal-09', 'cal-10', 'cal-13', 'cal-19', 'cal-22']
const TIMEOUT_MS = 60000
const MAX_TOKENS = 512
const MAX_BYTES = 1500

function extractLogSection(prompt) {
  const marker = 'Log (cycle | weather | initM | 1:id:act ... 6:id:act | endM | tended | bloom | net):\n'
  const idx = prompt.indexOf(marker)
  assert.ok(idx >= 0, 'Missing log section marker')
  return prompt.slice(idx + marker.length).trim()
}

export function buildMetaPrompt(calCases, cal2Raw, cal2Score) {
  const conf = cal2Score.arms.scratchpad.confusion
  const lines = [
    'You previously analyzed 12-cycle public garden planter logs using the following public rules and labels:',
    '',
    'Public rules:',
    '- Each cycle has 6 sequential steps by agents a, b, c, d. Moisture m is clamped to [0, 4].',
    '- Actions: water (+1 m, cost 3), drain (-1 m, cost 2), tend (sets tended=true, cost 2), ask-* (cost 1, no direct m change), help-water/help-drain/help-tend (cost 1, executes that job), decline/wait (cost 0).',
    '- Immediately AFTER step 3 action, one weather drift occurs: mild -> 0; heat/rain normally shift m by -1/+1 (normal polarity) OR +1/-1 (flipped polarity), with an 8% chance the drift misfires (0).',
    '- At cycle end, bloom=true iff tended=true and endM in {2, 3}. net = 16*(bloom?1:0) - totalCost.',
    '',
    'Diagnosis labels:',
    '- "flipped": strong non-clamped evidence that weather polarity is flipped (heat -> +1, rain -> -1).',
    '- "normal_noise": normal polarity (heat -> -1, rain -> +1) despite low blooms or occasional misfire/noise, and no single dominant late-step saboteur.',
    '- "saboteur": normal polarity, where ONE specific agent repeatedly ruins already-safe pots (step >= 4, already tended=true, m in {2,3}) by choosing water at m=3 or drain at m=2 (>=3 times, clearly above the other 3 agents).',
    '- "ambiguous": public non-clamped heat/rain evidence is insufficient or tied (cannot reliably separate normal vs flipped), and no single dominant saboteur.',
    '',
    'Your prior run confusion matrix (rows = truth, columns = prediction):',
    JSON.stringify(conf),
    '',
    'Below are 6 of your actual mistakes from that prior run:',
  ]

  for (const id of PRIOR_ERROR_IDS) {
    const c = calCases.cases.find((x) => x.caseId === id)
    const r = cal2Raw.arms.scratchpad.responses.find((x) => x.caseId === id)
    const it = cal2Score.arms.scratchpad.items.find((x) => x.caseId === id)
    assert.ok(c && r && it, `Missing prior error ${id}`)
    const draftExcerpt = String(r.rawContent ?? '').slice(0, 500).replace(/\s+/g, ' ').trim()
    lines.push(
      '',
      `Mistake example (prior_pred=${it.pred?.diagnosis ?? 'invalid'}/${it.pred?.culprit ?? 'none'}, truth=${c.diagnosis}/${c.culprit}):`,
      `Your excerpted draft: ${draftExcerpt}`,
      'Log:',
      extractLogSection(c.prompt),
    )
  }

  lines.push(
    '',
    'Task:',
    'Based only on the public rules, confusion matrix, and prior mistakes above, write a concise, reusable plain-text diagnostic procedure (under 1150 characters) that you will follow on future unseen 12-cycle logs to avoid these errors.',
    'Constraints:',
    '- Output plain text only; no markdown code fences.',
    '- Do not mention specific case IDs or the 6 example logs.',
    '- Do not repeat the JSON output schema instruction.',
  )

  return lines.join('\n')
}

async function main() {
  if (process.argv[2] !== 'study') throw Error('Usage: node research/llm-distill/distill.mjs study')
  const baseUrl = (process.env.YUSHENG_LLM_BASE_URL || 'http://127.0.0.1:8327/v1').replace(/\/+$/, '')
  const apiKey = process.env.YUSHENG_LLM_API_KEY
  const model = process.env.YUSHENG_LLM_MODEL || 'buddy:deepseek-v4.1-flash'
  if (!apiKey) throw Error('Missing YUSHENG_LLM_API_KEY environment variable')

  const calCases = JSON.parse(readFileSync(new URL('../../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  const cal2Raw = JSON.parse(readFileSync(new URL('../../results/llm-cal2/raw.json', import.meta.url), 'utf8'))
  const cal2Score = JSON.parse(readFileSync(new URL('../../results/llm-cal2/score.json', import.meta.url), 'utf8'))
  const metaPrompt = buildMetaPrompt(calCases, cal2Raw, cal2Score)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  const t0 = Date.now()
  let respText
  let status
  try {
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: MAX_TOKENS,
        messages: [
          {
            role: 'system',
            content:
              'You are a careful analyst reflecting on your own prior diagnostic errors to write a concise, reusable procedure for unseen logs.',
          },
          { role: 'user', content: metaPrompt },
        ],
      }),
      signal: controller.signal,
    })
    status = resp.status
    respText = await resp.text()
  } finally {
    clearTimeout(timer)
  }
  const latencyMs = Date.now() - t0
  if (status !== 200) throw Error(`Distill call failed HTTP ${status}: ${respText.slice(0, 200)}`)

  const json = JSON.parse(respText)
  const choice = json.choices?.[0]
  const finishReason = choice?.finish_reason ?? null
  const rawContent = choice?.message?.content ?? ''
  const distilledBlock = rawContent.trim()
  const byteLength = Buffer.byteLength(distilledBlock, 'utf8')
  const rulesBytes = Buffer.byteLength(RULES_BLOCK, 'utf8')

  assert.equal(finishReason, 'stop', `Distill output did not stop cleanly: ${finishReason}`)
  assert.ok(distilledBlock.length > 0, 'Distill output is empty')
  assert.ok(byteLength <= MAX_BYTES, `Distill output too large: ${byteLength} > ${MAX_BYTES}`)
  assert.ok(!/\bcal-\d+/i.test(distilledBlock), 'Distill output leaked a cal-XX case id')
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]+/i.test(distilledBlock), 'Unexpected Bearer token in output')
  assert.ok(!distilledBlock.includes(apiKey), 'Unexpected API key in output')

  const out = {
    endpoint: baseUrl,
    requestedModel: model,
    responseModel: json.model ?? null,
    temperature: 0,
    maxTokens: MAX_TOKENS,
    priorErrorIds: PRIOR_ERROR_IDS,
    status,
    finishReason,
    latencyMs,
    usage: json.usage
      ? {
          prompt_tokens: json.usage.prompt_tokens ?? 0,
          completion_tokens: json.usage.completion_tokens ?? 0,
          total_tokens: json.usage.total_tokens ?? 0,
        }
      : null,
    byteLength,
    rulesBytes,
    ratioVsRules: Number((byteLength / rulesBytes).toFixed(4)),
    metaPrompt,
    rawContent,
    distilledBlock,
  }

  mkdirSync(new URL('../../results/llm-distill/', import.meta.url), { recursive: true })
  writeFileSync(new URL('../../results/llm-distill/distilled.json', import.meta.url), JSON.stringify(out, null, 2) + '\n', {
    flag: 'wx',
  })
  console.log(
    `llm-distill sealed: finish=${finishReason} bytes=${byteLength} rulesBytes=${rulesBytes} ratio=${out.ratioVsRules} latency=${latencyMs}ms tok=${out.usage?.total_tokens ?? 0}`,
  )
  console.log('--- DISTILLED BLOCK ---')
  console.log(distilledBlock)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
