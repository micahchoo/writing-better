// The `obsidian` package ships types only; give bun a runtime shape for the
// few values modules import at runtime. Pure functions under test never touch it.
// It has every name that src/ imports: test files load in another order on
// another computer, and a module keeps the classes of the file that loaded it first.
import { mock } from 'bun:test';

// `window.setTimeout` is what the plugin calls; Bun supplies the same timer API.
Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });

mock.module('obsidian', () => ({
  Notice: class {
    constructor(public message: string) {}
    hide() {}
  },
  Plugin: class {},
  PluginSettingTab: class { update() {} },
  ItemView: class {},
  MarkdownView: class {},
  TFile: class {},
  TFolder: class {},
  FileSystemAdapter: class {},
  Modal: class {},
  Menu: class {},
  Scope: class { register() {} },
  Keymap: { isModEvent: () => false },
  editorInfoField: {},
  setIcon: () => {},
  requestUrl: async () => ({ status: 0, text: '' }),
}));
