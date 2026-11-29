import Defaults, { isDev } from "../../components/Global/Defaults.ts";
import { ClearDockCredits } from "./Applyer/Credits/DockCredits.ts";
import { $currentLyricsData, $currentLyricsType, $currentlyFetching, $lrcRedAcceptModelSynced } from "../stores.ts";
import { SpotifyPlayer } from "../../components/Global/SpotifyPlayer.ts";
import PageView, { PageContainer } from "../../components/Pages/PageView.ts";
import { JapaneseRomajiIsCurrent, ProcessLyrics } from "./ProcessLyrics.ts";
import { IsEmptyLyrics } from "./EmptyLines.ts";
import Logger from "../Logger.ts";
import { LocalLyricsManager } from "./manager/index.ts";
import { ParseTTML } from "./manager/parseTTML.ts";
import { GetExpireStore } from "../../modules/Store.ts";
import { fetchLyricsFromProviders, LOCAL_FILE_SOURCES } from "./ExternalSources.ts";
import {
  ClientCheckNudge,
  ClientCheckRemount,
  IsClientCheckEnabled,
  IsClientCheckRecheck,
} from "../ClientCheck/index.ts";
import type { QueryStats } from "../API/Query.ts";
import { EnsureWinterTrack } from "../../components/DynamicBG/Seasonal/WinterTracks.ts";
import {
  normalizeLyricsSourceOrder,
  type LyricsSourceProviderId,
} from "./LyricsSourcePreferences.ts";

import { isCurrentTrack } from "./Sources/Track.ts";
import { LyricsQueueRetry } from "./LyricsQueueRetry.ts";
import { HideLoaderContainer, ShowLoaderContainer } from "./LyricsLoader.ts";
import { getRemoteConfig } from "../remoteConfig.ts";
import { SetShownNotice, SyncNoLyricsLayout } from "./LyricsNotice.ts";

export { LYRICS_QUEUE_MESSAGE, ShowQueueLoader } from "./LyricsLoader.ts";

const lyricsLogger = new Logger("Lyrics Pipeline");
const lyricsCacheLogger = new Logger("Lyrics Cache");

export const LyricsStore = GetExpireStore<any>("SpicyLyrics_LyricsStore_g1", 6, {
  Unit: "Days",
  get Duration() { return getRemoteConfig().cache.lyricsTtlDays; },
}, isDev as true);

export const SessionTTMLStore = new Map<string, any>();
// 5: plain lyrics from a preferred source no longer stop lrclib and netease from offering timed
// ones, so results chosen under the old rule are looked up again.
// 6: lrclib's word timing (Lyricsfile) can now beat a preferred source's line timing.
// 7: lrc.red model syncs also lengthen a line's too-short final syllable.
const LYRICS_SOURCE_CACHE_VERSION = 7;
const inFlightLyricsFetches = new Map<string, Promise<[object | string, number] | null>>();
export type FetchLyricsResult = [object | string, number] | null;
export type LyricsFetchFailure = { uri: string; source: string; detail?: string };
let lastFailure: LyricsFetchFailure | null = null;
function noteFailure(uri: string, source: string, detail?: unknown): void {
  lastFailure = { uri, source, detail: detail instanceof Error ? `${detail.name}: ${detail.message}` : detail === undefined ? undefined : String(detail) };
}
export function GetLastLyricsFailure(uri: string | undefined): LyricsFetchFailure | null {
  return uri && lastFailure?.uri === uri ? lastFailure : null;
}
let lastNetworkStageAt = -Infinity;
let cancelPendingBackoff: (() => void) | null = null;
function backOffIfSwitchingFast(): Promise<boolean> {
  const { rapidSwitchWindowMs, rapidSwitchBackoffMs } = getRemoteConfig().lyricsFetch;
  const now = performance.now();
  const switchingFast = now - lastNetworkStageAt < rapidSwitchWindowMs;
  lastNetworkStageAt = now;
  if (!switchingFast) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => { cancelPendingBackoff = null; resolve(true); }, rapidSwitchBackoffMs);
    cancelPendingBackoff = () => { clearTimeout(timer); cancelPendingBackoff = null; resolve(false); };
  });
}

function finishFetching(uri: string): void {
  if (isCurrentTrack(uri)) $currentlyFetching.set(false);
}

async function prepareLyricsForPresentation<T extends Record<string, any>>(lyrics: T): Promise<T> {
  const prepared =
    typeof structuredClone === "function"
      ? structuredClone(lyrics)
      : JSON.parse(JSON.stringify(lyrics));
  await ProcessLyrics(prepared);
  return prepared;
}

export function getSongKey(uri: string): string {
  if (!uri || !uri.trim() || !uri.startsWith("spotify:")) return "";
  if (uri.startsWith("spotify:local:")) return uri;
  return uri.split(":")[2] ?? "";
}

function getActiveLyricsSourceOrder(): LyricsSourceProviderId[] {
  const order = normalizeLyricsSourceOrder(Defaults.LyricsSourceOrder);
  const disabled = new Set(Defaults.DisabledLyricsSourceIds);
  return order.filter((provider) => !disabled.has(provider));
}

function getLyricsSourceCacheSignature(): string {
  return JSON.stringify({
    version: LYRICS_SOURCE_CACHE_VERSION,
    order: normalizeLyricsSourceOrder(Defaults.LyricsSourceOrder),
    disabled: Defaults.DisabledLyricsSourceIds,
    ignoreMusixmatchWordSync: Defaults.IgnoreMusixmatchWordSync,
    prioritizeAppleMusicQuality: Defaults.PrioritizeAppleMusicQuality,
    lrcRedAcceptModelSynced: $lrcRedAcceptModelSynced.get(),
  });
}

function isProviderFetchedLyricsCache(data: any): boolean {
  return !!data && typeof data === "object" && (
    typeof data.fetchProvider === "string" ||
    typeof data.source === "string" ||
    typeof data.sourceDisplayName === "string"
  );
}

function attachLyricsSourceCacheMetadata(lyrics: any): any {
  if (!isProviderFetchedLyricsCache(lyrics)) return lyrics;
  return {
    ...lyrics,
    LyricsSourceCacheSignature: getLyricsSourceCacheSignature(),
  };
}

/**
 * Which stage last served lyrics, for the bug report (a cached copy is the usual suspect),
 * and how long it took, for Load Stats. Times are performance.now().
 */
export type LyricsAnswer = {
  uri: string;
  from: "already loaded" | "Local DB" | "cache" | "API";
  startedAt?: number;
  /** When the lyrics were ready to render. */
  readyAt?: number;
  query?: QueryStats;
  /** The lyrics answer alone, unpacked, in UTF-8 bytes. */
  bytes?: number;
  /** The quick check before the request: its whole wait, and the part spent waiting on the user. */
  check?: { ms: number; heldMs: number };
};
let lastAnswer: LyricsAnswer | null = null;

/** Where `uri`'s lyrics came from, or `null` if it hasn't been served lyrics. */
export function GetLyricsAnsweredFrom(uri: string | undefined): string | null {
  return uri && lastAnswer?.uri === uri ? lastAnswer.from : null;
}

/** The whole answer for `uri`, timings included, or `null`. */
export function GetLyricsAnswer(uri: string | undefined): LyricsAnswer | null {
  return uri && lastAnswer?.uri === uri ? lastAnswer : null;
}

/** An upload made "Just once" for `uri`, read from `$currentLyricsData`. */
function readTemporaryUpload(saved: string, uri: string): any | null {
  if (!saved.startsWith("{")) return null;
  try {
    const data = JSON.parse(saved);
    if (data?.temporaryUpload !== true) return null;
    return data.uri === uri || (data.id && data.id === getSongKey(uri)) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Whether `uri` is showing a "Just once" TTML upload. It exists only in
 * `$currentLyricsData`, so clearing that to refetch would replace it with the
 * song's normal lyrics.
 */
export function HoldsTemporaryUpload(uri: string | undefined): boolean {
  return Boolean(uri && readTemporaryUpload($currentLyricsData.get(), uri));
}

function isLyricsCacheCompatible(data: any): boolean {
  if (!isProviderFetchedLyricsCache(data)) return true;
  return data.LyricsSourceCacheSignature === getLyricsSourceCacheSignature();
}

function setRomanizationClass(hasTransliterations: boolean | undefined): void {
  PageContainer?.classList.toggle("Lyrics_RomanizationAvailable", Boolean(hasTransliterations));
}

/**
 * Publish fetched lyrics and view controls. The applier finishes the loader
 * after the lyrics DOM is ready, including cache and local TTML results.
 */
async function presentLyrics(uri: string, lyricsData: any): Promise<void> {
  if (!isCurrentTrack(uri)) return;
  LyricsQueueRetry.NotifyResolved(uri);
  setRomanizationClass(lyricsData?.HasTransliterations);
  $currentLyricsType.set(lyricsData.Type);
  SetShownNotice(null);
  SyncNoLyricsLayout();
  PageView.AppendViewControls(true);
  finishFetching(uri);
}

type FetchLyricsOptions = {
  keepCurrentLyricsVisible?: boolean;
};

async function presentStoredLyrics(
  uri: string,
  lyricsData: Record<string, any>
): Promise<[object, number]> {
  const preparedLyrics = await prepareLyricsForPresentation(lyricsData);
  if (isCurrentTrack(uri)) $currentLyricsData.set(JSON.stringify(preparedLyrics));
  await presentLyrics(uri, preparedLyrics);
  return [preparedLyrics, 200];
}

export default async function fetchLyrics(
  uri: string,
  options: FetchLyricsOptions = {}
): Promise<[object | string, number] | null> {
  const fetchKey = getSongKey(uri) || uri;
  const existingFetch = inFlightLyricsFetches.get(fetchKey);
  if (existingFetch) {
    if (isCurrentTrack(uri) && !options.keepCurrentLyricsVisible) ShowLoaderContainer(uri);
    ClientCheckRemount();
    const result = await existingFetch;
    if (result) void EnsureWinterTrack(uri);
    return isCurrentTrack(uri) ? result : null;
  }

  const promise = fetchLyricsInternal(uri, options);
  inFlightLyricsFetches.set(fetchKey, promise);
  try {
    const result = await promise;
    // Lyrics from the API carried the winter question already; anything else asks it alone.
    if (result) void EnsureWinterTrack(uri);
    return isCurrentTrack(uri) ? result : null;
  } finally {
    if (inFlightLyricsFetches.get(fetchKey) === promise) {
      inFlightLyricsFetches.delete(fetchKey);
    }
    // A finished fetch is a good moment to surface the check card: the user is
    // on the page and no fetch needs its attention right now.
    ClientCheckNudge();
  }
}

async function fetchLyricsInternal(
  uri: string,
  options: FetchLyricsOptions
): Promise<[object | string, number] | null> {
  lyricsLogger.debug("Fetch requested", uri);
  cancelPendingBackoff?.();
  if (lastFailure?.uri === uri) lastFailure = null;
  const LyricsContent =
    PageContainer?.querySelector(".LyricsContainer .LyricsContent") ?? undefined;
  if (LyricsContent?.classList.contains("offline")) {
    LyricsContent.classList.remove("offline");
  }

  if (SpotifyPlayer.IsDJ()) {
    finishFetching(uri);
    return ["dj", 400];
  }

  // Ads (music ads, podcast pre-rolls) can be audio or video, so this goes before the media checks.
  if (SpotifyPlayer.GetContentType() === "ad") {
    finishFetching(uri);
    return ["ad", 400];
  }

  const mediaType = SpotifyPlayer.GetMediaType();

  if (mediaType && mediaType !== "audio") {
    $currentlyFetching.set(false);
    if (mediaType === "video") {
      return ["video-track", 400];
    } else if (mediaType === "mixed") {
      return ["mixed-track", 400];
    }
    return ["unknown-track", 400];
  }

  const isLocalTrack = uri.startsWith("spotify:local:");
  const contentType = SpotifyPlayer.GetContentType();
  if (!isLocalTrack && contentType !== "track") {
    $currentlyFetching.set(false);
    if (contentType === "episode") {
      return ["episode-track", 400];
    }
    return ["unknown-track", 400];
  }

  const songKey = getSongKey(uri);
  const trackId = isLocalTrack ? songKey : uri.split(":")[2];

  if (isCurrentTrack(uri)) $currentlyFetching.set(true);

  if (isCurrentTrack(uri) && !options.keepCurrentLyricsVisible) {
    LyricsContent?.classList.add("HiddenTransitioned");
    ShowLoaderContainer(uri);
  }


  // Check if there's already data in localStorage
  const savedLyricsData = $currentLyricsData.get();

  // Dev builds always refetch, except for an upload that nothing could refetch.
  // A fetch denied by the client check is flagged for recheck: once a pass
  // exists the saved (downgraded) copy must not stand in for a fresh query.
  if (savedLyricsData && (!isDev || HoldsTemporaryUpload(uri)) && !IsClientCheckRecheck(uri)) {
    try {
      if (savedLyricsData.startsWith("NO_LYRICS:")) {
        const savedUri = savedLyricsData.slice("NO_LYRICS:".length);
        if ((savedUri === uri || getSongKey(savedUri) === trackId) && getActiveLyricsSourceOrder().length <= 1) {
          finishFetching(uri);
          HideLoaderContainer(uri);
          noteFailure(uri, "saved state");
          return ["lyrics-not-found", 404];
        }
      } else {
        let lyricsData = JSON.parse(savedLyricsData);
        // Return the stored lyrics if the ID matches the track ID
        if ((lyricsData?.id === trackId || lyricsData?.uri === uri) && isLyricsCacheCompatible(lyricsData)) {
          // A "Just once" upload made with the other Japanese spelling is romanized again
          // from its own TTML, since its processed syllables keep the old romaji.
          if (
            lyricsData.temporaryUpload === true &&
            typeof lyricsData.uploadedTTML === "string" &&
            !JapaneseRomajiIsCurrent(lyricsData)
          ) {
            const reparsed = ParseTTML(lyricsData.uploadedTTML);
            if (reparsed) {
              const refreshed = {
                ...reparsed,
                id: lyricsData.id,
                uri,
                userUploaded: true,
                temporaryUpload: true,
                uploadedTTML: lyricsData.uploadedTTML,
              };
              await ProcessLyrics(refreshed);
              if (!isCurrentTrack(uri)) return [refreshed, 200];
              // Something saved meanwhile (another upload) is newer, so answer with that.
              if ($currentLyricsData.get() !== savedLyricsData) return fetchLyricsInternal(uri, options);
              lyricsData = refreshed;
              $currentLyricsData.set(JSON.stringify(lyricsData));
            }
          }
          // Shown again: keep where they first came from, when that's known.
          if (lastAnswer?.uri !== uri) lastAnswer = { uri, from: "already loaded" };
          const preparedLyrics = await prepareLyricsForPresentation(lyricsData);
          await presentLyrics(uri, preparedLyrics);
          return [preparedLyrics, 200];
        }
      }
    } catch (error) {
      lyricsCacheLogger.error("Error parsing saved lyrics data", error);
      finishFetching(uri);
      HideLoaderContainer(uri);
    }
  }

  const sessionLyric = songKey ? SessionTTMLStore.get(songKey) : undefined;
  if (sessionLyric) {
    return presentStoredLyrics(uri, { ...sessionLyric, id: trackId, uri, fromCache: true });
  }

  const localLyric = await LocalLyricsManager.get(uri);
  if (localLyric) {
    lastAnswer = { uri, from: "Local DB" };
    return presentStoredLyrics(uri, { ...localLyric, id: trackId, uri });
  }

  // Local files have no Spotify track id or ISRC, so of the sources only those that search by
  // title, artist and length can find them (LOCAL_FILE_SOURCES). Their lyrics are cached under
  // the file's URI (trackId is the song key, which for a local file is its URI). With none of
  // those sources turned on, it's the local file notice, which explains adding a TTML.
  const sourceOrder = isLocalTrack
    ? getActiveLyricsSourceOrder().filter((provider) => LOCAL_FILE_SOURCES.has(provider))
    : getActiveLyricsSourceOrder();
  if (isLocalTrack && sourceOrder.length === 0) {
    finishFetching(uri);
    HideLoaderContainer(uri);
    return ["local-track", 400];
  }

  if (LyricsStore && !IsClientCheckRecheck(uri)) {
    try {
      const lyricsFromCache = await LyricsStore.GetItem(trackId);
      // Romaji in the other Japanese spelling is fetched and romanized again.
      if (lyricsFromCache && JapaneseRomajiIsCurrent(lyricsFromCache)) {
        if (lyricsFromCache.Value === "NO_LYRICS") {
          finishFetching(uri);
          HideLoaderContainer(uri);
          noteFailure(uri, "lyrics cache");
          return ["lyrics-not-found", 404];
        }
        if (isLyricsCacheCompatible(lyricsFromCache)) {
          lastAnswer = { uri, from: "cache" };
          // Tag the cached payload with the current uri so the saved-data and
          // re-fetch checks (which match on uri) recognise it — older cache
          // entries predate the uri field.
          return await presentStoredLyrics(uri, { ...lyricsFromCache, uri, fromCache: true });
        }
        void LyricsStore.RemoveItem(trackId).catch(() => {});
      }
    } catch (error) {
      lyricsCacheLogger.error("Error parsing cache entry", error);
      await LyricsStore.RemoveItem(trackId).catch(() => {});
      noteFailure(uri, "lyrics cache", error);
      finishFetching(uri);
      HideLoaderContainer(uri);
      return ["unknown-error", 0];
    }
  }


  if (!navigator.onLine) {
    finishFetching(uri);
    HideLoaderContainer(uri);
    return ["offline", 400];
  }

  try {
    if (!isCurrentTrack(uri) || !(await backOffIfSwitchingFast()) || !isCurrentTrack(uri)) return null;
    const providersStartedAt = performance.now();
    const providerResult = await fetchLyricsFromProviders(
      uri,
      sourceOrder,
    );
    if (!isCurrentTrack(uri)) return null;
    if (providerResult?.status === 503) {
      finishFetching(uri);
      LyricsQueueRetry.HandleQueued(uri);
      return ["lyrics-queued", 503];
    }
    const lyrics = providerResult?.lyrics;

    if (lyrics === null || lyrics === undefined || lyrics === "") {
      noteFailure(uri, "API", "no provider returned lyrics");
      HideLoaderContainer(uri);
      finishFetching(uri);
      // Nothing found for a local file: its own notice says how to add lyrics for it.
      return isLocalTrack ? ["local-track", 400] : ["lyrics-not-found", 404];
    }

    const romanizedInFull = await ProcessLyrics(lyrics);

    if (IsEmptyLyrics(lyrics)) {
      lyricsLogger.warn("Lyrics payload had no renderable lines after pruning");
      noteFailure(uri, "API", "no renderable lines after pruning");
      HideLoaderContainer(uri);
      finishFetching(uri);
      return ["lyrics-not-found", 404];
    }

    const lyricsWithId = attachLyricsSourceCacheMetadata({ ...lyrics, id: trackId, uri });
    if (isCurrentTrack(uri)) $currentLyricsData.set(JSON.stringify(lyricsWithId));

    // Lyrics whose romanization was cut short (the Japanese dictionary still loading,
    // say) aren't cached, so the next play romanizes them in full.
    // A denied (downgraded) answer is never cached: once a pass is held the
    // next fetch has to reach the backend again for the real lyrics.
    const checkDenied = IsClientCheckEnabled() && providerResult?.clientValidationState === 0;
    if (LyricsStore && romanizedInFull && !checkDenied) {
      try {
        await LyricsStore.SetItem(trackId, lyricsWithId);
      } catch (error) {
        lyricsCacheLogger.error("Error saving lyrics to cache", error);
      }
    }

    lastAnswer = {
      uri,
      from: "API",
      startedAt: providersStartedAt,
      readyAt: performance.now(),
      query: providerResult.queryStats,
      bytes: new TextEncoder().encode(JSON.stringify(lyricsWithId)).length,
      check:
        providerResult.checkMs !== undefined
          ? { ms: providerResult.checkMs, heldMs: providerResult.checkHeldMs ?? 0 }
          : undefined,
    };
    await presentLyrics(uri, lyricsWithId);
    return [{ ...lyricsWithId, fromCache: false }, 200];
  } catch (error) {
    lyricsLogger.error("Error fetching lyrics", error);
    noteFailure(uri, "API", error);
    finishFetching(uri);
    HideLoaderContainer(uri);
    return ["unknown-error", 0];
  }
}

/**
 * Clear the lyrics container content
 */
export function ClearLyricsPageContainer(): void {
  const lyricsContent = PageContainer?.querySelector<HTMLElement>(
    ".LyricsContainer .LyricsContent"
  );
  if (lyricsContent) {
    lyricsContent.innerHTML = "";
  }
  PageContainer?.querySelector<HTMLElement>(".LyricsContainer .LyricsPinnedFooter")?.replaceChildren();
  ClearDockCredits();
}
