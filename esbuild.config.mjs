import esbuild from 'esbuild';
import process from 'node:process';

const production = process.argv[2] === 'production';

const banner = `/*
writing-better: built from src/ by esbuild. Do not edit main.js; edit src/ and run npm run build.
*/`;

const context = await esbuild.context({
  banner: { js: banner },
  entryPoints: ['src/main.ts'],
  bundle: true,
  external: ['obsidian', 'electron', 'node:fs/promises', '@codemirror/state', '@codemirror/view', '@codemirror/language'],
  format: 'cjs',
  target: 'es2022',
  logLevel: 'info',
  sourcemap: production ? false : 'inline',
  treeShaking: true,
  outfile: 'main.js',
  minify: false,
});

if (production) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
