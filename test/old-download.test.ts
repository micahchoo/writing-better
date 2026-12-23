import { expect, test } from 'bun:test';
import { oldDownload, oldDownloadText } from '../src/old-download';

const DIR = '.obsidian/plugins/writing-better/model';

/** Sizes in place of files. It has nothing that deletes. */
function disk(files: Record<string, number>, unreadable = '') {
  const at = new Map(Object.entries(files).map(([p, n]) => [`${DIR}/${p}`, n]));
  const stat = (type: 'file' | 'folder', size: number) => ({ type, ctime: 0, mtime: 0, size });
  const isFolder = (f: string) => [...at.keys()].some((p) => p.startsWith(`${f}/`));
  return {
    stat: async (p: string) => (at.has(p) ? stat('file', at.get(p) ?? 0) : isFolder(p) ? stat('folder', 0) : null),
    list: async (f: string) => {
      if (f === `${DIR}${unreadable}`) throw new Error('ENOENT');
      const names = [...at.keys()].filter((p) => p.startsWith(`${f}/`)).map((p) => p.slice(f.length + 1));
      return { files: names.filter((n) => !n.includes('/')).map((n) => `${f}/${n}`), folders: [...new Set(names.filter((n) => n.includes('/')).map((n) => `${f}/${n.split('/')[0]}`))] };
    },
  };
}

const DATA = 'onnx/model_no_gather_q4.onnx_data';
const WHOLE = { 'config.json': 5, 'tokenizer.json': 20e6, [DATA]: 200e6, 'ort-wasm-simd-threaded.asyncify.wasm': 23e6 };

test('no download, or only files of the person: nothing to say', async () => {
  expect(await oldDownload(disk({}, '-'), DIR)).toBeNull();
  expect(await oldDownload(disk({ 'my thesis.md': 4, 'onnx/other.onnx': 5, 'backup/tokenizer.json': 5 }, '-'), DIR)).toBeNull();
});

test('its own files are counted and named, also one that was half written', async () => {
  expect(await oldDownload(disk(WHOLE, '-'), DIR)).toEqual({ files: ['config.json', 'tokenizer.json', 'ort-wasm-simd-threaded.asyncify.wasm', DATA], bytes: 243e6 + 5, others: [] });
  expect(await oldDownload(disk({ [`${DATA}.download`]: 7 }, '-'), DIR)).toEqual({ files: [`${DATA}.download`], bytes: 7, others: [] });
});

test('what else is in the folder is named, and not counted', async () => {
  const found = await oldDownload(disk({ ...WHOLE, 'my thesis.md': 4, 'backup/b.zip': 9e6, 'onnx/mine.onnx': 5 }, '-'), DIR);
  expect(found).toEqual({ files: expect.any(Array), bytes: 243e6 + 5, others: ['my thesis.md', 'backup', 'onnx/mine.onnx'] });
  const text = oldDownloadText(found ?? { files: [], bytes: 0, others: [] }, DIR);
  expect(text).toContain('my thesis.md, backup, onnx/mine.onnx. Delete only the files of the plugin.');
  expect(text).not.toContain('You can delete that folder');
});

test('a folder that cannot be listed does not hide the other one, and nobody says that it can go', async () => {
  const found = await oldDownload(disk(WHOLE), DIR);
  expect(found).toEqual({ files: [DATA], bytes: 200e6, others: null });
  expect(oldDownloadText(found ?? { files: [], bytes: 0, others: [] }, DIR)).toContain('Delete only these files.');
});

test('with nothing else in it, the folder can go, but look first', () => {
  const text = oldDownloadText({ files: [DATA], bytes: 200e6, others: [] }, DIR);
  expect(text).toContain(`One file of it is still in ${DIR} (200 MB): ${DATA}. You can delete that folder`);
  expect(text).toContain('Look before you delete');
});
