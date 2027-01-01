import engineUrl from "@echogarden/flite-wasi/flite.wasm?url";

// Share only the read-only voice engine. No phrase or audio survives a turn.
let cached: Promise<WebAssembly.Module> | undefined;
function engine() {
  return (cached ??= fetch(engineUrl, {
    mode: "same-origin",
    redirect: "error",
  })
    .then(async (response) => {
      if (!response.ok) throw Error("Offline voice unavailable");
      return WebAssembly.compile(await response.arrayBuffer());
    })
    .catch((error) => {
      cached = undefined;
      throw error;
    }));
}

type Playback = {
  voice: "slt" | "rms" | "awb";
  text: string;
  progress: (fraction: number) => void;
  complete: (finished: boolean) => void;
};

// Prepare off the UI thread. Only a non-silent buffer and advancing audio
// clock count as speech. A stopped source can also emit ended, so detach it.
export function playOffline({ voice, text, progress, complete }: Playback) {
  let worker: Worker | undefined;
  let source: AudioBufferSourceNode | undefined;
  let timer: number | undefined;
  let active = true;
  let started = false;
  const ctx = new AudioContext();
  function stop() {
    active = false;
    window.clearTimeout(deadline);
    window.clearInterval(timer);
    worker?.terminate();
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        /* The device rejected start. */
      }
      source.disconnect();
    }
    void ctx.close().catch(() => {});
  }
  function finish(ok: boolean) {
    if (!active) return;
    stop();
    complete(ok);
  }
  let deadline = window.setTimeout(() => finish(false), 45000);
  async function render() {
    if (ctx.state === "suspended") {
      const unblock = window.setTimeout(() => finish(false), 2400);
      try {
        await ctx.resume();
      } finally {
        window.clearTimeout(unblock);
      }
    }
    if (!active || ctx.state !== "running") return finish(false);
    const wasm = await engine();
    if (!active) return;
    worker = new Worker(new URL("./narrate.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onerror = worker.onmessageerror = () => finish(false);
    worker.onmessage = async ({ data }) => {
      worker?.terminate();
      if (!active || !(data instanceof ArrayBuffer)) return finish(false);
      try {
        const buffer = await ctx.decodeAudioData(data);
        if (
          !active ||
          ctx.state !== "running" ||
          document.hidden ||
          !buffer.getChannelData(0).some((v) => Math.abs(v) > 0.01)
        )
          return finish(false);
        source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        const start = ctx.currentTime;
        source.onended = () =>
          finish(
            started &&
              ctx.state === "running" &&
              ctx.currentTime - start >= buffer.duration - 0.04,
          );
        source.start();
        window.clearTimeout(deadline);
        deadline = window.setTimeout(
          () => finish(false),
          buffer.duration * 1000 + 5000,
        );
        timer = window.setInterval(() => {
          if (document.hidden || ctx.state !== "running") return finish(false);
          const elapsed = ctx.currentTime - start;
          if (elapsed > 0) {
            started = true;
            progress(elapsed / buffer.duration);
          }
        }, 120);
      } catch {
        finish(false);
      }
    };
    worker.postMessage({ engine: wasm, voice, text });
  }
  void render().catch(() => finish(false));
  return stop;
}
