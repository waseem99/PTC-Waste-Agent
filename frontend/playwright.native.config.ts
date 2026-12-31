import {defineConfig} from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",testMatch:process.env.OPERATOR_BROWSER_FIXTURE==="1"?"operator.spec.ts":process.env.PARTIAL_SCOPE_FIXTURE==="1"?"partial-scope.spec.ts":"native.spec.ts",workers:1,timeout:60000,
  use:{baseURL:"http://127.0.0.1:8001",browserName:"chromium",
    launchOptions:process.env.NATIVE_CHROMIUM?{executablePath:process.env.NATIVE_CHROMIUM}:undefined},
  reporter:"list",outputDir:process.env.OPERATOR_BROWSER_FIXTURE==="1"?"test-results/operator":process.env.PARTIAL_SCOPE_FIXTURE==="1"?"test-results/partial-scope":"test-results/native"
});
