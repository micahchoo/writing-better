// Plugin settings and the settings tab, declared rather than drawn: keep-
// writing's pattern (see .claude/rules/keep-writing-community-review.md). The
// base class renders `getSettingDefinitions()`, and the same array is what
// Obsidian's settings search indexes.
//
// Two rows are `render`, each because no declarative control can do the job:
// the API key (no control masks its input) and the embedding model (a button
// and a live status).

import { Notice, PluginSettingTab } from 'obsidian';
import type { App, Plugin, Setting, SettingDefinitionItem } from 'obsidian';
import { TOTAL_BYTES } from './model-files';

export interface WritingBetterSettings {
  /** OpenAI-compatible endpoint base URL. */
  baseUrl: string;
  model: string;
  /** Kept in Obsidian's secret storage, never in plugin data. */
  apiKey: string;
}

export const DEFAULT_SETTINGS: WritingBetterSettings = {
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'gemma3:4b',
  apiKey: '',
};

export interface SettingsHost extends Plugin {
  settings: WritingBetterSettings;
  saveSettings(): Promise<void>;
  modelStatus(): Promise<string>;
  downloadModel(): Promise<void>;
}

type ControlKey = 'baseUrl' | 'model' | 'apiKey';

export class WritingBetterSettingTab extends PluginSettingTab {
  constructor(app: App, private host: SettingsHost) {
    super(app, host);
  }

  override getSettingDefinitions(): SettingDefinitionItem<ControlKey>[] {
    const mb = Math.round(TOTAL_BYTES / 1e6);
    return [
      {
        type: 'group',
        heading: 'Language model',
        items: [
          {
            name: 'Server address',
            desc: 'A server with an OpenAI-compatible API, such as Ollama or llama.cpp. The paragraph you ask about is sent to this server.',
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
        heading: 'Card search',
        items: [
          {
            name: 'Embedding model',
            desc: `Finds the craft cards that fit what the reader noticed. Runs on this device. A one-time download of about ${mb} MB from Hugging Face and jsDelivr (EmbeddingGemma, under the Gemma terms of use); no writing is sent.`,
            aliases: ['download', 'embeddings', 'embeddinggemma'],
            render: (setting: Setting) => {
              const status = setting.descEl.createDiv({ cls: 'wb-status' });
              const refresh = () => void this.host.modelStatus().then((s) => status.setText(s));
              refresh();
              setting.addButton((b) => b.setButtonText('Download').onClick(async () => {
                b.setDisabled(true);
                try {
                  await this.host.downloadModel();
                } catch (e) {
                  new Notice(e instanceof Error ? e.message : String(e));
                } finally {
                  b.setDisabled(false);
                  refresh();
                }
              }));
            },
          },
        ],
      },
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

/** Pure: something the endpoint call can actually be made against. */
export function isEndpoint(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
