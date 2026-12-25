import path from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "tests/nothing.ts") } },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 60000, hookTimeout: 60000 },
});
