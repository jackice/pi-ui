import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["compatibility/**/*.test.ts"],
    environment: "node",
  },
});
