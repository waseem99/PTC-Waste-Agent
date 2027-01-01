import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

export default defineConfig({
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
  plugins: [
    {
      name: "offline-voice-notices",
      generateBundle() {
        const source = [
          "@echogarden/flite-wasi/COPYING",
          "@bjorn3/browser_wasi_shim/LICENSE-MIT",
        ]
          .map(
            (path) =>
              path + "\n\n" + readFileSync("node_modules/" + path, "utf8"),
          )
          .join("\n\n");
        this.emitFile({
          type: "asset",
          fileName: "offline-voice-notices.txt",
          source,
        });
      },
    },
  ],
});
