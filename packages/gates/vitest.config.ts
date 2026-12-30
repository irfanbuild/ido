import { defineConfig } from "vitest/config";
// cli.test.ts spawns the real CLI several times per test; 5 s is too tight when packages test in parallel.
export default defineConfig({ test: { include: ["test/**/*.test.ts"], environment: "node", testTimeout: 30000 } });
