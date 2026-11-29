import { PopupCoverActive } from "../../utils/Lyrics/LyricsNotice.ts";
import Logger from "../../utils/Logger.ts";
import { $popupCoverArtwork, $popupLyricsArtworkBg, $popupShowsCover } from "../../utils/stores.ts";
import Global from "../Global/Global.ts";
import { SpotifyPlayer } from "../Global/SpotifyPlayer.ts";
import { PageContainer } from "../Pages/PageView.ts";
import { IsPIP } from "../Utils/PopupLyrics.ts";
import { AttachCanvasMedia, GetPlayingCanvasInfo, LoadCanvasMedia } from "./CanvasVideo.ts";
import { PAGE_BACKGROUND_KEY, SetKawarpSuspended } from "./dynamicBackground.ts";
import {
  ForgetArtworkUrl,
  GetArtworkUrl,
  IsMotionArtworkEnabled,
  KnownAlbumUpc,
  PlayingAlbumId,
  RequestMotionVerdict,
} from "./MotionArtworkSource.ts";

const logger = new Logger("Popup Lyrics BG");

type BgSource =
  | { kind: "canvas"; key: string; fileId: string }
  | { kind: "motion"; key: string; upc: string };

let video: HTMLVideoElement | null = null;
let playingKey: string | null = null;
let detach: (() => void) | null = null;
let visibilityAbort: AbortController | null = null;
let generation = 0;
let failedCanvasId: string | null = null;
let failedMotionUpc: string | null = null;

function setActiveState(active: boolean): void {
  if (PageContainer) PageContainer.classList.toggle("PopupLyricsArtworkActive", active);
  SetKawarpSuspended(PAGE_BACKGROUND_KEY, active);
}

function stop(): void {
  generation++;
  visibilityAbort?.abort();
  visibilityAbort = null;
  detach?.();
  detach = null;
  video?.remove();
  video = null;
  playingKey = null;
  setActiveState(false);
}

function syncPlayback(): void {
  if (!video) return;
  const shouldPlay = SpotifyPlayer.IsPlaying && !video.ownerDocument.hidden;
  if (shouldPlay) void video.play().catch(() => undefined);
  else video.pause();
}

function resolveSource(): { source: BgSource | null; pending: boolean } {
  const choice = $popupCoverArtwork.get();
  if (choice === "off") return { source: null, pending: false };

  const canvasInfo = GetPlayingCanvasInfo();
  const hasCanvas =
    (choice === "canvas" || choice === "canvasFirst" || choice === "motionFirst") &&
    !!canvasInfo &&
    canvasInfo.fileId !== failedCanvasId;

  const motionAllowed =
    (choice === "motion" || choice === "motionFirst" || choice === "canvasFirst") &&
    IsMotionArtworkEnabled();

  const albumId = motionAllowed ? PlayingAlbumId() : null;
  const upc = albumId ? KnownAlbumUpc(albumId) : null;
  const motionVerdict = albumId ? RequestMotionVerdict(albumId) : "none";
  const hasMotion = motionAllowed && motionVerdict === "available" && !!upc && upc !== failedMotionUpc;

  const canvasSource: BgSource | null =
    hasCanvas && canvasInfo ? { kind: "canvas", key: `canvas:${canvasInfo.fileId}`, fileId: canvasInfo.fileId } : null;
  const motionSource: BgSource | null =
    hasMotion && upc ? { kind: "motion", key: `motion:${upc}`, upc } : null;

  if (choice === "canvas") return { source: canvasSource, pending: false };
  if (choice === "motion") return { source: motionSource, pending: motionVerdict === "pending" };
  if (choice === "canvasFirst") {
    if (canvasSource) return { source: canvasSource, pending: false };
    return { source: motionSource, pending: motionVerdict === "pending" };
  }
  // motionFirst
  if (motionSource) return { source: motionSource, pending: false };
  if (motionVerdict === "pending") return { source: null, pending: true };
  return { source: canvasSource, pending: false };
}

async function attachMotion(el: HTMLVideoElement, upc: string, gen: number): Promise<(() => void) | null> {
  let source = await GetArtworkUrl(upc);
  if (gen !== generation) return () => {};
  if (!source) return null;

  let ownSrc = "";
  const setSrc = (url: string) => {
    el.src = url;
    ownSrc = el.src;
  };
  const ac = new AbortController();
  let played = false;
  el.addEventListener("playing", () => {
    played = true;
  }, { signal: ac.signal });
  el.addEventListener("error", async () => {
    if (!source) return;
    ForgetArtworkUrl(upc, source.url);
    if (!played && !source.reused) {
      failedMotionUpc = upc;
      void Refresh();
      return;
    }
    played = false;
    const at = el.currentTime;
    source = await GetArtworkUrl(upc, true);
    if (ac.signal.aborted) return;
    if (!source) {
      failedMotionUpc = upc;
      void Refresh();
      return;
    }
    setSrc(source.url);
    el.currentTime = at;
    syncPlayback();
  }, { signal: ac.signal });

  setSrc(source.url);
  return () => {
    ac.abort();
    if (el.src !== ownSrc) return;
    el.removeAttribute("src");
    el.load();
  };
}

function prewarm(): void {
  if (!IsPIP || !$popupLyricsArtworkBg.get() || PopupCoverActive()) return;
  const choice = $popupCoverArtwork.get();
  if (choice === "off") return;
  const canvasInfo = choice !== "motion" ? GetPlayingCanvasInfo() : null;
  if (canvasInfo) void LoadCanvasMedia(canvasInfo);
  if (choice !== "canvas" && !(choice === "canvasFirst" && canvasInfo) && IsMotionArtworkEnabled()) {
    const albumId = PlayingAlbumId();
    if (albumId) RequestMotionVerdict(albumId);
  }
}

async function Refresh(): Promise<void> {
  const contentBox = PageContainer?.querySelector<HTMLElement>(".ContentBox") ?? null;
  if (!IsPIP || !PageContainer || !contentBox || PopupCoverActive() || !$popupLyricsArtworkBg.get()) {
    stop();
    return;
  }

  const { source, pending } = resolveSource();
  if (!source) {
    if (pending) {
      if ($popupCoverArtwork.get() !== "motion") {
        const info = GetPlayingCanvasInfo();
        if (info) void LoadCanvasMedia(info);
      }
    } else {
      stop();
    }
    return;
  }

  if (playingKey === source.key && video && contentBox.contains(video)) {
    syncPlayback();
    return;
  }

  stop();
  const gen = generation;
  const doc = contentBox.ownerDocument;
  const el = doc.createElement("video");
  el.className = "PopupLyricsArtworkBg";
  el.muted = true;
  el.loop = true;
  el.playsInline = true;
  el.autoplay = true;
  el.disablePictureInPicture = true;
  el.setAttribute("aria-hidden", "true");

  const bgCanvas = contentBox.querySelector(":scope > canvas.spicy-dynamic-bg");
  if (bgCanvas?.nextSibling) contentBox.insertBefore(el, bgCanvas.nextSibling);
  else contentBox.prepend(el);

  video = el;
  playingKey = source.key;

  visibilityAbort = new AbortController();
  doc.addEventListener("visibilitychange", syncPlayback, { signal: visibilityAbort.signal });

  try {
    let release: (() => void) | null = null;
    if (source.kind === "canvas") {
      const info = GetPlayingCanvasInfo();
      const media = info && info.fileId === source.fileId ? await LoadCanvasMedia(info) : null;
      if (gen !== generation) return;
      if (!media) throw new Error("no playable canvas");
      release = await AttachCanvasMedia(el, media);
    } else {
      release = await attachMotion(el, source.upc, gen);
    }
    if (gen !== generation) {
      release?.();
      return;
    }
    if (!release) throw new Error("failed to attach background media");
    detach = release;
    el.addEventListener("canplay", syncPlayback, { once: true });
    el.addEventListener("playing", () => {
      if (gen !== generation) return;
      el.classList.add("Visible");
      setActiveState(true);
    }, { once: true });
    syncPlayback();
  } catch (error) {
    if (gen !== generation) return;
    logger.warn("Popup lyrics artwork background failed", error);
    if (source.kind === "canvas") failedCanvasId = source.fileId;
    else failedMotionUpc = source.upc;
    stop();
    void Refresh();
  }
}

const refresh = () => {
  prewarm();
  void Refresh();
};
Global.Event.listen("page:open", refresh);
Global.Event.listen("page:destroy", stop);
Global.Event.listen("playback:songchange", () => {
  failedCanvasId = null;
  failedMotionUpc = null;
  refresh();
});
Global.Event.listen("playback:playpause", syncPlayback);
Global.Event.listen("canvas-stage:change", refresh);
Global.Event.listen("motion-artwork:verdict", refresh);
for (const store of [$popupLyricsArtworkBg, $popupCoverArtwork, $popupShowsCover]) {
  store.listen(refresh);
}
