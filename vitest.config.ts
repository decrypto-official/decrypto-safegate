import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

// The web tests import the dashboard's own files, which resolve the engine and
// each other through these aliases. They need `npm ci` in apps/web first.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@safegate\/(.*)\.js$/, replacement: path('./src/') + '$1.ts' },
      { find: /^@\//, replacement: path('./apps/web/') },
      { find: /^react(\/.*)?$/, replacement: path('./apps/web/node_modules/react') + '$1' },
    ],
  },
  oxc: { jsx: { runtime: 'automatic' } },
  test: { include: ['test/**/*.test.ts', 'test/**/*.test.tsx'] },
});
