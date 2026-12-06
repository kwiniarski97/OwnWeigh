import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // material-color-utilities ships ESM with extension-less imports, which Node can't load; let Vite resolve them.
    server: { deps: { inline: [/@material\/material-color-utilities/] } },
  },
});
