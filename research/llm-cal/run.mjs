import { readFileSync, writeFileSync } from 'node:fs'

const baseUrl = (process.env.YUSHENG_LLM_BASE_URL || 'http://127.0.0.1:8327/v1').replace(/\/+$/, '')
const apiKey = process.env.YUSHENG_LLM_API_KEY
const model = process.env.YUSHENG_LLM_MODEL || 'buddy:deepseek-v4.1-flash'

if (!apiKey) throw Error('Missing YUSHENG_LLM_API_KEY environment variable')

const systemPrompt =
  'You are an objective diagnostic analyst. Analyze only the provided public log and output a single-line JSON object matching the requested schema. No extra text.'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function callOne(userPrompt) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45000)
  const t0 = Date.now()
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
        max_tokens: 128,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    })
    const latencyMs = Date.now() - t0
    const text = await resp.text()
    if (!resp.ok) {
      return {
        status: resp.status,
        latencyMs,
        rawContent: null,
        responseModel: null,
        usage: null,
        error: `HTTP ${resp.status}: ${text.slice(0, 200)}`,
      }
    }
    const json = JSON.parse(text)
    return {
      status: resp.status,
      latencyMs,
      rawContent: json.choices?.[0]?.message?.content ?? null,
      responseModel: json.model ?? null,
      usage: json.usage
        ? {
            prompt_tokens: json.usage.prompt_tokens ?? 0,
            completion_tokens: json.usage.completion_tokens ?? 0,
            total_tokens: json.usage.total_tokens ?? 0,
          }
        : null,
      error: null,
    }
  } catch (err) {
    return {
      status: 0,
      latencyMs: Date.now() - t0,
      rawContent: null,
      responseModel: null,
      usage: null,
      error: String(err?.message ?? err).slice(0, 200),
    }
  } finally {
    clearTimeout(timer)
  }
}

if (process.argv[2] !== 'study') throw Error('Usage: node research/llm-cal/run.mjs study')

const casesData = JSON.parse(readFileSync(new URL('../../results/llm-cal/cases.json', import.meta.url), 'utf8'))
const responses = []
let consecutiveErrors = 0

// Strict concurrency = 1 with 300ms spacing between calls.
for (const c of casesData.cases) {
  const res = await callOne(c.prompt)
  responses.push({
    caseId: c.caseId,
    order: c.order,
    model,
    inputBytes: Buffer.byteLength(c.prompt, 'utf8'),
    ...res,
  })
  console.log(
    `[${c.order}/${casesData.total}] ${c.caseId} status=${res.status} ${res.latencyMs}ms tok=${res.usage?.total_tokens ?? 0} ${res.error ? 'ERR=' + res.error : ''}`,
  )
  if (res.status !== 200) {
    consecutiveErrors++
    if (consecutiveErrors >= 3) {
      throw Error(`Stopped after 3 consecutive HTTP/timeout errors at ${c.caseId}`)
    }
  } else {
    consecutiveErrors = 0
  }
  await sleep(300)
}

const out = {
  endpoint: baseUrl,
  requestedModel: model,
  temperature: 0,
  maxTokens: 128,
  concurrency: 1,
  count: responses.length,
  responses,
}
writeFileSync(new URL('../../results/llm-cal/raw.json', import.meta.url), JSON.stringify(out, null, 2) + '\n', {
  flag: 'wx',
})
console.log(`llm-cal raw sealed: ${responses.length} responses`)
