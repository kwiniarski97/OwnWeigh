import { defineConfig } from 'vitest/config';

process.env.TZ = 'Europe/Warsaw';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
  },
});
