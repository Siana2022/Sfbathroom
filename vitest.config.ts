import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/** Resuelve el alias `@/` igual que Next, para probar los módulos de `lib/`. */
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
