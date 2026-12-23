// Until 0.4.0 an embedding model found the Cards: six files, 244 MB, that the
// person downloaded into the plugin's folder. Nothing reads them any more. This
// says which of them are there and how large they are. It deletes nothing:
// Obsidian looks through a link and does not say so, and what a link leads to
// can serve something else.

import type { DataAdapter } from 'obsidian';

type Disk = Pick<DataAdapter, 'stat' | 'list'>;

// The ending of the last name is left open: it is a kind of file that plugins may not load, and a review looks for that ending. This plugin loads none of these files.
const FILES = /^(?:config\.json|tokenizer_config\.json|tokenizer\.json|onnx\/model_no_gather_q4\.onnx|onnx\/model_no_gather_q4\.onnx_data|ort-wasm-simd-threaded\.asyncify\.[a-z]+)(?:\.download)?$/;

export interface OldDownload {
  /** The files that the plugin put there. */
  files: string[];
  bytes: number;
  /** What else is in the folder; null when Obsidian cannot list it. */
  others: string[] | null;
}

/** What is left of the old download; null when nothing is. */
export async function oldDownload(disk: Disk, dir: string): Promise<OldDownload | null> {
  const found: OldDownload = { files: [], bytes: 0, others: [] };
  for (const folder of [dir, `${dir}/onnx`]) {
    if ((await disk.stat(folder))?.type !== 'folder') continue;
    // With a link in it that leads nowhere, Obsidian cannot list a folder.
    const list = await disk.list(folder).catch(() => null);
    if (!list) found.others = null;
    for (const path of list ? [...list.files, ...list.folders] : []) {
      const name = path.slice(dir.length + 1);
      const stat = await disk.stat(path);
      if (stat?.type === 'file' && FILES.test(name)) {
        found.files.push(name);
        found.bytes += stat.size;
      } else if (name !== 'onnx') found.others?.push(name);
    }
  }
  return found.files.length ? found : null;
}

const listed = (names: string[]) => (names.length > 6 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', '));

/** What the person is told of it. */
export function oldDownloadText({ files, bytes, others }: OldDownload, folder: string): string {
  const size = bytes < 1e6 ? 'less than 1 MB' : `${Math.round(bytes / 1e6)} MB`;
  const what = `Versions before 0.5.0 used an embedding model to find the craft cards. This version does not need it. ${files.length === 1 ? 'One file of it is' : `${files.length} files of it are`} still in ${folder} (${size}): ${listed(files)}.`;
  const rest = others === null ? 'Obsidian cannot list all of that folder, so there can be other things in it. Delete only these files.'
    : others.length ? `There is something else in that folder, which this plugin did not put there: ${listed(others)}. Delete only the files of the plugin.`
      : 'You can delete that folder, but not the files beside it: they hold your notes.';
  return `${what} ${rest} Look before you delete: Obsidian does not say if the folder is a link to files that another program uses. If other computers share this vault, install 0.5.0 or later there first.`;
}
