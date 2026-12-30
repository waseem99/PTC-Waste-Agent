import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testMatch: "intake.spec.ts",
  outputDir: "test-results/standalone-intake",
  use: { ...base.use, trace: "off" },
});
