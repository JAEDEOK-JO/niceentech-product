import { readOutputText, readReasoning, readResponseStream } from './readResponseStream.ts'

const RESPONSES_URL = 'https://api.openai.com/v1/responses'
const MODEL = 'gpt-6.2-sol'
const AGENT_EFFORT = 'medium'

type CallOptions = {
  effort: string
  summary?: boolean
  signal?: AbortSignal
  onReasoning?: (delta: string) => void
}

export type ResponseItem = Record<string, unknown>

function apiKey() {
  const key = (Deno.env.get('OPENAI_CHATBOT_API_KEY') ?? '').trim()
  if (!key) throw new Error('openai_key_missing')
  return key
}

function requestBody(body: Record<string, unknown>, stream: boolean, options: CallOptions) {
  const summary = options.summary !== false
  return {
    model: MODEL,
    store: false,
    max_output_tokens: 64_000,
    ...body,
    stream,
    reasoning: summary ? { effort: options.effort, summary: 'detailed' } : { effort: options.effort },
  }
}

function requestSignal(signal: AbortSignal | undefined, ms: number) {
  const timeout = AbortSignal.timeout(ms)
  if (!signal) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout])
  const controller = new AbortController()
  const abort = () => controller.abort()
  timeout.addEventListener('abort', abort)
  signal.addEventListener('abort', abort)
  if (signal.aborted || timeout.aborted) controller.abort()
  return controller.signal
}

async function postResponse(payload: Record<string, unknown>, signal?: AbortSignal) {
  try {
    return await fetch(RESPONSES_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: requestSignal(signal, 120_000),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('openai_timeout')
  }
}

async function complete(body: Record<string, unknown>, options: CallOptions) {
  const { signal, onReasoning } = options
  const response = await postResponse(requestBody(body, true, options), signal)

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`openai_${response.status}:${detail.slice(0, 180)}`)
  }

  const streamed = response.headers.get('content-type')?.includes('text/event-stream')
  if (!streamed) {
    const payload = (await response.json()) as Record<string, unknown>
    const reasoning = readReasoning(payload)
    if (reasoning) onReasoning?.(reasoning)
    return {
      text: readOutputText(payload),
      reasoning,
      output: (Array.isArray(payload.output) ? payload.output : []) as ResponseItem[],
    }
  }

  if (!response.body) throw new Error('openai_empty')
  const result = await readResponseStream(response.body, onReasoning)
  return { ...result, output: result.output as ResponseItem[] }
}

// 분석가 한 단계. 도구 호출이 있으면 output 에 function_call 이 담겨 돌아온다.
export async function respond(
  instructions: string,
  input: ResponseItem[],
  tools: Record<string, unknown>[],
  options: { final?: boolean; signal?: AbortSignal; onReasoning?: (delta: string) => void },
) {
  return complete(
    {
      instructions,
      input,
      tools,
      tool_choice: options.final ? 'none' : 'auto',
      parallel_tool_calls: true,
      include: ['reasoning.encrypted_content'],
    },
    { effort: AGENT_EFFORT, signal: options.signal, onReasoning: options.onReasoning },
  )
}

export async function translateToKorean(text: string, signal?: AbortSignal) {
  const prompt = `다음 글을 자연스러운 한국어로 옮긴다. 굵은 제목도 한국어로 옮기고 ** 표시는 유지한다. SQL 과 자료 이름은 그대로 둔다. 옮긴 글만 출력한다.

${text}`
  const result = await complete({ input: [{ role: 'user', content: prompt }] }, {
    effort: 'low',
    summary: false,
    signal,
  })
  if (!result.text) throw new Error('openai_empty')
  return result.text
}
