// Debug overlay: live frame timing and lyrics state in a corner of the window.
// Turned on from Settings → Advanced, or with Ctrl+Alt+D. While it's off nothing
// here runs: the frame sampler and the text refresh only subscribe while it shows.
import { onAnimationFrame } from "./AnimationFrameLoop.ts";
import {
  $animationFpsCap,
  $animationFpsCapEnabled,
  $currentLyricsType,
  $debugOverlay,
  $rendererVisualStyle,
  $spicyLyricsVersion,
} from "./stores.ts";
import { LyricsObject } from "./Lyrics/lyrics.ts";
import { DescribeView } from "./BugReport.ts";
import { PageContainer } from "../components/Pages/PageView.ts";
import { SpotifyPlayer } from "../components/Global/SpotifyPlayer.ts";

// Frame gaps over this long are the window being hidden or idle, not a slow frame.
const IDLE_GAP_MS = 1000;
const FRAME_WINDOW_MS = 2000;
const LONG_FRAME_WINDOW_MS = 10000;
const JANK_MS = 50;

let root: HTMLElement | null = null;
let stopFrames: (() => void) | null = null;
let refreshTimer: number | null = null;
let longFrameObserver: PerformanceObserver | null = null;

// Frame timestamps and gaps from the last FRAME_WINDOW_MS, oldest first.
const frameTimes: number[] = [];
const frameGaps: number[] = [];
let lastFrame = 0;
// Long frames as [time, blocking ms], from the last LONG_FRAME_WINDOW_MS.
const longFrames: [number, number][] = [];
const jankFrames: number[] = [];

function onFrame(timestamp: number): void {
  const gap = lastFrame ? timestamp - lastFrame : 0;
  lastFrame = timestamp;
  if (gap <= 0 || gap > IDLE_GAP_MS) return;
  frameTimes.push(timestamp);
  frameGaps.push(gap);
  if (gap > JANK_MS) jankFrames.push(timestamp);
  while (frameTimes.length && timestamp - frameTimes[0] > FRAME_WINDOW_MS) {
    frameTimes.shift();
    frameGaps.shift();
  }
}

function trimOld(now: number): void {
  while (longFrames.length && now - longFrames[0][0] > LONG_FRAME_WINDOW_MS) longFrames.shift();
  while (jankFrames.length && now - jankFrames[0] > LONG_FRAME_WINDOW_MS) jankFrames.shift();
}

function observeLongFrames(): void {
  const supported = PerformanceObserver.supportedEntryTypes ?? [];
  // Long animation frames say how long a frame blocked input; long tasks are the fallback.
  const type = supported.includes("long-animation-frame") ? "long-animation-frame" : supported.includes("longtask") ? "longtask" : null;
  if (!type) return;
  longFrameObserver = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const blocking = (entry as PerformanceEntry & { blockingDuration?: number }).blockingDuration ?? entry.duration;
      longFrames.push([entry.startTime, blocking]);
    }
  });
  longFrameObserver.observe({ type, buffered: false });
}

const fmt = (n: number, digits = 1) => (Number.isFinite(n) ? n.toFixed(digits) : "–");

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function frameRows(now: number): [string, string][] {
  trimOld(now);
  const recent = frameTimes.filter((t) => now - t <= 1000).length;
  const sorted = [...frameGaps].sort((a, b) => a - b);
  const avg = frameGaps.reduce((s, g) => s + g, 0) / (frameGaps.length || 1);
  const worstLong = longFrames.reduce((m, [, ms]) => Math.max(m, ms), 0);
  const cap = $animationFpsCapEnabled.get() ? `${$animationFpsCap.get()} fps cap` : "no cap";
  return [
    ["FPS", `${recent} (${cap})`],
    ["Frame ms", `avg ${fmt(avg)} · p95 ${fmt(percentile(sorted, 0.95))} · max ${fmt(sorted[sorted.length - 1] ?? NaN)}`],
    ["Janky 10s", `${jankFrames.length} over ${JANK_MS}ms`],
    ["Long frames 10s", longFrameObserver ? `${longFrames.length}, worst ${fmt(worstLong, 0)}ms blocking` : "not supported"],
  ];
}

function memoryRow(): [string, string] | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  if (!memory) return null;
  return ["JS heap", `${fmt(memory.usedJSHeapSize / 1048576, 0)} MB`];
}

function lyricsRows(): [string, string][] {
  const type = $currentLyricsType.get();
  const lines = (LyricsObject.Types as Record<string, { Lines?: unknown[] }>)[type]?.Lines;
  const page = PageContainer?.isConnected ? PageContainer : null;
  const rows: [string, string][] = [["Lyrics", `${type}${lines ? ` · ${lines.length} lines` : ""}`]];
  if (page) {
    const mounted = page.querySelectorAll(".LyricsContainer .line");
    let active = 0;
    let sung = 0;
    let settling = 0;
    let firstActive = -1;
    mounted.forEach((line, i) => {
      if (line.classList.contains("Active")) {
        active++;
        if (firstActive === -1) firstActive = i;
      } else if (line.classList.contains("Sung")) sung++;
      if (line.classList.contains("Settling")) settling++;
    });
    rows.push(["Mounted lines", `${mounted.length} · ${active} active · ${sung} sung · ${settling} settling`]);
    rows.push(["Page DOM nodes", `${page.getElementsByTagName("*").length}`]);
  }
  return rows;
}

function playbackRows(): [string, string][] {
  const spotify = Spicetify.Player.getProgress();
  const ours = SpotifyPlayer.GetPosition();
  const playing = Spicetify.Player.isPlaying();
  return [
    ["Playback", `${playing ? "playing" : "paused"} · ${fmt(ours / 1000, 2)}s`],
    ["Drift vs Spotify", `${fmt(ours - spotify, 0)}ms`],
  ];
}

function render(): void {
  if (!root) return;
  const now = performance.now();
  const rows: [string, string][] = [
    ...frameRows(now),
    ...(memoryRow() ? [memoryRow()!] : []),
    ...lyricsRows(),
    ...playbackRows(),
    ["View", DescribeView()],
    ["Renderer", `${$rendererVisualStyle.get()}`],
    ["Build", `${$spicyLyricsVersion.get()}`],
  ];
  const body = rows.map(([k, v]) => `<div class="sl-dbg-row"><span class="sl-dbg-key">${escapeHtml(k)}</span><span class="sl-dbg-val">${escapeHtml(v)}</span></div>`).join("");
  if (root.dataset.last !== body) {
    root.dataset.last = body;
    root.innerHTML = body;
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function show(): void {
  if (root) return;
  root = document.createElement("div");
  root.className = "sl-debug-overlay";
  root.setAttribute("aria-hidden", "true");
  document.body.appendChild(root);
  lastFrame = 0;
  frameTimes.length = 0;
  frameGaps.length = 0;
  longFrames.length = 0;
  jankFrames.length = 0;
  stopFrames = onAnimationFrame(onFrame);
  observeLongFrames();
  render();
  refreshTimer = window.setInterval(render, 250);
}

function hide(): void {
  stopFrames?.();
  stopFrames = null;
  longFrameObserver?.disconnect();
  longFrameObserver = null;
  if (refreshTimer !== null) window.clearInterval(refreshTimer);
  refreshTimer = null;
  root?.remove();
  root = null;
}

$debugOverlay.subscribe((on) => (on ? show() : hide()));

window.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.altKey && !event.shiftKey && event.code === "KeyD") {
    event.preventDefault();
    $debugOverlay.set(!$debugOverlay.get());
  }
});
