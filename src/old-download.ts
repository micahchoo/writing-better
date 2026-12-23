// Until 0.4.0 an embedding model found the Cards: six files, 244 MB, that the
// person downloaded into the plugin's folder. Nothing reads them any more.
// They are the person's: this says how large they are, and removes them only
// when asked. A file that the plugin did not put there stays.

import type { DataAdapter } from 'obsidian';

const FILES = [
  'config.json',
  'tokenizer_config.json',
  'tokenizer.json',
  'onnx/model_no_gather_q4.onnx',
  'onnx/model_no_gather_q4.onnx_data',
  'ort-wasm-simd-threaded.asyncify.wasm',
  // While a file was written it had this ending, and a full disk left it so.
].flatMap((f) => [f, `${f}.download`]);

export class OldDownload {
  private removing: Promise<'gone' | 'linked'> | null = null;

  constructor(
    private readonly disk: Pick<DataAdapter, 'stat' | 'remove' | 'list' | 'rmdir'>,
    private readonly dir: string,
    /** Obsidian looks through a link and does not say so. */
    private readonly isLink: (path: string) => Promise<boolean>,
  ) {}

  private async present(): Promise<{ path: string; size: number }[]> {
    const all = await Promise.all(FILES.map(async (f) => ({ path: `${this.dir}/${f}`, stat: await this.disk.stat(`${this.dir}/${f}`) })));
    return all.flatMap(({ path, stat }) => (stat?.type === 'file' ? [{ path, size: stat.size }] : []));
  }

  /** How much of the disk it takes; 0 when there is none. */
  async bytes(): Promise<number> {
    return (await this.present()).reduce((n, f) => n + f.size, 0);
  }

  /**
   * Removes what can be removed, then says what could not. What a link leads
   * to can serve something else, so it stays: `linked`. Two calls at once are one.
   */
  remove(): Promise<'gone' | 'linked'> {
    this.removing ??= this.removeAll().finally(() => { this.removing = null; });
    return this.removing;
  }

  private async removeAll(): Promise<'gone' | 'linked'> {
    let failed: unknown = null;
    let result: 'gone' | 'linked' = 'gone';
    const onnx = `${this.dir}/onnx`;
    const links = new Set<string>();
    for (const folder of [this.dir, onnx]) if (await this.isLink(folder)) links.add(`${folder}/`);
    for (const { path } of await this.present()) {
      if ([...links].some((l) => path.startsWith(l)) || await this.isLink(path)) result = 'linked';
      else await this.disk.remove(path).catch((e: unknown) => { failed ??= e; });
    }
    for (const folder of [onnx, this.dir]) {
      if (links.has(`${this.dir}/`) || links.has(`${folder}/`)) continue;
      if ((await this.disk.stat(folder))?.type !== 'folder') continue;
      // With a link in it that leads nowhere, Obsidian cannot list a folder. Then it is not empty.
      const left = await this.disk.list(folder).catch(() => null);
      // Obsidian cannot remove a folder without `true`, not even an empty one.
      if (left && !left.files.length && !left.folders.length) await this.disk.rmdir(folder, true).catch(() => {});
    }
    if (failed) throw failed instanceof Error ? failed : new Error('A file could not be deleted.');
    return result;
  }
}
