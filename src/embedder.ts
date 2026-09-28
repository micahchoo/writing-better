// The main thread's side of the embedding worker: one worker per plugin,
// started on first use, one request at a time in flight per id.

import type { FromWorker, ToWorker } from './embed-worker';

declare const EMBED_WORKER_SOURCE: string;

const EMBED_TIMEOUT_MS = 60_000;

export class Embedder {
  private worker: Worker | null = null;
  private loading: Promise<void> | null = null;
  private next = 0;
  private waiting = new Map<number, { resolve: (v: number[]) => void; reject: (e: Error) => void }>();

  /** `read` is called once, on first use: the verified model files. */
  constructor(private readonly read: () => Promise<Record<string, ArrayBuffer>>) {}

  private start(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const files = await this.read();
      const url = URL.createObjectURL(new Blob([EMBED_WORKER_SOURCE], { type: 'text/javascript' }));
      const worker = new Worker(url, { type: 'module' });
      URL.revokeObjectURL(url);
      this.worker = worker;
      await new Promise<void>((resolve, reject) => {
        worker.onmessage = (e: MessageEvent<FromWorker>) => {
          const m = e.data;
          if (m.type === 'loaded') resolve();
          else if (m.type === 'error' && m.id === undefined) reject(new Error(`The embedding model did not load: ${m.message}`));
          else this.answer(m);
        };
        worker.onerror = (e) => reject(new Error(`The embedding worker failed: ${e.message}`));
        const message: ToWorker = { type: 'load', files };
        worker.postMessage(message, Object.values(files));
      });
      worker.onmessage = (e: MessageEvent<FromWorker>) => this.answer(e.data);
      // A worker that dies after loading must not leave a caller waiting.
      worker.onerror = (e) => this.fail(new Error(`The embedding worker failed: ${e.message}`));
    })();
    // A failed load may be retried, after a download, say.
    this.loading.catch(() => this.dispose());
    return this.loading;
  }

  private answer(m: FromWorker): void {
    if (m.type === 'loaded' || m.id === undefined) return;
    const w = this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id);
    if (m.type === 'vector') w.resolve(m.vector);
    else if (m.type === 'error') w.reject(new Error(m.message));
  }

  async embed(text: string): Promise<number[]> {
    await this.start();
    const worker = this.worker;
    if (!worker) throw new Error('The embedding worker is not running.');
    const id = this.next++;
    return new Promise((resolve, reject) => {
      // A query takes seconds; one that takes this long means the worker is
      // stuck, and the next call should start a fresh one.
      const timer = window.setTimeout(() => this.fail(new Error('The embedding model stopped answering.')), EMBED_TIMEOUT_MS);
      this.waiting.set(id, {
        resolve: (v) => { window.clearTimeout(timer); resolve(v); },
        reject: (e) => { window.clearTimeout(timer); reject(e); },
      });
      const message: ToWorker = { type: 'embed', id, text };
      worker.postMessage(message);
    });
  }

  /** Reject everything in flight and drop the worker; the next call starts a new one. */
  private fail(error: Error): void {
    const waiting = [...this.waiting.values()];
    this.waiting.clear();
    this.dispose();
    for (const w of waiting) w.reject(error);
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.loading = null;
    for (const w of this.waiting.values()) w.reject(new Error('The embedding worker stopped.'));
    this.waiting.clear();
  }
}
