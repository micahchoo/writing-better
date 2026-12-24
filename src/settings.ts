// Plugin settings and the settings tab, declared rather than drawn: keep-
// writing's pattern (see .claude/rules/keep-writing-community-review.md). The
// base class renders `getSettingDefinitions()`, and the same array is what
// Obsidian's settings search indexes.
//
// Three rows are `render`, each because no declarative control can do the job:
// the API key (no control masks its input), the old download and the button
// that forgets (buttons).

import { PluginSettingTab } from 'obsidian';
import type { App, Plugin, Setting, SettingDefinitionItem } from 'obsidian';
import { pressOnce } from './held-key';
import { notify } from './notices';
import { oldDownloadText } from './old-download';
import type { OldDownload } from './old-download';

export interface WritingBetterSettings {
  /** OpenAI-compatible endpoint base URL. */
  baseUrl: string;
  model: string;
  /** Kept in Obsidian's secret storage, never in plugin data. */
  apiKey: string;
  /** The note with the writer's own craft cards; empty for none. */
  cardsPath: string;
}

export const DEFAULT_SETTINGS: WritingBetterSettings = {
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'gemma3:4b',
  apiKey: '',
  cardsPath: '',
};

export interface SettingsHost extends Plugin {
  settings: WritingBetterSettings;
  saveSettings(): Promise<void>;
  /** The size of the download that 0.4.0 needed, if it is still here. */
  old: OldDownload | null;
  oldFolder(): string;
  openOld(): void;
  forgetRewritten(): Promise<void>;
  stopCards(): Promise<void>;
}

/** A question cannot be read in less. */
const READ_MS = 1000;

type ControlKey = 'baseUrl' | 'model' | 'apiKey';

export class WritingBetterSettingTab extends PluginSettingTab {
  constructor(app: App, private host: SettingsHost) {
    super(app, host);
  }

  override getSettingDefinitions(): SettingDefinitionItem<ControlKey>[] {
    return [
      {
        type: 'group',
        heading: 'Language model',
        items: [
          {
            name: 'Server address',
            desc: 'A server with an OpenAI-compatible API, such as Ollama or llama.cpp. The paragraph you ask about, the one before it and the title are sent to this server, without comments. If you use craft cards of your own, they go with each paragraph. “Read the whole piece” sends the text of the whole note; the panel shows it to you first.',
            aliases: ['url', 'ollama', 'openai', 'endpoint'],
            control: {
              type: 'text',
              key: 'baseUrl',
              defaultValue: DEFAULT_SETTINGS.baseUrl,
              validate: (v) => (isEndpoint(v) ? undefined : 'Enter a full address starting with http:// or https://, such as http://localhost:11434/v1.'),
            },
          },
          {
            name: 'Model name',
            desc: 'The exact name of a model on your server. A larger model notices more; a small one still writes usable notes.',
            control: { type: 'text', key: 'model', defaultValue: DEFAULT_SETTINGS.model },
          },
          {
            name: 'API key',
            desc: 'Only if your server requires one. Saved in Obsidian’s secret storage on this device.',
            aliases: ['token', 'bearer', 'secret'],
            render: (setting: Setting) => {
              setting.addText((t) => {
                t.inputEl.type = 'password';
                t.setPlaceholder('None').setValue(this.host.settings.apiKey).onChange((v) => void this.setControlValue('apiKey', v));
              });
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'Your craft cards',
        items: [
          {
            name: 'Cards of your own',
            desc: this.host.settings.cardsPath ? `In use: ${this.host.settings.cardsPath}` : `Rules for your own work, such as “No weather that nobody feels”. Write them in a note: a heading for each card, and under it when it applies and what to do. Then open that note and run the command “Use this note for my craft cards”.`,
            aliases: ['rules', 'style', 'checklist', 'custom'],
            render: (setting: Setting) => {
              if (this.host.settings.cardsPath) setting.addButton((b) => {
                pressOnce(b.buttonEl);
                b.setButtonText('Stop using them').onClick(() => void this.host.stopCards());
              });
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'Where you rewrote',
        items: [
          {
            name: 'Forget where you rewrote',
            desc: 'When you clear a note after you rewrote its words, or coach that paragraph again, the plugin keeps the name of the file and codes made from the paragraph, not your words. With them, a later note can lead you back there. It keeps the newest 500, each for one year at most. This removes them all, and the notes that you have now do not count again. If you use a sync tool, what another computer wrote goes when Obsidian there gets the change. You cannot undo it.',
            aliases: ['history', 'clear', 'privacy', 'delete'],
            render: (setting: Setting) => {
              setting.addButton((b) => {
                let isSure = false;
                let askedAt = 0;
                const ask = (next: boolean) => {
                  isSure = next;
                  askedAt = Date.now();
                  b.setButtonText(next ? 'Forget all. No undo' : 'Forget all');
                };
                ask(false);
                pressOnce(b.buttonEl);
                b.buttonEl.addEventListener('blur', () => ask(false));
                b.onClick(async () => {
                  if (!isSure) return ask(true);
                  // The second half of a double click is no answer.
                  if (Date.now() - askedAt < READ_MS) return;
                  ask(false);
                  await this.host.forgetRewritten();
                  notify('Forgotten. Only notes made from now on count again.');
                });
              });
            },
          },
        ],
      },
      ...(this.host.old ? [{
        type: 'group' as const,
        heading: 'Old download',
        items: [
          {
            name: 'Embedding model',
            desc: oldDownloadText(this.host.old, this.host.oldFolder()),
            aliases: ['download', 'embeddings', 'embeddinggemma', 'space'],
            render: (setting: Setting) => {
              setting.addButton((b) => {
                pressOnce(b.buttonEl);
                b.setButtonText('Open folder').onClick(() => this.host.openOld());
              });
            },
          },
        ],
      }] : []),
    ];
  }

  override getControlValue(key: string): unknown {
    const s = this.host.settings;
    switch (key as ControlKey) {
      case 'baseUrl':
        return s.baseUrl;
      case 'model':
        return s.model;
      case 'apiKey':
        return s.apiKey;
    }
  }

  override setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.host.settings;
    const text = typeof value === 'string' ? value.trim() : '';
    switch (key as ControlKey) {
      case 'baseUrl':
        s.baseUrl = text || DEFAULT_SETTINGS.baseUrl;
        break;
      case 'model':
        s.model = text || DEFAULT_SETTINGS.model;
        break;
      case 'apiKey':
        s.apiKey = text;
        break;
    }
    return this.host.saveSettings();
  }
}

/** A size as people read it. */
/** The plugin deletes none of it, so this says what the person can delete. */
/** Pure: something the endpoint call can actually be made against. */
export function isEndpoint(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
