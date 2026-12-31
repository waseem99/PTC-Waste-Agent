// Explicitly invoked only by the native browser fixture. The normal Vite
// configuration has no alias or test identity provider.
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({resolve:{alias:{
  "@azure/msal-browser":fileURLToPath(new URL("./e2e/native-msal.ts",import.meta.url))
}}});
