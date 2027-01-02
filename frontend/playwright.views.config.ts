import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testMatch: [
    "equipmentViews.spec.ts",
    "componentMap.spec.ts",
    "guided.spec.ts",
    "command.spec.ts",
    "startup.spec.ts",
    "monitor.spec.ts",
    "journey.spec.ts",
  ],
  outputDir: "test-results/standalone-views",
  use: { ...base.use, trace: "off" },
});
