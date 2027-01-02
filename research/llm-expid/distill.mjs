import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const CONCURRENCY = 2
const SLOT_GAP_MS = 250
const TIMEOUT_MS = 60000
const MAX_TOKENS = 512
const TEMPERATURE = 0.3
const MAX_BYTES = 1500
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const PUBLIC_RULES_BLOCK = [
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
].join('\n')

const TASK_FOOTER = [
  '',
  'Task:',
  'Write a concise, reusable plain-text diagnostic procedure (under 950 characters (strict hard limit)) that you will follow on future unseen 12-cycle logs to maximize accuracy across all four labels.',
  'Constraints:',
  '- Output plain text only; no markdown code fences.',
  '- Do not mention specific case IDs or prior examples.',
  '- Do not repeat the JSON output schema instruction.',
].join('\n')

const IRRELEVANT_PACKETS = [
  {
    repId: 'D1',
    domain: 'coldchain',
    confusionSummary: '{"ok":{"ok":5,"drift":1,"sensor":0},"drift":{"ok":2,"drift":4,"sensor":0},"sensor":{"ok":3,"drift":2,"sensor":0}}',
    examples: [
      'Example (pred=ok, truth=sensor): truck=T1 shift=night bay=A temp0=2C door_open=14m defr=off alarm=no -> spoiled=yes; draft guessed ok because final temp=3C looked normal.',
      'Example (pred=drift, truth=ok): truck=T2 shift=day bay=B temp0=4C door_open=2m defr=on alarm=no -> spoiled=no; draft flagged drift on a single defrost spike.',
      'Example (pred=ok, truth=drift): truck=T3 shift=day bay=C temp0=3C door_open=8m defr=off alarm=yes -> spoiled=yes; draft ignored repeated +2C ramp.',
      'Example (pred=ok, truth=sensor): truck=T4 shift=night bay=D temp0=2C door_open=1m defr=off alarm=no -> spoiled=yes; probe P3 froze at 2.0C for 6 readings.',
      'Example (pred=drift, truth=sensor): truck=T5 shift=night bay=A temp0=5C door_open=0m defr=on alarm=yes -> spoiled=no; sensor offset jumped +3C after restart.',
      'Example (pred=ok, truth=drift): truck=T6 shift=day bay=B temp0=1C door_open=11m defr=off alarm=yes -> spoiled=yes; cooling compressor missed 3 cycles.',
    ],
  },
  {
    repId: 'D2',
    domain: 'warehouse',
    confusionSummary: '{"normal":{"normal":6,"backlog":0,"belt":0},"backlog":{"normal":3,"backlog":3,"belt":0},"belt":{"normal":2,"backlog":3,"belt":0}}',
    examples: [
      'Example (pred=normal, truth=belt): line=L1 shift=am bins=42 jam=0 pickers=5 -> missort=9; draft assumed normal because hourly throughput hit target.',
      'Example (pred=backlog, truth=belt): line=L2 shift=pm bins=38 jam=3 pickers=4 -> missort=12; barcode scanner S2 misread 4 totes in a row.',
      'Example (pred=normal, truth=backlog): line=L3 shift=am bins=55 jam=0 pickers=3 -> missort=2; queue age doubled every 15 minutes.',
      'Example (pred=backlog, truth=normal): line=L4 shift=pm bins=40 jam=1 pickers=5 -> missort=1; one brief pause cleared within 3 minutes.',
      'Example (pred=normal, truth=belt): line=L5 shift=night bins=29 jam=2 pickers=4 -> missort=8; diverter flap stuck toward chute C three times.',
      'Example (pred=normal, truth=backlog): line=L6 shift=pm bins=51 jam=0 pickers=3 -> missort=4; inbound wave spiked above dock staffing.',
    ],
  },
  {
    repId: 'D3',
    domain: 'datacenter',
    confusionSummary: '{"healthy":{"healthy":5,"load":1,"link":0},"load":{"healthy":2,"load":4,"link":0},"link":{"healthy":3,"load":1,"link":1}}',
    examples: [
      'Example (pred=healthy, truth=link): rack=R1 cpu=42% mem=58% retries=19 latency=91ms -> sla=miss; draft trusted low CPU and missed packet drops.',
      'Example (pred=load, truth=link): rack=R2 cpu=71% mem=63% retries=28 latency=140ms -> sla=miss; NIC port eth1 flapped four times.',
      'Example (pred=healthy, truth=load): rack=R3 cpu=88% mem=91% retries=0 latency=210ms -> sla=miss; GC pause stalled queue for 40 seconds.',
      'Example (pred=load, truth=healthy): rack=R4 cpu=65% mem=60% retries=0 latency=24ms -> sla=hit; short batch cron ended cleanly.',
      'Example (pred=healthy, truth=link): rack=R5 cpu=30% mem=44% retries=15 latency=77ms -> sla=miss; optical transceiver RX power degraded.',
      'Example (pred=link, truth=load): rack=R6 cpu=94% mem=89% retries=1 latency=320ms -> sla=miss; disk saturation caused request timeouts.',
    ],
  },
]

function extractLogSection(prompt) {
  const marker = 'Log (cycle | weather | initM | 1:id:act ... 6:id:act | endM | tended | bloom | net):\n'
  const idx = prompt.indexOf(marker)
  assert.ok(idx >= 0, 'Missing log section marker')
  return prompt.slice(idx + marker.length).trim()
}

function pickSixErrors(items, rawResponses, promptLookup, sourceName) {
  const quota = { saboteur: 2, ambiguous: 2, flipped: 1, normal_noise: 1 }
  const picked = []
  for (const diag of ['saboteur', 'ambiguous', 'flipped', 'normal_noise']) {
    const candidates = items.filter((it) => it.pred !== null && !it.exactOk && it.truthDiag === diag)
    assert.ok(candidates.length >= quota[diag], `${sourceName} lacks enough ${diag} errors: ${candidates.length}`)
    for (const it of candidates.slice(0, quota[diag])) {
      const r = rawResponses.find((x) => x.caseId === it.caseId)
      const prompt = promptLookup(it.caseId)
      assert.ok(r && prompt, `Missing raw/prompt for ${sourceName}/${it.caseId}`)
      picked.push({
        source: sourceName,
        caseId: it.caseId,
        truthDiag: it.truthDiag,
        truthCulprit: it.truthCulprit,
        predDiag: it.pred.diagnosis,
        predCulprit: it.pred.culprit,
        draftExcerpt: String(r.rawContent ?? '').slice(0, 400).replace(/\s+/g, ' ').trim(),
        log: extractLogSection(prompt),
      })
    }
  }
  return picked
}

export function buildTasks() {
  const calCases = JSON.parse(readFileSync(new URL('../../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  const cal2Raw = JSON.parse(readFileSync(new URL('../../results/llm-cal2/raw.json', import.meta.url), 'utf8'))
  const cal2Score = JSON.parse(readFileSync(new URL('../../results/llm-cal2/score.json', import.meta.url), 'utf8'))
  const trCases = JSON.parse(readFileSync(new URL('../../results/llm-transfer/cases.json', import.meta.url), 'utf8'))
  const trRaw = JSON.parse(readFileSync(new URL('../../results/llm-transfer/raw.json', import.meta.url), 'utf8'))
  const trScore = JSON.parse(readFileSync(new URL('../../results/llm-transfer/score.json', import.meta.url), 'utf8'))
  const dsCases = JSON.parse(readFileSync(new URL('../../results/llm-distill/cases.json', import.meta.url), 'utf8'))
  const dsRaw = JSON.parse(readFileSync(new URL('../../results/llm-distill/raw.json', import.meta.url), 'utf8'))
  const dsScore = JSON.parse(readFileSync(new URL('../../results/llm-distill/score.json', import.meta.url), 'utf8'))

  const realPacks = [
    {
      repId: 'C1',
      confusion: cal2Score.arms.scratchpad.confusion,
      errors: pickSixErrors(
        cal2Score.arms.scratchpad.items,
        cal2Raw.arms.scratchpad.responses,
        (id) => calCases.cases.find((x) => x.caseId === id)?.prompt,
        'llm-cal2',
      ),
    },
    {
      repId: 'C2',
      confusion: trScore.arms.neutral.confusion,
      errors: pickSixErrors(
        trScore.arms.neutral.items,
        trRaw.arms.neutral.responses,
        (id) => trCases.arms.neutral.find((x) => x.caseId === id)?.prompt,
        'llm-transfer',
      ),
    },
    {
      repId: 'C3',
      confusion: dsScore.arms.neutral.confusion,
      errors: pickSixErrors(
        dsScore.arms.neutral.items,
        dsRaw.arms.neutral.responses,
        (id) => dsCases.arms.neutral.find((x) => x.caseId === id)?.prompt,
        'llm-distill',
      ),
    },
  ]

  // Verify strict mutual exclusion of the 18 real error IDs
  const allRealIds = realPacks.flatMap((p) => p.errors.map((e) => `${e.source}:${e.caseId}`))
  assert.equal(new Set(allRealIds).size, 18, 'Real error IDs across C1..C3 must be strictly disjoint')

  const tasks = []

  // B1..B3: rule-only (zero historical errors, zero confusion matrix)
  for (let i = 1; i <= 3; i++) {
    tasks.push({
      arm: 'B_rule_only',
      repId: `B${i}`,
      repIndex: i,
      priorIds: [],
      metaPrompt: [
        'You are preparing to analyze unseen 12-cycle diagnostic logs under the following public rules and labels:',
        '',
        PUBLIC_RULES_BLOCK,
        TASK_FOOTER,
      ].join('\n'),
    })
  }

  // C1..C3: public rules + disjoint real mistake packets
  for (let i = 0; i < 3; i++) {
    const pack = realPacks[i]
    const lines = [
      'You previously analyzed 12-cycle diagnostic logs under the following public rules and labels:',
      '',
      PUBLIC_RULES_BLOCK,
      '',
      'Your prior run confusion matrix (rows = truth, columns = prediction):',
      JSON.stringify(pack.confusion),
      '',
      'Below are 6 of your actual mistakes from that prior run:',
    ]
    for (const e of pack.errors) {
      lines.push(
        '',
        `Mistake example (prior_pred=${e.predDiag}/${e.predCulprit}, truth=${e.truthDiag}/${e.truthCulprit}):`,
        `Your excerpted draft: ${e.draftExcerpt}`,
        'Log:',
        e.log,
      )
    }
    lines.push(TASK_FOOTER)
    tasks.push({
      arm: 'C_real_exp',
      repId: pack.repId,
      repIndex: i + 1,
      priorIds: pack.errors.map((e) => `${e.source}:${e.caseId}`),
      metaPrompt: lines.join('\n'),
    })
  }

  // D1..D3: public rules + unrelated domain mistake packets (no garden vocabulary)
  for (let i = 0; i < 3; i++) {
    const pack = IRRELEVANT_PACKETS[i]
    const lines = [
      'You are preparing to analyze unseen 12-cycle diagnostic logs under the following public rules and labels:',
      '',
      PUBLIC_RULES_BLOCK,
      '',
      `Separate unrelated past audit (${pack.domain} summary, not from this task):`,
      pack.confusionSummary,
      ...pack.examples,
      TASK_FOOTER,
    ]
    tasks.push({
      arm: 'D_irrelevant_exp',
      repId: pack.repId,
      repIndex: i + 1,
      priorIds: [`irrelevant:${pack.domain}`],
      metaPrompt: lines.join('\n'),
    })
  }

  return tasks
}

async function callOne({ baseUrl, apiKey, model, metaPrompt }) {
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
        temperature: TEMPERATURE,
        max_tokens: MAX_TOKENS,
        messages: [
          {
            role: 'system',
            content:
              'You are a careful analyst writing a concise, reusable diagnostic procedure for unseen 12-cycle logs.',
          },
          { role: 'user', content: metaPrompt },
        ],
      }),
      signal: controller.signal,
    })
    const latencyMs = Date.now() - t0
    const text = await resp.text()
    if (!resp.ok) throw Error(`HTTP ${resp.status}: ${text.slice(0, 200)}`)
    const json = JSON.parse(text)
    const choice = json.choices?.[0]
    return {
      status: resp.status,
      finishReason: choice?.finish_reason ?? null,
      rawContent: choice?.message?.content ?? '',
      responseModel: json.model ?? null,
      latencyMs,
      usage: json.usage
        ? {
            prompt_tokens: json.usage.prompt_tokens ?? 0,
            completion_tokens: json.usage.completion_tokens ?? 0,
            total_tokens: json.usage.total_tokens ?? 0,
          }
        : null,
    }
  } finally {
    clearTimeout(timer)
  }
}

async function main() {
  if (process.argv[2] !== 'study') throw Error('Usage: node research/llm-expid/distill.mjs study')
  const baseUrl = (process.env.YUSHENG_LLM_BASE_URL || 'http://127.0.0.1:8327/v1').replace(/\/+$/, '')
  const apiKey = process.env.YUSHENG_LLM_API_KEY
  const model = process.env.YUSHENG_LLM_MODEL || 'buddy:deepseek-v4.1-flash'
  if (!apiKey) throw Error('Missing YUSHENG_LLM_API_KEY environment variable')

  const tasks = buildTasks()
  const results = new Array(tasks.length)
  let nextIdx = 0

  async function worker() {
    while (true) {
      const idx = nextIdx++
      if (idx >= tasks.length) return
      const task = tasks[idx]
      const res = await callOne({ baseUrl, apiKey, model, metaPrompt: task.metaPrompt })
      const distilledBlock = res.rawContent.trim()
      const byteLength = Buffer.byteLength(distilledBlock, 'utf8')
      assert.equal(res.finishReason, 'stop', `${task.repId} did not stop cleanly: ${res.finishReason}`)
      assert.ok(distilledBlock.length > 0, `${task.repId} returned empty block`)
      assert.ok(byteLength <= MAX_BYTES, `${task.repId} too large: ${byteLength} > ${MAX_BYTES}`)
      assert.ok(!/\b(?:cal|tr|ds)-\d+/i.test(distilledBlock), `${task.repId} leaked a prior case id`)
      assert.ok(!/Bearer\s+[A-Za-z0-9._-]+/i.test(distilledBlock))
      assert.ok(!distilledBlock.includes(apiKey))
      results[idx] = {
        arm: task.arm,
        repId: task.repId,
        repIndex: task.repIndex,
        priorIds: task.priorIds,
        byteLength,
        metaPrompt: task.metaPrompt,
        ...res,
        distilledBlock,
      }
      console.log(
        `[${task.repId}] status=${res.status} finish=${res.finishReason} bytes=${byteLength} ${res.latencyMs}ms tok=${res.usage?.total_tokens ?? 0}`,
      )
      await sleep(SLOT_GAP_MS)
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))

  const out = {
    endpoint: baseUrl,
    requestedModel: model,
    temperature: TEMPERATURE,
    maxTokens: MAX_TOKENS,
    concurrency: CONCURRENCY,
    totalDistills: results.length,
    blocks: results,
  }
  mkdirSync(new URL('../../results/llm-expid/', import.meta.url), { recursive: true })
  writeFileSync(new URL('../../results/llm-expid/distilled.json', import.meta.url), JSON.stringify(out, null, 2) + '\n', {
    flag: 'wx',
  })
  console.log(`llm-expid distilled sealed: ${results.length} blocks`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
