import {defineConfig} from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",testMatch:"native.spec.ts",workers:1,timeout:60000,
  use:{baseURL:"http://127.0.0.1:8001",browserName:"chromium",
    launchOptions:process.env.NATIVE_CHROMIUM?{executablePath:process.env.NATIVE_CHROMIUM}:undefined},
  reporter:"list",outputDir:"test-results/native"
});
