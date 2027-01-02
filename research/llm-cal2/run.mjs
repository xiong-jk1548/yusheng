import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const CONCURRENCY = 3
const SLOT_GAP_MS = 200
const ARM_GAP_MS = 500
const TIMEOUT_MS = 60000
const MAX_CONSECUTIVE_ERRORS = 3

const ARM_CONFIGS = {
  scratchpad: {
    maxTokens: 1024,
    systemPrompt:
      'You are an objective diagnostic analyst. Analyze only the provided public log. Keep your step-by-step check concise (under 15 lines), then output the final JSON object on the last line.',
  },
  precomputed: {
    maxTokens: 768,
    systemPrompt:
      'You are an objective diagnostic analyst. Analyze only the provided public log and per-cycle arithmetic table. Keep your synthesis concise (under 12 lines), then output the final JSON object on the last line.',
  },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function callOne({ baseUrl, apiKey, model, systemPrompt, userPrompt, maxTokens }) {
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
        max_tokens: maxTokens,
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

async function runArm(armName, items, armCfg, envCfg) {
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
        systemPrompt: armCfg.systemPrompt,
        userPrompt: item.prompt,
        maxTokens: armCfg.maxTokens,
      })
      if (aborted) return
      results[idx] = {
        caseId: item.caseId,
        order: item.order,
        arm: armName,
        model: envCfg.model,
        inputBytes: Buffer.byteLength(item.prompt, 'utf8'),
        ...res,
      }
      console.log(
        `[${armName} ${item.order}/${items.length}] ${item.caseId} status=${res.status} finish=${res.finishReason ?? '-'} ${res.latencyMs}ms tok=${res.usage?.total_tokens ?? 0}${res.error ? ' ERR=' + res.error : ''}`,
      )
      if (res.status !== 200) {
        consecutiveErrors++
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          aborted = true
          abortError = Error(`Stopped after ${MAX_CONSECUTIVE_ERRORS} consecutive HTTP/timeout errors in ${armName} at ${item.caseId}`)
          return
        }
      } else {
        consecutiveErrors = 0
      }
      await sleep(SLOT_GAP_MS)
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker())
  await Promise.all(workers)
  if (abortError) throw abortError

  const wallMs = Date.now() - tArm0
  const responses = results.slice().sort((a, b) => a.order - b.order)
  return { wallMs, maxTokens: armCfg.maxTokens, count: responses.length, responses }
}

async function main() {
  if (process.argv[2] !== 'study') throw Error('Usage: node research/llm-cal2/run.mjs study')
  const baseUrl = (process.env.YUSHENG_LLM_BASE_URL || 'http://127.0.0.1:8327/v1').replace(/\/+$/, '')
  const apiKey = process.env.YUSHENG_LLM_API_KEY
  const model = process.env.YUSHENG_LLM_MODEL || 'buddy:deepseek-v4.1-flash'
  if (!apiKey) throw Error('Missing YUSHENG_LLM_API_KEY environment variable')

  const inputs = JSON.parse(readFileSync(new URL('../../results/llm-cal2/inputs.json', import.meta.url), 'utf8'))
  const envCfg = { baseUrl, apiKey, model }

  const scratchpad = await runArm('scratchpad', inputs.arms.scratchpad, ARM_CONFIGS.scratchpad, envCfg)
  await sleep(ARM_GAP_MS)
  const precomputed = await runArm('precomputed', inputs.arms.precomputed, ARM_CONFIGS.precomputed, envCfg)

  const out = {
    endpoint: baseUrl,
    requestedModel: model,
    temperature: 0,
    concurrency: CONCURRENCY,
    slotGapMs: SLOT_GAP_MS,
    armGapMs: ARM_GAP_MS,
    timeoutMs: TIMEOUT_MS,
    totalCount: scratchpad.count + precomputed.count,
    arms: {
      scratchpad,
      precomputed,
    },
  }
  writeFileSync(new URL('../../results/llm-cal2/raw.json', import.meta.url), JSON.stringify(out, null, 2) + '\n', {
    flag: 'wx',
  })
  console.log(
    `llm-cal2 raw sealed: total=${out.totalCount} scratchpad=${scratchpad.wallMs}ms precomputed=${precomputed.wallMs}ms`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
