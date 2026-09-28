// The embedding engine, in its own worker so a 200 MB model load and each
// inference stay off Obsidian's main thread. Bundled by esbuild into a string
// inside main.js (esbuild.config.mjs), started from a Blob URL.
//
// Nothing is fetched from the network here. The main thread hands over the
// verified model files as bytes; transformers.js asks its cache for each file
// and this worker's cache answers from those bytes, refusing any file it does
// not hold. The runtime binary is one of the verified files.

import './worker-env'; // first: transformers.js reads the environment as it loads
import { env, pipeline } from '@huggingface/transformers';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import { MODEL } from './model-files';

export type ToWorker =
  | { type: 'load'; files: Record<string, ArrayBuffer> }
  | { type: 'embed'; id: number; text: string };
export type FromWorker =
  | { type: 'loaded' }
  | { type: 'vector'; id: number; vector: number[] }
  | { type: 'error'; id?: number; message: string };

const WASM = 'ort-wasm-simd-threaded.asyncify.wasm';
let extractor: FeatureExtractionPipeline | null = null;
const post = (m: FromWorker) => self.postMessage(m);

async function load(files: Record<string, ArrayBuffer>): Promise<void> {
  const wasm = files[WASM];
  if (!wasm) throw new Error('the runtime binary is missing');
  const onnx = env.backends.onnx as { wasm?: { wasmBinary?: ArrayBuffer; numThreads?: number } } | undefined;
  if (!onnx?.wasm) throw new Error('transformers.js found no WebAssembly runtime');
  // Handed the binary, onnxruntime fetches nothing; its loader is in this bundle.
  onnx.wasm.wasmBinary = wasm;
  // Threads need cross-origin isolation, which an Obsidian window does not have.
  onnx.wasm.numThreads = 1;
  env.allowLocalModels = false;
  env.useBrowserCache = false;
  env.useWasmCache = false;
  env.useCustomCache = true;
  // transformers.js asks for some files at `main` whatever revision it is
  // given; the bytes served are always the pinned revision's.
  env.customCache = {
    match: async (request: string | Request) => {
      const url = typeof request === 'string' ? request : request.url;
      const path = /\/resolve\/[^/]+\/(.+)$/.exec(url)?.[1];
      const bytes = path ? files[path] : undefined;
      if (!bytes) throw new Error(`refusing to fetch ${url}: not one of the verified files`);
      return new Response(bytes);
    },
    put: async () => {},
  };
  extractor = await pipeline('feature-extraction', MODEL.repo, { dtype: MODEL.dtype, model_file_name: MODEL.file, revision: MODEL.revision, device: 'wasm' });
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'load') {
    try {
      await load(m.files);
      post({ type: 'loaded' });
    } catch (err) {
      post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  try {
    if (!extractor) throw new Error('the model is not loaded');
    const t = await extractor(m.text, { pooling: 'mean', normalize: true });
    post({ type: 'vector', id: m.id, vector: Array.from(t.data as Float32Array) });
  } catch (err) {
    post({ type: 'error', id: m.id, message: err instanceof Error ? err.message : String(err) });
  }
};
