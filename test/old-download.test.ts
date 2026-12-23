import { expect, test } from 'bun:test';
import { OldDownload } from '../src/old-download';

const DIR = '.obsidian/plugins/writing-better/model';
const WHOLE = { 'config.json': 1765, 'tokenizer_config.json': 1156830, 'tokenizer.json': 20323312, 'onnx/model_no_gather_q4.onnx': 529476, 'onnx/model_no_gather_q4.onnx_data': 194628608, 'ort-wasm-simd-threaded.asyncify.wasm': 26861777 };

/** Sizes in place of files. `locked` names files that cannot be removed. */
function disk(files: Record<string, number>, locked: string[] = []) {
  const at = new Map(Object.entries(files).map(([p, n]) => [`${DIR}/${p}`, n]));
  const folders = new Set([DIR, `${DIR}/onnx`].filter((f) => [...at.keys()].some((p) => p.startsWith(`${f}/`))));
  return {
    at, folders,
    stat: async (p: string) => (at.has(p) ? { type: 'file' as const, ctime: 0, mtime: 0, size: at.get(p) ?? 0 } : folders.has(p) ? { type: 'folder' as const, ctime: 0, mtime: 0, size: 0 } : null),
    remove: async (p: string) => { if (locked.some((l) => p.endsWith(l))) throw new Error(`EBUSY: resource busy, unlink '${p}'`); if (!at.delete(p)) throw new Error('ENOENT'); },
    list: async (f: string) => ({ files: [...at.keys()].filter((p) => p.startsWith(`${f}/`) && !p.slice(f.length + 1).includes('/')), folders: [...folders].filter((d) => d.startsWith(`${f}/`)) }),
    // As Obsidian 1.16 does it: without `recursive` it refuses each folder; with it, all goes.
    rmdir: async (f: string, recursive: boolean) => { if (!recursive) throw new Error('ERR_FS_EISDIR'); for (const p of [...at.keys()]) if (p.startsWith(`${f}/`)) at.delete(p); folders.delete(f); },
  };
}

const noLink = async () => false;

test('no download: nothing to say, nothing to delete', async () => {
  const old = new OldDownload(disk({}), DIR, noLink);
  expect(await old.bytes()).toBe(0);
  await old.remove();
});

test('to look deletes nothing; to delete takes every file and the empty folders', async () => {
  const d = disk(WHOLE);
  const old = new OldDownload(d, DIR, noLink);
  expect(await old.bytes()).toBe(243501768);
  expect(d.at.size).toBe(6);
  await old.remove();
  expect([d.at.size, d.folders.size, await old.bytes()]).toEqual([0, 0, 0]);
});

test('a download that stopped half way counts and goes too', async () => {
  const d = disk({ 'config.json': 1765, 'onnx/model_no_gather_q4.onnx_data.download': 5000 });
  const old = new OldDownload(d, DIR, noLink);
  expect(await old.bytes()).toBe(6765);
  await old.remove();
  expect(d.at.size).toBe(0);
});

test('a file that the plugin did not bring stays, and its folder with it', async () => {
  const d = disk({ ...WHOLE, 'onnx/mine.onnx': 7, 'notes.md': 3 });
  const old = new OldDownload(d, DIR, noLink);
  expect(await old.bytes()).toBe(243501768);
  await old.remove();
  expect([...d.at.keys()]).toEqual([`${DIR}/onnx/mine.onnx`, `${DIR}/notes.md`]);
  expect(d.folders.size).toBe(2);
});

test('one file is in use: the others go, and the reason is told', async () => {
  const d = disk(WHOLE, ['.wasm']);
  const old = new OldDownload(d, DIR, noLink);
  await expect(old.remove()).rejects.toThrow('EBUSY');
  expect(await old.bytes()).toBe(26861777);
});

test('two quick presses are one deletion', async () => {
  const d = disk(WHOLE);
  const old = new OldDownload(d, DIR, noLink);
  await Promise.all([old.remove(), old.remove()]);
  expect(d.at.size).toBe(0);
});

test('behind a link nothing is deleted, and it says so: the folder, a folder in it, one file', async () => {
  for (const [link, left] of [['', 6], ['/onnx', 2], ['/tokenizer.json', 1]] as const) {
    const d = disk(WHOLE);
    const old = new OldDownload(d, DIR, async (p) => p === `${DIR}${link}`);
    expect(await old.remove()).toBe('linked');
    expect(d.at.size).toBe(left);
    expect(d.folders.has(DIR)).toBe(true);
  }
});

test('a link beside the files leads nowhere: Obsidian cannot list the folder, but the files went and nothing failed', async () => {
  const d = { ...disk({ 'config.json': 1765 }), list: async () => { throw new Error('ENOENT'); } };
  expect(await new OldDownload(d, DIR, noLink).remove()).toBe('gone');
  expect([d.at.size, d.folders.has(DIR)]).toEqual([0, true]);
});

test('an empty folder behind a link stays', async () => {
  const d = disk({ 'config.json': 1765 });
  d.folders.add(`${DIR}/onnx`);
  await new OldDownload(d, DIR, async (p) => p === `${DIR}/onnx`).remove();
  expect(d.folders.has(`${DIR}/onnx`)).toBe(true);
});
