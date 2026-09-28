// Obsidian starts workers with Node integration: `process` is there and says
// it is Node. transformers.js then takes its Node path, finds an empty
// onnxruntime stub and wants model files on disk. This worker runs only our
// code and needs nothing from Node, so it stops looking like Node before
// transformers.js loads. Imported first by src/embed-worker.ts.
if (!Reflect.deleteProperty(self, 'process')) {
  Object.defineProperty(self, 'process', { value: undefined, configurable: true });
}
