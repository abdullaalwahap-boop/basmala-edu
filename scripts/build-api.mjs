// Bundles the Express app into api/index.js for Vercel (run by "npm run build:vercel").
import { build } from 'esbuild';
await build({
  entryPoints: ['api/entry.ts'],
  outfile: 'api/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['libsql', 'vite', 'node:sqlite', 'fsevents', 'lightningcss', 'esbuild'],
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
