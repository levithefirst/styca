import { defineConfig } from "vitest/config";

// Runs against two real local fnn testnet nodes (npm run fiber:start first).
export default defineConfig({
  test: { include: ["tests/fiber/**/*.test.ts"], testTimeout: 180_000, hookTimeout: 60_000, fileParallelism: false },
});
