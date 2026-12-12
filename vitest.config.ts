import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/*/test/**/*.test.ts",
      "contract/test/**/*.test.ts",
      "apps/*/test/**/*.test.ts",
    ],
    // The oracle tests run hundreds of thousands of requests per seed; a slower CI runner needs room.
    testTimeout: 60_000,
  },
});
