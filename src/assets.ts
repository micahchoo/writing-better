// The embedding model's files: an explicit download, never automatic.
// qualitative-query's pattern (src/embedding-assets.ts there): pinned URLs,
// size and SHA-256 checked before a file is kept, written under a temporary
// name and renamed, so a half-written file is never mistaken for a whole one.
// The requests carry no vault text.

import { requestUrl } from 'obsidian';
import type { DataAdapter } from 'obsidian';
import { MODEL_FILES } from './model-files';
import type { PinnedFile } from './model-files';

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Files missing or of the wrong size. Empty when the model is ready to load. */
export async function missingFiles(adapter: DataAdapter, dir: string): Promise<PinnedFile[]> {
  const missing: PinnedFile[] = [];
  for (const f of MODEL_FILES) {
    const stat = await adapter.stat(`${dir}/${f.path}`);
    if (!stat || stat.size !== f.bytes) missing.push(f);
  }
  return missing;
}

export async function downloadModel(adapter: DataAdapter, dir: string, progress: (done: number, file: PinnedFile) => void): Promise<void> {
  let done = 0;
  for (const f of await missingFiles(adapter, dir)) {
    progress(done, f);
    const res = await requestUrl({ url: f.url, method: 'GET', throw: false });
    if (res.status !== 200 || res.arrayBuffer.byteLength !== f.bytes) throw new Error(`Download failed: ${f.path} (HTTP ${res.status}).`);
    if (await sha256(res.arrayBuffer) !== f.sha256) throw new Error(`Download checksum failed: ${f.path}.`);
    const target = `${dir}/${f.path}`;
    const folder = target.slice(0, target.lastIndexOf('/'));
    if (!await adapter.exists(folder)) await adapter.mkdir(folder);
    await adapter.writeBinary(`${target}.download`, res.arrayBuffer);
    if (await adapter.exists(target)) await adapter.remove(target);
    await adapter.rename(`${target}.download`, target);
    done += f.bytes;
  }
}

/** Every file's bytes, keyed by its pinned path. */
export async function readModel(adapter: DataAdapter, dir: string): Promise<Record<string, ArrayBuffer>> {
  const out: Record<string, ArrayBuffer> = {};
  for (const f of MODEL_FILES) out[f.path] = await adapter.readBinary(`${dir}/${f.path}`);
  return out;
}
