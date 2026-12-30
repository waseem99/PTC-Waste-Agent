import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testMatch: "reference.spec.ts",
  outputDir: "test-results/standalone-reference",
  use: { ...base.use, trace: "off" },
});
