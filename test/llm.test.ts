import { describe, expect, test } from 'bun:test';
import { chatJson } from '../src/llm';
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
