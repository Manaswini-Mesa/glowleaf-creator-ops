import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, '../src'), 'server-only': path.resolve(import.meta.dirname, '../tests/server-only-stub.ts') } },
  test: { include: [process.env.QA_FILE ?? 'qa/**/*.live.mts'], environment: 'node', testTimeout: 1_500_000, root: path.resolve(import.meta.dirname, '..') },
});
