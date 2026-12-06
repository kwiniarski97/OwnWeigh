import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['src/**/*.test.ts', 'test/**/*.test.ts'], root: import.meta.dirname },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
