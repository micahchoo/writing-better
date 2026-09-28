import esbuild from 'esbuild';
import process from 'node:process';

const production = process.argv[2] === 'production';

const banner = `/*
writing-better: built from src/ by esbuild. Do not edit main.js; edit src/ and run npm run build.
Bundles @huggingface/transformers (Apache-2.0) and onnxruntime-web (MIT).
*/`;

// The embedding worker is its own bundle, carried into main.js as a string:
// an Obsidian release installs main.js, manifest.json and styles.css and
// nothing else.
const worker = await esbuild.build({
  entryPoints: ['src/embed-worker.ts'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  minify: production,
  logLevel: 'info',
});

const context = await esbuild.context({
  banner: { js: banner },
  entryPoints: ['src/main.ts'],
  bundle: true,
  external: ['obsidian', 'electron', '@codemirror/state', '@codemirror/view', '@codemirror/language'],
  format: 'cjs',
  target: 'es2022',
  logLevel: 'info',
  sourcemap: production ? false : 'inline',
  treeShaking: true,
  outfile: 'main.js',
  define: { EMBED_WORKER_SOURCE: JSON.stringify(worker.outputFiles[0].text) },
  minify: false,
});

if (production) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
