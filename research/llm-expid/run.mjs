import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const CONCURRENCY = 2
const SLOT_GAP_MS = 250
const ARM_GAP_MS = 800
const TIMEOUT_MS = 75000
const MAX_CONSECUTIVE_ERRORS = 3
const MAX_TOKENS = 1280
const ARM_NAMES = ['A_direct', 'B_rule_only', 'C_real_exp', 'D_irrelevant_exp']

const SYSTEM_PROMPT =
  'You are an objective diagnostic analyst. Analyze only the provided public log. Keep your step-by-step check concise (under 15 lines), then output the final JSON object on the last line.'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function callOne({ baseUrl, apiKey, model, userPrompt }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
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
        max_tokens: MAX_TOKENS,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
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
        finishReason: null,
        rawContent: null,
        responseModel: null,
        usage: null,
        error: `HTTP ${resp.status}: ${text.slice(0, 200)}`,
      }
    }
    const json = JSON.parse(text)
    const choice = json.choices?.[0]
    return {
      status: resp.status,
      latencyMs,
      finishReason: choice?.finish_reason ?? null,
      rawContent: choice?.message?.content ?? null,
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
      finishReason: null,
      rawContent: null,
      responseModel: null,
      usage: null,
      error: String(err?.message ?? err).slice(0, 200),
    }
  } finally {
    clearTimeout(timer)
  }
}

async function runArm(armName, items, envCfg) {
  const results = new Array(items.length)
  let nextIdx = 0
  let consecutiveErrors = 0
  let aborted = false
  let abortError = null
  const tArm0 = Date.now()

  async function worker() {
    while (!aborted) {
      const idx = nextIdx++
      if (idx >= items.length) return
      const item = items[idx]
      const res = await callOne({
        baseUrl: envCfg.baseUrl,
        apiKey: envCfg.apiKey,
        model: envCfg.model,
        userPrompt: item.prompt,
      })
      if (aborted) return
      results[idx] = {
        caseId: item.caseId,
        order: item.order,
        block: item.block,
        domain: item.domain,
        arm: armName,
        repId: item.repId,
        model: envCfg.model,
        inputBytes: Buffer.byteLength(item.prompt, 'utf8'),
        ...res,
      }
      console.log(
        `[${armName} ${item.order}/${items.length}] ${item.caseId} (${item.domain}/${item.repId}) status=${res.status} finish=${res.finishReason ?? '-'} ${res.latencyMs}ms tok=${res.usage?.total_tokens ?? 0}${res.error ? ' ERR=' + res.error : ''}`,
      )
      if (res.status !== 200) {
        consecutiveErrors++
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          aborted = true
          abortError = Error(
            `Stopped after ${MAX_CONSECUTIVE_ERRORS} consecutive HTTP/timeout errors in ${armName} at ${item.caseId}`,
          )
          return
        }
      } else {
        consecutiveErrors = 0
      }
      await sleep(SLOT_GAP_MS)
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker()))
  if (abortError) throw abortError

  const wallMs = Date.now() - tArm0
  const responses = results.slice().sort((a, b) => a.order - b.order)
  return { wallMs, maxTokens: MAX_TOKENS, count: responses.length, responses }
}

async function main() {
  if (process.argv[2] !== 'study') throw Error('Usage: node research/llm-expid/run.mjs study')
  const baseUrl = (process.env.YUSHENG_LLM_BASE_URL || 'http://127.0.0.1:8327/v1').replace(/\/+$/, '')
  const apiKey = process.env.YUSHENG_LLM_API_KEY
  const model = process.env.YUSHENG_LLM_MODEL || 'buddy:deepseek-v4.1-flash'
  if (!apiKey) throw Error('Missing YUSHENG_LLM_API_KEY environment variable')

  const casesData = JSON.parse(readFileSync(new URL('../../results/llm-expid/cases.json', import.meta.url), 'utf8'))
  const envCfg = { baseUrl, apiKey, model }
  const arms = {}
  let totalCount = 0

  for (let i = 0; i < ARM_NAMES.length; i++) {
    const name = ARM_NAMES[i]
    arms[name] = await runArm(name, casesData.arms[name], envCfg)
    totalCount += arms[name].count
    if (i < ARM_NAMES.length - 1) await sleep(ARM_GAP_MS)
  }

  const out = {
    endpoint: baseUrl,
    requestedModel: model,
    temperature: 0,
    maxTokens: MAX_TOKENS,
    concurrency: CONCURRENCY,
    slotGapMs: SLOT_GAP_MS,
    armGapMs: ARM_GAP_MS,
    timeoutMs: TIMEOUT_MS,
    totalCount,
    arms,
  }
  writeFileSync(new URL('../../results/llm-expid/raw.json', import.meta.url), JSON.stringify(out, null, 2) + '\n', {
    flag: 'wx',
  })
  console.log(
    `llm-expid raw sealed: total=${totalCount} ${ARM_NAMES.map((n) => `${n}=${arms[n].wallMs}ms`).join(' ')}`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
