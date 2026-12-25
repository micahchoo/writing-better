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

/** The error a stop raises, so the caller can tell it from a failure. */
export class Stopped extends Error {
  constructor() {
    super('Stopped');
  }
}

/** The person changed where the text goes, or to which model. No more of it goes to the old place. */
export class Changed extends Error {}

/** The text is not what it was when the request was planned. What it was does not go. */
export class TextChanged extends Error {}

/** What goes to the model. */
export interface Request {
  messages: Message[];
  schema: object;
  maxTokens: number;
}

/**
 * Sends one request and gives the answer. The request can wait for its turn, for
 * minutes, and the writer goes on editing. So it is made when it goes: `make`
 * looks at the text as it is then, and throws `TextChanged` if it is another.
 */
export type Chat = (make: () => Request | Promise<Request>) => Promise<unknown>;

/** A reply came, but not one to work with. A shorter request can do better. */
export class BadReply extends Error {}

const DEFAULT_TIMEOUT_MS = 120_000;
/** A list of names takes no thought. */
const CHECK_TIMEOUT_MS = 15_000;

export async function chatJson(cfg: LlmConfig, messages: Message[], schema: object, maxTokens: number, signal?: AbortSignal): Promise<unknown> {
  if (signal?.aborted) throw new Stopped();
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
  const res = await within(timeoutMs, `no reply after ${Math.round(timeoutMs / 1000)} s`, cfg.fetcher(url, { method: 'POST', headers, body }), signal);
  // llama.cpp says so when a request is longer than its context. Ollama does not.
  if ((res.status === 400 || res.status === 413) && /context|too long|too large/i.test(res.text)) throw new BadReply('the request is too long for the server');
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}: ${res.text.slice(0, 200)}`);
  let parsed: { choices?: { finish_reason?: string; message?: { content?: string } }[] } | null;
  try {
    parsed = JSON.parse(res.text) as typeof parsed;
  } catch {
    throw new BadReply('the reply is not JSON');
  }
  const choice = parsed?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string') throw new BadReply('no message content in the reply');
  if (!content.trim()) {
    throw new BadReply(choice?.finish_reason === 'length'
      ? `empty reply: the model used its whole ${maxTokens}-token budget before answering`
      : `empty reply (finish_reason: ${choice?.finish_reason ?? 'absent'})`);
  }
  try {
    return JSON.parse(content) as unknown;
  } catch {
    throw new BadReply(`the reply is not JSON: ${content.slice(0, 80)}`);
  }
}

/** The server is there and says no to all of it: a wrong key, or no such model or address. To ask again changes nothing. */
export const isRefusal = (message: string): boolean => /^HTTP 40[134]\b/.test(message);

/** What the writer is told when a call fails: what went wrong and what to do. */
export function explainError(message: string, cfg: Pick<LlmConfig, 'baseUrl' | 'model'>): string {
  if (/ERR_CONNECTION|ECONNREFUSED|ENOTFOUND|ERR_NAME_NOT_RESOLVED|Failed to fetch/i.test(message)) {
    return `Can’t reach ${cfg.baseUrl}. Is the server running?`;
  }
  if (/HTTP 404/.test(message) && /model/i.test(message)) return missingModel(cfg.model);
  if (/HTTP 40[13]/.test(message)) return 'The server refused the API key. Check it in Writing Better’s settings.';
  if (/wrong shape|the answer (?:quotes|writes)|not JSON|no message content|empty reply/.test(message)) {
    return 'The model’s reply could not be used. Try again; a larger model fails less often.';
  }
  if (/too long for the server/.test(message)) return `The text is too long for the context of ${cfg.model} on this server. Give the model a longer context, 4096 tokens or more.`;
  return message;
}

const missingModel = (model: string) => `The server has no model named “${model}”. With Ollama, run: ollama pull ${model}`;

/**
 * What a model's name says against it; '' when nothing does. A name is all
 * that the list gives: a cloud model copied to a plain name passes for a local one.
 */
export function modelNote(model: string): string {
  if (/cloud/i.test(model)) return 'may not be on this computer';
  return isEmbedding(model) ? 'may be for search only' : '';
}
/** llama.cpp names a model by its path; the folders say nothing about it. */
const isEmbedding = (model: string) => /embed|bge-|minilm|rerank/i.test(model.split(/[\\/]/).pop() ?? '');

export type ServerCheck =
  | { ok: true }
  /** `choices`: the models that the server does have. */
  | { ok: false; problem: string; choices?: string[] };

/** Ask the server which models it has, before the writer asks it to coach. Only the model in the settings will do. */
export async function checkServer(cfg: LlmConfig): Promise<ServerCheck> {
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/models';
  const headers: Record<string, string> = {};
  const key = cfg.apiKey?.trim();
  if (key) headers['Authorization'] = `Bearer ${key}`;
  const limit = cfg.timeoutMs ?? CHECK_TIMEOUT_MS;
  try {
    const res = await within(limit, `No answer from ${cfg.baseUrl} in ${limit / 1000} s. Check the server address in the settings, or restart the server.`, cfg.fetcher(url, { method: 'GET', headers, body: '' }));
    if (res.status < 200 || res.status >= 300) return { ok: false, problem: explainError(`HTTP ${res.status}: ${res.text.slice(0, 200)}`, cfg) };
    const listed = modelsIn(res.text);
    if (!listed) return { ok: false, problem: `${cfg.baseUrl} did not answer with a list of models. Check the server address in the settings. For Ollama it ends in /v1.` };
    if (listed.includes(cfg.model) || listed.includes(`${cfg.model}:latest`)) return { ok: true };
    if (!listed.length) return { ok: false, problem: missingModel(cfg.model) };
    const choices = [...listed.filter((id) => !isEmbedding(id)), ...listed.filter(isEmbedding)];
    return { ok: false, problem: `The server has no model named “${cfg.model}”. ${choices.length === 1 ? 'It has one model:' : 'Choose one that it has:'}`, choices };
  } catch (e) {
    return { ok: false, problem: explainError(e instanceof Error ? e.message : String(e), cfg) };
  }
}

/** The names in the answer, each once; null when it is no such list. */
function modelsIn(text: string): string[] | null {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof answer !== 'object' || answer === null) return null;
  const { data } = answer as { data?: unknown };
  const ids = (Array.isArray(data) ? data : []).map((m: { id?: unknown } | null) => m?.id);
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))];
}

/**
 * `work`, or an error that says `late` when it takes longer, or `Stopped` as
 * soon as the signal says so. The work itself goes on, for `requestUrl` cannot
 * be stopped; nobody looks at what it brings.
 */
async function within<T>(ms: number, late: string, work: Promise<T>, signal?: AbortSignal): Promise<T> {
  let timer: number | undefined; // the DOM's setTimeout returns a number
  let stop = () => {};
  const ended = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(late)), ms);
    stop = () => reject(new Stopped());
    signal?.addEventListener('abort', stop, { once: true });
  });
  try {
    return await Promise.race([work, ended]);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}
