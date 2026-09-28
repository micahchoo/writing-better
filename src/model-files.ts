// The embedding model and runtime, pinned. Downloaded on request into the
// plugin's folder and checked byte for byte before use; nothing else is
// fetched. See src/assets.ts.
//
// embeddinggemma-300m, 4-bit (the no-gather export): the retrieval climb's best single model
// (probes/FINDINGS.md). The runtime is onnxruntime-web's WebAssembly binary at
// exactly the version @huggingface/transformers 4.3.0 bundles, in the asyncify
// build that bundle's loader (inside main.js) expects.

export interface PinnedFile {
  /** Path under the plugin's model folder, and under the source URL. */
  path: string;
  url: string;
  bytes: number;
  sha256: string;
}

export const MODEL = {
  repo: 'onnx-community/embeddinggemma-300m-ONNX',
  revision: '5090578d9565bb06545b4552f76e6bc2c93e4a66',
  dtype: 'q4',
  // `model_q4` quantises its token lookup with GatherBlockQuantized, which the
  // WebAssembly runtime does not implement. The no-gather export leaves that
  // one lookup unquantised; retrieval on the dev set: 0.271 / 0.500 hit@1/@4
  // against 0.247 / 0.494.
  file: 'model_no_gather',
} as const;

export const ORT_VERSION = '1.31.0-dev.20260914-8d85527a0';

const hf = (path: string) => `https://huggingface.co/${MODEL.repo}/resolve/${MODEL.revision}/${path}`;

export const MODEL_FILES: PinnedFile[] = [
  { path: 'config.json', url: hf('config.json'), bytes: 1765, sha256: '6e1f06404b7163e0325ed2ea3e6781cde50f4a50b31780a95ad0d30e8404d77b' },
  { path: 'tokenizer_config.json', url: hf('tokenizer_config.json'), bytes: 1156830, sha256: '3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a' },
  { path: 'tokenizer.json', url: hf('tokenizer.json'), bytes: 20323312, sha256: '4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47' },
  { path: 'onnx/model_no_gather_q4.onnx', url: hf('onnx/model_no_gather_q4.onnx'), bytes: 529476, sha256: 'f2bae6947463c5eec82bd8e9a66483b40cef40fdf2b874f3e180f3ea88be34f0' },
  { path: 'onnx/model_no_gather_q4.onnx_data', url: hf('onnx/model_no_gather_q4.onnx_data'), bytes: 194628608, sha256: '2c315bb5ff8170ff0a0d6878d4bf852c0f14534ac80bb7f42645bafdcb4ce230' },
  {
    path: 'ort-wasm-simd-threaded.asyncify.wasm',
    url: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort-wasm-simd-threaded.asyncify.wasm`,
    bytes: 26861777,
    sha256: '49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082',
  },
];

export const TOTAL_BYTES = MODEL_FILES.reduce((s, f) => s + f.bytes, 0);
