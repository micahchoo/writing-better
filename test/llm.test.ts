import { describe, expect, test } from 'bun:test';
import { chatJson, checkServer, explainError } from '../src/llm';
import type { Fetcher, LlmConfig } from '../src/llm';

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
function server(reply: { status?: number; content?: string; finish?: string; text?: string }) {
  const sent: Sent[] = [];
  const fetcher: Fetcher = async (url, init) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const text = reply.text ?? JSON.stringify({ choices: [{ finish_reason: reply.finish ?? 'stop', message: { content: reply.content ?? '' } }] });
    return { status: reply.status ?? 200, text };
  };
  return { sent, fetcher };
}
const cfg = (fetcher: Fetcher, extra: Partial<LlmConfig> = {}): LlmConfig => ({ baseUrl: 'http://127.0.0.1:8088/v1/', model: 'm', fetcher, ...extra });
const SCHEMA = { type: 'object' };

describe('chatJson', () => {
  test('posts to /chat/completions with the schema as response_format and returns the parsed content', async () => {
    const { sent, fetcher } = server({ content: '{"a":1}' });
    expect(await chatJson(cfg(fetcher), [{ role: 'user', content: 'hi' }], SCHEMA, 500)).toEqual({ a: 1 });
    const [s] = sent;
    expect(s?.url).toBe('http://127.0.0.1:8088/v1/chat/completions');
    expect(s?.body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: SCHEMA } });
    expect(s?.body.temperature).toBe(0);
    expect(s?.body.max_tokens).toBe(500);
  });
  test('sends a bearer key only when one is set', async () => {
    const a = server({ content: '{}' });
    await chatJson(cfg(a.fetcher), [], SCHEMA, 10);
    expect(a.sent[0]?.headers.Authorization).toBeUndefined();
    const b = server({ content: '{}' });
    await chatJson(cfg(b.fetcher, { apiKey: ' k ' }), [], SCHEMA, 10);
    expect(b.sent[0]?.headers.Authorization).toBe('Bearer k');
  });
  test('an HTTP error carries the status and the server’s words', async () => {
    const { fetcher } = server({ status: 404, text: 'model "m" not found' });
    expect(chatJson(cfg(fetcher), [], SCHEMA, 10)).rejects.toThrow('HTTP 404: model "m" not found');
  });
  test('an empty reply cut off by length says to raise the budget', async () => {
    const { fetcher } = server({ content: '', finish: 'length' });
    expect(chatJson(cfg(fetcher), [], SCHEMA, 10)).rejects.toThrow('token budget');
  });
  test('content that is not JSON is an error, not an empty answer', async () => {
    const { fetcher } = server({ content: 'Sure! Here is' });
    expect(chatJson(cfg(fetcher), [], SCHEMA, 10)).rejects.toThrow('not JSON');
  });
});

describe('explainError', () => {
  const c = { baseUrl: 'http://127.0.0.1:11434/v1', model: 'gemma3:4b' };
  test('a refused connection says the server is not running', () => {
    expect(explainError('net::ERR_CONNECTION_REFUSED', c)).toBe('Can’t reach http://127.0.0.1:11434/v1. Is the server running?');
  });
  test('a missing model names the model and the Ollama command', () => {
    expect(explainError('HTTP 404: {"error":"model \'gemma3:4b\' not found"}', c)).toBe('The server has no model named “gemma3:4b”. With Ollama, run: ollama pull gemma3:4b');
  });
  test('a refused key says so', () => {
    expect(explainError('HTTP 401: unauthorized', c)).toBe('The server refused the API key. Check it in Writing Better’s settings.');
  });
  test('an unusable reply suggests trying again', () => {
    expect(explainError('the reading came back in the wrong shape', c)).toBe('The model’s reply could not be used. Try again; a larger model fails less often.');
  });
  test('anything else passes through', () => {
    expect(explainError('no reply after 120 s', c)).toBe('no reply after 120 s');
  });
});

describe('checkServer', () => {
  const answer = (status: number, text: string): Fetcher => async () => ({ status, text });
  test('ok when the model is listed', async () => {
    expect(await checkServer(cfg(answer(200, JSON.stringify({ data: [{ id: 'm' }, { id: 'x' }] }))))).toEqual({ ok: true });
  });
  test('ok when a bare name matches Ollama\'s :latest tag', async () => {
    expect(await checkServer(cfg(answer(200, JSON.stringify({ data: [{ id: 'm:latest' }, { id: 'x' }] }))))).toEqual({ ok: true });
  });
  test('ok when the server serves one model, which llama.cpp answers to any name', async () => {
    expect(await checkServer(cfg(answer(200, JSON.stringify({ data: [{ id: 'gemma.gguf' }] }))))).toEqual({ ok: true });
  });
  test('names the missing model when the server answers without it', async () => {
    const r = await checkServer(cfg(answer(200, JSON.stringify({ data: [{ id: 'x' }, { id: 'y' }] }))));
    expect(r).toEqual({ ok: false, problem: 'The server has no model named “m”. With Ollama, run: ollama pull m' });
  });
  test('says the server cannot be reached when the request throws', async () => {
    const r = await checkServer(cfg(async () => { throw new Error('net::ERR_CONNECTION_REFUSED'); }));
    expect(r).toEqual({ ok: false, problem: 'Can’t reach http://127.0.0.1:8088/v1/. Is the server running?' });
  });
});
