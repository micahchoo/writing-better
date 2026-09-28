// One OpenAI-compatible chat call that must answer in JSON matching a schema.
// The transport is keep-writing's bonsai `chat` (src/bonsai.ts there): an
// injected fetcher, a timeout off `window`, and an empty reply reported as a
// failure rather than read as silence.
//
// No import from "obsidian": the plugin passes requestUrl, tests pass a fake.

export type Fetcher = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ status: number; text: string }>;

export interface LlmConfig {
  baseUrl: string;
  model: string;
  fetcher: Fetcher;
  /** Sent in a header, never logged. Empty for a local server. */
  apiKey?: string;
  timeoutMs?: number;
}

export type Message = { role: 'system' | 'user' | 'assistant'; content: string };

const DEFAULT_TIMEOUT_MS = 120_000;

export async function chatJson(cfg: LlmConfig, messages: Message[], schema: object, maxTokens: number): Promise<unknown> {
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const body = JSON.stringify({
    model: cfg.model,
    temperature: 0,
    max_tokens: maxTokens,
    messages,
    response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema } },
    // llama.cpp and vLLM read this; other servers ignore it. Thinking spends
    // the reply budget and a reading does not need it (probes: 3 s vs 27 s).
    chat_template_kwargs: { enable_thinking: false },
  });
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = cfg.apiKey?.trim();
  if (key) headers['Authorization'] = `Bearer ${key}`;

  const timeoutMs = cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timer: number | undefined; // the DOM's setTimeout returns a number
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(`no reply after ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
  });
  try {
    const res = await Promise.race([cfg.fetcher(url, { method: 'POST', headers, body }), timeout]);
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}: ${res.text.slice(0, 200)}`);
    const parsed = JSON.parse(res.text) as { choices?: { finish_reason?: string; message?: { content?: string } }[] };
    const choice = parsed.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string') throw new Error('no message content in the reply');
    if (!content.trim()) {
      throw new Error(choice?.finish_reason === 'length'
        ? `empty reply: the model used its whole ${maxTokens}-token budget before answering`
        : `empty reply (finish_reason: ${choice?.finish_reason ?? 'absent'})`);
    }
    try {
      return JSON.parse(content) as unknown;
    } catch {
      throw new Error(`the reply is not JSON: ${content.slice(0, 80)}`);
    }
  } finally {
    window.clearTimeout(timer);
  }
}

/** What the writer is told when a call fails: what went wrong and what to do. */
export function explainError(message: string, cfg: Pick<LlmConfig, 'baseUrl' | 'model'>): string {
  if (/ERR_CONNECTION|ECONNREFUSED|ENOTFOUND|ERR_NAME_NOT_RESOLVED|Failed to fetch/i.test(message)) {
    return `Can’t reach ${cfg.baseUrl}. Is the server running?`;
  }
  if (/HTTP 404/.test(message) && /model/i.test(message)) return missingModel(cfg.model);
  if (/HTTP 40[13]/.test(message)) return 'The server refused the API key. Check it in Writing Better’s settings.';
  if (/wrong shape|not JSON|no message content|empty reply/.test(message)) {
    return 'The model’s reply could not be used. Try again; a larger model fails less often.';
  }
  return message;
}

const missingModel = (model: string) => `The server has no model named “${model}”. With Ollama, run: ollama pull ${model}`;

/** Ask the server which models it has, before the writer asks it to coach. */
export async function checkServer(cfg: LlmConfig): Promise<{ ok: true } | { ok: false; problem: string }> {
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/models';
  const headers: Record<string, string> = {};
  const key = cfg.apiKey?.trim();
  if (key) headers['Authorization'] = `Bearer ${key}`;
  try {
    const res = await cfg.fetcher(url, { method: 'GET', headers, body: '' });
    if (res.status < 200 || res.status >= 300) return { ok: false, problem: explainError(`HTTP ${res.status}: ${res.text.slice(0, 200)}`, cfg) };
    const listed = (JSON.parse(res.text) as { data?: { id?: string }[] }).data?.map((m) => m.id) ?? [];
    // llama.cpp serves the one model it loaded whatever the request names it.
    const found = listed.length === 1 || listed.includes(cfg.model) || listed.includes(`${cfg.model}:latest`);
    return found ? { ok: true } : { ok: false, problem: missingModel(cfg.model) };
  } catch (e) {
    return { ok: false, problem: explainError(e instanceof Error ? e.message : String(e), cfg) };
  }
}
