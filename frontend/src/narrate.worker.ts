// The engine can see only the in-memory files below. No network speech API,
// system files, environment variables or user-supplied command arguments.
import {
  File,
  OpenFile,
  PreopenDirectory,
  WASI,
} from "@bjorn3/browser_wasi_shim";

type Request = {
  engine: WebAssembly.Module;
  voice: "slt" | "rms" | "awb";
  text: string;
};

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const text = data.text
      .slice(0, 540)
      .replace(/[’‘]/g, "'")
      .replace(/[–—]/g, " to ")
      .replace(/≤|<=/g, " at most ")
      .replace(/≥|>=/g, " at least ")
      .replace(/</g, " less than ")
      .replace(/>/g, " greater than ")
      .replace(/°C/g, " degrees Celsius")
      .replace(/\bmm\b/g, "millimeters")
      .replace(/\bNm\b/g, "newton meters")
      .replace(/(^|\s)[−-](?=\d)/g, "$1minus ")
      .replace(
        /([A-Z]{2,6})(\d+)\b/g,
        (_, id: string, n: string) => id.split("").join(" ") + " " + n,
      )
      .replace(/(\d)%/g, "$1 percent")
      .replace(/\bpp\b/g, "percentage points")
      .replace(/[^\x20-\x7e]/g, " ");
    const wav = new File([]);
    const files = new PreopenDirectory(
      ".",
      new Map([
        ["input.txt", new File(new TextEncoder().encode(text))],
        ["voice.wav", wav],
      ]),
    );
    const wasi = new WASI(
      ["flite", "-voice", data.voice, "-f", "input.txt", "-o", "voice.wav"],
      [],
      [
        new OpenFile(new File([])),
        new OpenFile(new File([])),
        new OpenFile(new File([])),
        files,
      ],
      { debug: false },
    );
    const instance = await WebAssembly.instantiate(data.engine, {
      wasi_snapshot_preview1: wasi.wasiImport,
    });
    if (
      wasi.start(instance as Parameters<typeof wasi.start>[0]) !== 0 ||
      wav.data.length <= 44
    )
      throw Error("No speech");
    self.postMessage(wav.data.slice().buffer);
  } catch {
    self.postMessage(null);
  }
};
