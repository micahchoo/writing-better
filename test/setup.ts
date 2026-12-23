// The `obsidian` package ships types only; give bun a runtime shape for the
// few values modules import at runtime. Pure functions under test never touch it.
import { mock } from 'bun:test';

// `window.setTimeout` is what the plugin calls; Bun supplies the same timer API.
Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });

mock.module('obsidian', () => ({
  Notice: class {
    constructor(public message: string) {}
  },
  Plugin: class {},
  PluginSettingTab: class {},
  ItemView: class {},
  MarkdownView: class {},
  TFile: class {},
  FileSystemAdapter: class {},
  setIcon: () => {},
  requestUrl: async () => ({ status: 0, text: '' }),
}));
