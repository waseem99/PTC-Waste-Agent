import { useEffect, useRef, useState } from "react";
import { Mic, Volume2, VolumeX, Send } from "lucide-react";
import { playOffline } from "./offlineVoice";
type Listener = {
  processLocally: boolean;
  lang: string;
  start: () => void;
  abort: () => void;
  onresult: (e: { results: { transcript: string }[][] }) => void;
  onerror: (event?: { error?: string }) => void;
  onend: () => void;
};
type Support = { SpeechRecognition?: new () => Listener; webkitSpeechRecognition?: new () => Listener };
// Keep words still as an utterance plays. Native events supply a character
// offset and local audio supplies elapsed progress, both use the same pages.
export function captionAt(text: string, position: number) {
  let start = 0;
  while (start + 62 < text.length) {
    const space = text.lastIndexOf(" ", start + 62);
    const cut = space > start ? space + 1 : start + 62;
    if (position < cut) return text.slice(start, cut).trim();
    start = cut;
  }
  return text.slice(start).trim();
}
export function useVoice() {
  const [language, selectLanguage] = useState("en-US");
  const [caption, subtitle] = useState("");
  const [notice, warn] = useState(""),
    [listening, listen] = useState(false),
    [playing, play] = useState(false),
    [started, markStarted] = useState(false);
  const ref = useRef<Listener | null>(null),
    speaking = useRef<SpeechSynthesisUtterance | null>(null);
  const fallback = useRef<(() => void) | undefined>(undefined);
  const generation = useRef(0);
  const preferBuiltIn = useRef(false);
  const waiting = useRef<number | undefined>(undefined);
  function clearTimer() {
    window.clearTimeout(waiting.current);
    waiting.current = undefined;
  }
  function stop() {
    generation.current++;
    clearTimer();
    fallback.current?.();
    fallback.current = undefined;
    play(false);
    markStarted(false);
    const old = ref.current;
    ref.current = null;
    old?.abort();
    listen(false);
    if (speaking.current) {
      speaking.current = null;
      window.speechSynthesis?.cancel();
    }
  }
  useEffect(() => {
    // Chromium populates its local voice list asynchronously on the first read.
    try { window.speechSynthesis?.getVoices?.(); } catch { /* Retry on demand. */ }
    return stop;
  }, []);
  function speak(text: string, technical: boolean, next?: () => void, quality = false) {
    stop();
    warn("");
    const excerpt = text.slice(0, 540);
    subtitle(captionAt(excerpt, 0));
    const synth = window.speechSynthesis;
    const english = !/[\u0600-\u06ff]/.test(text);
    function unavailable() {
      stop();
      if (english && navigator.userActivation?.hasBeenActive !== false) preferBuiltIn.current = true;
      warn("Local playback unavailable. Try Read answer or continue with text.");
    }
    function builtIn() {
      if (!english || !window.AudioContext || document.hidden || navigator.userActivation?.hasBeenActive === false)
        return unavailable();
      stop();
      const token = generation.current;
      preferBuiltIn.current = true;
      play(true);
      let previous = -1;
      try {
        fallback.current = playOffline({
          voice: technical ? "rms" : quality ? "slt" : "awb",
          text: excerpt,
          progress: (fraction) => {
            if (token !== generation.current || document.hidden) return;
            if (previous < 0) {
              markStarted(true);
              warn("");
            }
            const position = Math.floor(excerpt.length * fraction);
            if (position === previous) return;
            previous = position;
            subtitle(captionAt(excerpt, position));
          },
          complete: (finished) => {
            if (token !== generation.current) return;
            fallback.current = undefined;
            if (document.hidden) return stop();
            if (!finished) return unavailable();
            play(false);
            markStarted(false);
            next?.();
          },
        });
      } catch { unavailable(); }
    }
    if (!synth?.getVoices || !window.SpeechSynthesisUtterance || (english && preferBuiltIn.current))
      return builtIn();
    const language = english ? /^en/i : /^ur/i;
    play(true);
    function load(attempt: number) {
      waiting.current = undefined;
      let voices: SpeechSynthesisVoice[];
      try {
        voices = synth.getVoices().filter((v) => v.localService && language.test(v.lang));
      } catch { return builtIn(); }
      if (!voices.length) {
        if (attempt >= 24) return builtIn();
        waiting.current = window.setTimeout(() => load(attempt + 1), 125);
        return;
      }
      if (technical && voices.length > 1) [voices[0], voices[1]] = [voices[1], voices[0]];
      function speakWith(index: number) {
        if (index >= Math.min(voices.length, 3)) return builtIn();
        let speech: SpeechSynthesisUtterance;
        try { speech = new SpeechSynthesisUtterance(excerpt); } catch { return builtIn(); }
        speech.voice = voices[index];
        speech.lang = speech.voice.lang;
        speech.pitch = technical ? 0.86 : quality ? 1.13 : 1.04;
        // Some engines queue a request without speaking. Wait for a native
        // start or word boundary before showing Speaking or allowing a handoff.
        let audible = false;
        function mark() {
          if (speaking.current !== speech || audible) return;
          audible = true;
          markStarted(true);
          clearTimer();
          waiting.current = window.setTimeout(() => {
            if (speaking.current === speech) unavailable();
          }, Math.max(30000, excerpt.length * 200));
        }
        speech.onstart = mark;
        speech.onboundary = (e) => {
          if (speaking.current !== speech || e.charIndex == null) return;
          mark();
          subtitle(captionAt(excerpt, e.charIndex));
        };
        speech.rate = technical ? 0.93 : 1;
        speech.onend = () => {
          if (speaking.current !== speech) return;
          clearTimer();
          speaking.current = null;
          if (document.hidden) return stop();
          if (!audible) return unavailable();
          play(false);
          markStarted(false);
          next?.();
        };
        speech.onerror = (event) => {
          if (speaking.current !== speech) return;
          clearTimer();
          speaking.current = null;
          if (audible || ["interrupted", "canceled", "not-allowed"].includes(event.error)) return unavailable();
          speakWith(index + 1);
        };
        speaking.current = speech;
        waiting.current = window.setTimeout(() => {
          if (speaking.current === speech) builtIn();
        }, 4500);
        try {
          synth.speak(speech);
        } catch {
          if (speaking.current !== speech) return;
          clearTimer();
          speaking.current = null;
          speakWith(index + 1);
        }
      }
      speakWith(0);
    }
    load(0);
  }
  function dictate(set: (v: string) => void) {
    stop();
    warn("");
    const win = window as Support,
      C = win.SpeechRecognition || win.webkitSpeechRecognition;
    try {
      if (!C) throw Error();
      const mic = new C();
      if (!("processLocally" in mic)) throw Error();
      mic.processLocally = true;
      mic.lang = language;
      if (!mic.processLocally) throw Error();
      ref.current = mic;
      mic.onresult = (e) => {
        if (ref.current === mic) {
          set(e.results[0][0].transcript);
          warn("Review the transcript, then press Send.");
        }
      };
      mic.onerror = (event) => {
        if (ref.current !== mic) return;
        ref.current = null;
        listen(false);
        warn(
          event?.error === "language-not-supported"
            ? "Install the selected on-device speech language in your browser or type instead."
            : "Could not hear local speech. Check permission or type instead.",
        );
      };
      mic.onend = () => {
        if (ref.current === mic) {
          ref.current = null;
          listen(false);
        }
      };
      listen(true);
      mic.start();
    } catch {
      ref.current = null;
      listen(false);
      warn("On-device recognition unavailable. Type your question instead.");
    }
  }
  return { caption, started, language, selectLanguage, speak, stop, dictate, notice, listening, playing };
}
export function Voice({
  voice,
  ask,
  busy,
  text,
  technical,
  assisted,
  turn,
  line,
}: {
  assisted?: boolean;
  turn: number;
  line: string;
  voice: ReturnType<typeof useVoice>;
  ask: (s: string) => void;
  busy: boolean;
  text: string;
  technical: boolean;
}) {
  const [value, set] = useState("");
  const [loop, enable] = useState(false);
  const previous = useRef(turn);
  const scope = useRef(line);
  function cancel() {
    enable(false);
    voice.stop();
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) cancel();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    if (scope.current !== line) {
      scope.current = line;
      cancel();
      set("");
      previous.current = turn;
      return;
    }
    if (turn === previous.current) return;
    previous.current = turn;
    if (loop && turn && !document.hidden)
      voice.speak(text, technical, () => {
        if (!document.hidden) voice.dictate(set);
      });
  }, [turn, line]);
  return (
    <>
      <form
        className="st-voice"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && value.trim()) {
            voice.stop();
            ask(value);
            set("");
          }
        }}
      >
        <button
          type="button"
          disabled={busy}
          aria-label={voice.listening ? "Stop listening" : "Dictate locally"}
          onClick={() => (voice.listening ? cancel() : voice.dictate(set))}
        >
          <Mic size={18} />
          {voice.listening ? "Stop" : "Talk"}
        </button>
        <input
          aria-label="Operator question"
          disabled={assisted && busy}
          maxLength={assisted ? 320 : 350}
          value={value}
          onChange={(e) => {
            if (voice.listening || voice.playing) voice.stop();
            set(e.target.value);
          }}
          placeholder={
            assisted ? "Ask about the selected shift…" : "Ask about a line, a loss or an investigation…"
          }
        />
        <button aria-label="Send question" disabled={busy || !value.trim()}>
          <Send size={17} />
        </button>
        <button
          type="button"
          aria-label={voice.playing ? "Stop voice" : "Read briefing aloud"}
          onClick={() => (voice.playing ? cancel() : voice.speak(text, technical))}
        >
          {voice.playing ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
      </form>
      <div className="st-voice-status">
        <label>
          <input
            type="checkbox"
            checked={loop}
            disabled={busy}
            onChange={(e) => {
              if (e.target.checked) {
                enable(true);
                if (!value) voice.dictate(set);
              } else cancel();
            }}
          />{" "}
          Voice follow-ups
        </label>
        <select
          aria-label="Local dictation language"
          value={voice.language}
          onChange={(e) => {
            cancel();
            voice.selectLanguage(e.target.value);
          }}
        >
          <option value="en-US">English</option>
          <option value="ur-PK">اردو</option>
        </select>
        <small role="status">
          {voice.listening
            ? "Listening locally…"
            : voice.notice ||
              (loop
                ? "Local speech after Send. Check each transcript."
                : "Speech is optional and local only. Check the text before sending.")}
        </small>
      </div>
    </>
  );
}
