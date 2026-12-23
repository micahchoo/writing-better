import { describe, expect, test } from 'bun:test';
import { BadReply, Stopped, chatJson, checkServer, explainError, modelNote } from '../src/llm';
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
    await expect(chatJson(cfg(fetcher), [], SCHEMA, 10)).rejects.toThrow('HTTP 404: model "m" not found');
  });
  test('an empty reply cut off by length says to raise the budget', async () => {
    const { fetcher } = server({ content: '', finish: 'length' });
    await expect(chatJson(cfg(fetcher), [], SCHEMA, 10)).rejects.toThrow('token budget');
  });
  test('content that is not JSON is an error, not an empty answer', async () => {
    const { fetcher } = server({ content: 'Sure! Here is' });
    await expect(chatJson(cfg(fetcher), [], SCHEMA, 10)).rejects.toThrow('not JSON');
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
  const lists = (...ids: string[]) => cfg(answer(200, JSON.stringify({ data: ids.map((id) => ({ id })) })));
  test('ok when the model is listed', async () => {
    expect(await checkServer(lists('m', 'x'))).toEqual({ ok: true });
  });
  test('ok when a bare name matches Ollama\'s :latest tag', async () => {
    expect(await checkServer(lists('m:latest', 'x'))).toEqual({ ok: true });
  });
  test('another model is never used unasked, not even the only one: it is offered', async () => {
    for (const id of ['gemma.gguf', 'my-cloud:latest', 'gpt-oss:120b-cloud', 'M']) {
      expect(await checkServer(lists(id))).toEqual({ ok: false, problem: 'The server has no model named “m”. It has one model:', choices: [id] });
    }
  });
  test('the server has other models: it names them, to choose from; those that look like embedding models come last', async () => {
    const r = await checkServer(lists('nomic-embed-text:latest', 'x', '/home/ann/embedded/gemma.gguf', 'x', 'C:\\bge-m3\\y.gguf'));
    expect(r).toEqual({ ok: false, problem: 'The server has no model named “m”. Choose one that it has:', choices: ['x', '/home/ann/embedded/gemma.gguf', 'C:\\bge-m3\\y.gguf', 'nomic-embed-text:latest'] });
  });
  test('no model at all: it says how to get one', async () => {
    expect(await checkServer(lists())).toEqual({ ok: false, problem: 'The server has no model named “m”. With Ollama, run: ollama pull m' });
  });
  test('names that are no names are left out', async () => {
    for (const data of ['null', '[null]', '[{"id":5}]', '[{}]', '{}']) expect(await checkServer(cfg(answer(200, `{"data":${data}}`)))).toMatchObject({ ok: false, problem: expect.stringContaining('ollama pull m') });
  });
  test('an answer that is not a list of models: it points at the address, not at our parser', async () => {
    for (const text of ['<!DOCTYPE html><html>login</html>', '', 'null', '"x"']) {
      expect(await checkServer(cfg(answer(200, text)))).toEqual({ ok: false, problem: 'http://127.0.0.1:8088/v1/ did not answer with a list of models. Check the server address in the settings. For Ollama it ends in /v1.' });
    }
  });
  test('a server that takes the question and never answers: after the limit it says what to do', async () => {
    const r = await checkServer({ ...cfg(() => new Promise(() => {})), timeoutMs: 20 });
    expect(r).toEqual({ ok: false, problem: 'No answer from http://127.0.0.1:8088/v1/ in 0.02 s. Check the server address in the settings, or restart the server.' });
  });
  test('a name says what the model may be', () => {
    expect(['my-cloud:latest', 'Kimi:CLOUD', 'gpt-oss:120b-cloud'].map(modelNote)).toEqual(Array(3).fill('may not be on this computer'));
    expect(['nomic-embed-text', 'hf.co/BAAI/bge-m3'].map(modelNote)).toEqual(Array(2).fill('may be for search only'));
    expect(['qwen3:8b', '/home/ann/embedded/gemma.gguf'].map(modelNote)).toEqual(['', '']);
  });
  test('says the server cannot be reached when the request throws', async () => {
    const r = await checkServer(cfg(async () => { throw new Error('net::ERR_CONNECTION_REFUSED'); }));
    expect(r).toEqual({ ok: false, problem: 'Can’t reach http://127.0.0.1:8088/v1/. Is the server running?' });
  });
});

describe('Stop during a reply', () => {
  test('it ends at once, and a late reply is not used', async () => {
    let late = (_: { status: number; text: string }) => {};
    const stop = new AbortController();
    const reply = chatJson({ baseUrl: 'http://x/v1', model: 'm', fetcher: () => new Promise((done) => { late = done; }) }, [], {}, 10, stop.signal);
    stop.abort();
    await expect(reply).rejects.toBeInstanceOf(Stopped);
    late({ status: 200, text: '{}' });
  });
  test('after a stop nothing is sent', async () => {
    const stop = new AbortController();
    stop.abort();
    let sent = 0;
    await expect(chatJson({ baseUrl: 'http://x/v1', model: 'm', fetcher: async () => { sent++; return { status: 200, text: '' }; } }, [], {}, 10, stop.signal)).rejects.toBeInstanceOf(Stopped);
    expect(sent).toBe(0);
  });
  test('a request longer than the context: llama.cpp says so, and the person is told what to do', async () => {
    const text = '{"error":{"code":400,"message":"the request exceeds the available context size, try increasing it"}}';
    const e = await chatJson({ baseUrl: 'http://x/v1', model: 'm', fetcher: async () => ({ status: 400, text }) }, [], {}, 10).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(BadReply);
    expect(explainError((e as Error).message, { baseUrl: '', model: 'm' })).toContain('4096');
  });
});
