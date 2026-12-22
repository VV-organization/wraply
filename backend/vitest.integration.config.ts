import { defineConfig } from "vitest/config";

// Live inventory acceptance is read-only and has no reason to reset a database.
const live = process.env.WRAPLY_LIVE_CATALOG_ACCEPTANCE === "explicit";
const browser = process.env.WRAPLY_BROWSER_ACCEPTANCE === "1";
const liveTest = "src/modules/providers/sih/sih.sandbox.integration.spec.ts";
const browserTest = "src/smoke/browser.integration.spec.ts";

export default defineConfig({
  test: {
    environment: "node",
    include: live ? [liveTest] : browser ? [browserTest] : ["src/**/*.integration.spec.ts"],
    ...(!live && !browser ? {exclude: [liveTest, browserTest]} : {}),
    globals: false,
    restoreMocks: true,
    fileParallelism: false,
    setupFiles: [live ? "src/test-support/isolated-environment.ts" : "src/integration-test-setup.ts"],
    testTimeout: live ? 150000 : 30000,
    hookTimeout: 30000,
  },
});
