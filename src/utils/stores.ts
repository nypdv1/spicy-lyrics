import { atom, computed, type WritableAtom } from "nanostores";
import { ProjectVersion } from "../../project/config.ts";
import { SETTING_IDS } from "../components/ReactComponents/SettingsPanel/hiddenSettings.ts";
import { isGoogleFont } from "./googleFonts.ts";

export const SETTINGS_KEY = "SL:settings";

function readSettingsBlob(): Record<string, any> {
  try {
    const raw = Spicetify.LocalStorage.get(SETTINGS_KEY);
    if (raw === null || raw === undefined) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, any>
      : {};
  } catch {
    return {};
  }
}

function saveSettingsBlob(obj: Record<string, any>) {
  try {
    Spicetify.LocalStorage.set(SETTINGS_KEY, JSON.stringify(obj));
  } catch (error) {
    console.warn("Spicy Lyrics: could not save settings", error);
  }
}

function migrateSettingsKeys(blob: Record<string, any>): Record<string, any> {
  const renames: Record<string, string> = {
    "skip-spicy-font": "skipSpicyFont",
    show_npv_dynamic_bg: "showNpvDynamicBg",
    displayLyricsHoverPill: "lineHoverBackground",
    "experiment:duetLinePadding": "duetLinePadding",
  };
  let changed = false;
  for (const [oldKey, newKey] of Object.entries(renames)) {
    if (oldKey in blob) {
      if (!(newKey in blob)) blob[newKey] = blob[oldKey];
      delete blob[oldKey];
      changed = true;
    }
  }
  // Combining the design switches must preserve either existing opt-out.
  const updateDesignKey = "experiment:newUpdatePromptDesign";
  if (updateDesignKey in blob) {
    if (blob[updateDesignKey] === false) blob["experiment:newSettingsDesign"] = false;
    delete blob[updateDesignKey];
    changed = true;
  }
  // The old "Join Split Words" toggle joined only evenly sung words, which is "steady".
  if ("joinSplitWords" in blob) {
    blob.syllableMerge ??= blob.joinSplitWords ? "steady" : "off";
    delete blob.joinSplitWords;
    changed = true;
  }
  if (migrateRendererStyle(blob)) changed = true;
  if (changed) saveSettingsBlob(blob);
  return blob;
}

// Drops a stored renderer style this build doesn't know. Simple Lyrics Mode is its own
// setting here and stays as it is; Bloom is chosen separately. Exported for the migration test.
export function migrateRendererStyle(blob: Record<string, any>): boolean {
  if ("rendererVisualStyle" in blob && !RENDERER_VISUAL_STYLES.includes(blob.rendererVisualStyle)) {
    delete blob.rendererVisualStyle;
    return true;
  }
  return false;
}

// How the synced lyrics move. "spring" is the original renderer; "bloom" fills
// each line behind one soft edge, swells held words letter by letter, and
// follows the song with a staggered scroll; "lyricVideo" centers one line at a
// time over the Kawarp background.
export type RendererVisualStyle = "spring" | "bloom" | "lyricVideo";
export const RENDERER_VISUAL_STYLES: readonly RendererVisualStyle[] = ["spring", "bloom", "lyricVideo"];
export const RENDERER_VISUAL_STYLE_LABELS: Record<RendererVisualStyle, string> = {
  spring: "Spring",
  bloom: "Bloom (Default)",
  lyricVideo: "Lyric Video",
};

const _settings: Record<string, any> = migrateSettingsKeys(readSettingsBlob());

/**
 * Every persisted atom and its default, so the bug report can list what someone
 * changed and TTML Reviewer mode can put values back through the atoms. Writing the
 * blob instead wouldn't do: the atoms keep their values in memory and would save
 * theirs over it on their next change.
 */
export const PersistedSettings = new Map<
  string,
  {
    get: () => unknown;
    set: (value: any) => void;
    /** Whether the blob holds a value, as opposed to it never having been set. */
    isStored: () => boolean;
    /** Back to never having been set, so a later change of default still reaches it. */
    unset: () => void;
    defaultValue: unknown;
  }
>();

function registerPersisted<T>(key: string, store: WritableAtom<T>, defaultValue: T) {
  PersistedSettings.set(key, {
    get: () => store.get(),
    set: (value) => store.set(value),
    isStored: () => _settings[key] !== undefined,
    unset: () => {
      store.set(defaultValue);
      delete _settings[key];
      saveSettingsBlob(_settings);
    },
    defaultValue,
  });
}

/**
 * An atom backed by the settings blob. Exported so feature modules (e.g.
 * `experiments.ts`) can register their own persisted settings without having to
 * add a line here for every one.
 */
export function persistAtom<T>(key: string, defaultValue: T) {
  const store = atom<T>(_settings[key] !== undefined ? _settings[key] : defaultValue);
  store.listen((v) => {
    _settings[key] = v;
    saveSettingsBlob(_settings);
  });
  registerPersisted(key, store, defaultValue);
  return store;
}

// Setting atoms (persisted)
// Upstream shares this setting but cannot read Pixel Edition's "legacy" or
// "default" values. Keep its value compatible and retain Legacy separately.
const STATIC_BACKGROUND_MODE_KEY = "staticBackgroundMode";
const PIXEL_LEGACY_BACKGROUND_KEY = "pixelLegacyBackground";
const SHARED_STATIC_BACKGROUND_MODES = new Set([
  "off",
  "auto",
  "artistHeader",
  "coverArt",
  "color",
  "none",
]);

function readStaticBackgroundMode(): string {
  const styleModes: Record<string, string> = {
    dynamic: "off", artist: "artistHeader", cover: "coverArt", color: "color", none: "none",
  };
  const storedMode = _settings[STATIC_BACKGROUND_MODE_KEY];
  // backgroundStyle can't tell Auto from Artist Header (both are "artist"), so the mode key wins
  // when the two agree; when they don't, the shared key was set by another build and wins.
  const sharedMode =
    typeof storedMode === "string" &&
    (_settings.backgroundStyle === undefined || backgroundStyleForMode(storedMode) === _settings.backgroundStyle)
      ? storedMode
      : styleModes[_settings.backgroundStyle] ?? storedMode;
  const remembersLegacy = _settings[PIXEL_LEGACY_BACKGROUND_KEY] === true;
  let effectiveMode = "default";
  let compatibleMode = sharedMode;
  let compatibleLegacyMarker = remembersLegacy;

  if (sharedMode === "legacy") {
    effectiveMode = "legacy";
    compatibleMode = "off";
    compatibleLegacyMarker = true;
  } else if (sharedMode === "default") {
    compatibleMode = "off";
    compatibleLegacyMarker = false;
  } else if (sharedMode === "off") {
    effectiveMode = remembersLegacy ? "legacy" : "default";
  } else if (typeof sharedMode === "string" && SHARED_STATIC_BACKGROUND_MODES.has(sharedMode)) {
    effectiveMode = sharedMode;
    compatibleLegacyMarker = false;
  } else if (sharedMode !== undefined) {
    compatibleMode = "off";
    compatibleLegacyMarker = false;
  } else if (remembersLegacy) {
    compatibleLegacyMarker = false;
  }

  if (
    compatibleMode !== sharedMode ||
    compatibleLegacyMarker !== remembersLegacy
  ) {
    _settings[STATIC_BACKGROUND_MODE_KEY] = compatibleMode;
    _settings[PIXEL_LEGACY_BACKGROUND_KEY] = compatibleLegacyMarker;
    saveSettingsBlob(_settings);
  }

  return effectiveMode;
}

export const $staticBackgroundMode = (() => {
  const store = atom<string>(readStaticBackgroundMode());
  store.listen((mode) => {
    const legacy = mode === "legacy";
    const sharedMode = legacy || mode === "default" || mode === "off"
      ? "off"
      : SHARED_STATIC_BACKGROUND_MODES.has(mode)
        ? mode
        : "off";
    _settings[STATIC_BACKGROUND_MODE_KEY] = sharedMode;
    _settings[PIXEL_LEGACY_BACKGROUND_KEY] = legacy;
    _settings.backgroundStyle = backgroundStyleForMode(mode) === "legacy" ? "dynamic" : backgroundStyleForMode(mode);
    saveSettingsBlob(_settings);
  });
  return store;
})();
// Not a persistAtom (it keeps the shared key compatible), so it's registered by hand for
// the bug report and TTML Reviewer mode.
registerPersisted(STATIC_BACKGROUND_MODE_KEY, $staticBackgroundMode, "default");
// Blur radius (px) applied to image-based static backgrounds — not the "color" mode.
export const $staticBackgroundBlur = persistAtom<number>("staticBackgroundBlur", _settings.backgroundBlur ?? 0);
export type BackgroundStyle = "dynamic" | "artist" | "cover" | "color" | "none" | "legacy";
export const BACKGROUND_STYLES: readonly BackgroundStyle[] = ["dynamic", "artist", "cover", "color", "none", "legacy"];
function backgroundStyleForMode(mode: string): BackgroundStyle {
  if (mode === "auto" || mode === "artistHeader") return "artist";
  if (mode === "coverArt") return "cover";
  if (mode === "color" || mode === "none" || mode === "legacy") return mode;
  return "dynamic";
}
export const $backgroundStyle = computed($staticBackgroundMode, backgroundStyleForMode);

/**
 * Picks a background by style (the upstream settings design's list). $backgroundStyle is computed
 * from $staticBackgroundMode, so setting it directly only changed the value in memory and was
 * never saved; this sets the mode it stands for. Artist keeps Auto when that's the current mode.
 */
export function SetBackgroundStyle(style: BackgroundStyle): void {
  const current = $staticBackgroundMode.get();
  if (backgroundStyleForMode(current) === style && current !== "off") return;
  const modes: Record<BackgroundStyle, string> = {
    dynamic: "default",
    legacy: "legacy",
    artist: "artistHeader",
    cover: "coverArt",
    color: "color",
    none: "none",
  };
  $staticBackgroundMode.set(modes[style] ?? "default");
}
export const $backgroundBlur = $staticBackgroundBlur;
export const $beatSyncBackground = persistAtom<boolean>("beatSyncBackground", true);
$staticBackgroundBlur.listen((value) => {
  _settings.backgroundBlur = value;
  saveSettingsBlob(_settings);
});
export const $simpleLyricsMode = persistAtom<boolean>("simpleLyricsMode", false);
export const $simpleLyricsModeRenderingType = persistAtom<string>("simpleLyricsModeRenderingType", "calculate");
// A held word uses the stronger long-word letter effect once it reaches this duration.
export const $longWordThreshold = persistAtom<number>("longWordThreshold", 1500);
// Lyrics text size as a percentage of what each view uses by default.
export const $lyricsSize = persistAtom<number>("lyricsSize", 100);
export const $rendererVisualStyle = persistAtom<RendererVisualStyle>("rendererVisualStyle", "bloom");
// Simple Lyrics Mode with its Refreshed look on renders as Bloom too: Bloom grew out of that
// look. experiments.ts supplies the check, since this module can't import it. Space Gravity
// takes the lyrics over entirely, so neither applies while it's on.
let refreshedSimpleLyricsCheck = (): boolean => false;
export function SetRefreshedSimpleLyricsCheck(check: () => boolean): void {
  refreshedSimpleLyricsCheck = check;
}
export const isLyricVideoRenderer = (): boolean =>
  !$spaceGravityMode.get() && $rendererVisualStyle.get() === "lyricVideo";
export const isBloomRenderer = (): boolean =>
  !$spaceGravityMode.get() &&
  !isLyricVideoRenderer() &&
  ($rendererVisualStyle.get() === "bloom" || refreshedSimpleLyricsCheck());
// Shown as "Fade Away Previous Lines"; the key keeps its old name.
export const $minimalLyricsMode = persistAtom<boolean>("minimalLyricsMode", false);
// Which words sung in syllables are shown as one word: none, all, those whose
// parts line up evenly, or those long enough to be drawn letter by letter.
export type SyllableMerge = "off" | "full" | "steady" | "held";
export const $syllableMerge = persistAtom<SyllableMerge>("syllableMerge", "steady");
// A joined word drawn letter by letter times its letters by the syllables it
// was joined from, instead of spreading them evenly over the whole word.
export const $syllablePace = persistAtom<boolean>("syllablePace", false);
// Repair word-sync stutters like "te-" "te-" "test": they stay individually timed
// so their animation restarts, but render as one dashed word instead of spaced words.
export const $restartVocalStutters = persistAtom<boolean>("restartVocalStutters", true);
// With romanization on, whether it replaces the line's text or shows as a
// smaller row under each line.
export type RomanizationDisplay = "replace" | "underLine";
export const $romanizationDisplay = persistAtom<RomanizationDisplay>("romanizationDisplay", "underLine");
// Tinted box drawn behind a lyrics line while the pointer is over it.
export const $lineHoverBackground = persistAtom<boolean>("lineHoverBackground", true);
// Wide inset on the side a duet line leans away from, so the two voices read as
// separate columns. Off gives duet lines the same slight padding as every line.
export const $duetLinePadding = persistAtom<boolean>("duetLinePadding", true);
// When a song ends on a duet line sung from the right, the credits under it
// (writers, provider, community info) move to the right with it.
export const $creditsFollowLastLine = persistAtom<boolean>("creditsFollowLastLine", false);
export const $skipSpicyFont = persistAtom<boolean>("skipSpicyFont", false);
export const $showNpvDynamicBg = persistAtom<boolean>("showNpvDynamicBg", true);
// Never inject the lyrics card into the Now Playing sidebar at all.
export const $disableNpvLyrics = persistAtom<boolean>("disableNpvLyrics", false);
// Pull the whole NPV lyrics card out of the sidebar while the current track has
// no lyrics, instead of leaving it up showing the "no lyrics" notice.
export const $hideNpvLyricsWhenUnavailable = persistAtom<boolean>(
  "hideNpvLyricsWhenUnavailable",
  true
);
// Off: a song that simply has no lyrics (not found, local file, DJ, podcast...) shows
// only the song info instead of the notice. Errors still show theirs. The NPV card
// has its own switch above.
export const $showNoLyricsNotice = persistAtom<boolean>("showNoLyricsNotice", true);
// Fullscreen and Cinema View open the queue in the lyrics column for a song without lyrics.
export const $autoQueueWhenNoLyrics = persistAtom<boolean>("autoQueueWhenNoLyrics", true);
// Hide Spotify's own lyrics button in the playback bar (ours is left alone).
export const $removeSpotifyLyricsButton = persistAtom<boolean>("removeSpotifyLyricsButton", false);
export const $lockedMediaBox = persistAtom<boolean>("lockedMediaBox", false);
// $popupLyricsAllowed: stored as actual boolean "popupLyricsAllowed" in the settings blob.
export const $popupLyricsAllowed = (() => {
  const initial: boolean =
    _settings["popupLyricsAllowed"] !== undefined ? _settings["popupLyricsAllowed"] : true;
  const store = atom<boolean>(initial);
  store.listen((v) => {
    _settings["popupLyricsAllowed"] = v;
    saveSettingsBlob(_settings);
  });
  registerPersisted("popupLyricsAllowed", store, true);
  return store;
})();
export const $externalCinemaLyricsAllowed = persistAtom<boolean>("externalCinemaLyricsAllowed", false);
export const $hideNowBarInCinema = persistAtom<boolean>("hideNowBarInCinema", false);
export const $openProfilesInBrowser = persistAtom<boolean>("openProfilesInBrowser", false);
export const $communityLyricsUseDisplayName = persistAtom<boolean>("communityLyricsUseDisplayName", false);
export const $viewControlsPosition = persistAtom<string>("viewControlsPosition", "Top");
export const $ttmlMakerMode = persistAtom<boolean>("ttmlMakerMode", true);
export const $developerMode = persistAtom<boolean>("developerMode", false);
// Live frame timing and lyrics state in the corner of the window (DebugOverlay.ts).
export const $debugOverlay = persistAtom<boolean>("debugOverlay", false);
export const $rememberSettingsMenuLocation = persistAtom<boolean>(
  "rememberSettingsMenuLocation",
  false
);
export const $showLyricsCacheActionButton = persistAtom<boolean>(
  "showLyricsCacheActionButton",
  false
);
export const $lyricsCacheAction = persistAtom<string>(
  "lyricsCacheAction",
  "all-current"
);
export const $rightAlignLyrics = persistAtom<boolean>("rightAlignLyrics", false);
export const $centerLyrics = persistAtom<boolean>("centerLyrics", false);
export const $escapeKeyFunction = persistAtom<string>("escapeKeyFunction", "Default");
export const $buildChannel = persistAtom<string>("buildChannel", "Stable");
export type PinnedFooterMode = "Off" | "No Writers" | "Full";
export const $pinnedFooterMode = persistAtom<PinnedFooterMode>(
  "pinnedFooterMode",
  _settings["experiment:pinLyricsFooter"] ? "Full" : "Off",
);
export const $customFontEnabled = persistAtom<boolean>("customFontEnabled", false);
export const $customFont = persistAtom<string>("customFont", "");
export type CustomFontSource = "google" | "system";
// Existing custom-font values were installed/system fonts, so preserve that behavior by default.
export const $customFontSource = persistAtom<CustomFontSource>("customFontSource", "system");
// Each source keeps its own last choice, so switching the source brings that one back.
// $customFont stays the font in use, the one everything else reads. A setup from before the
// split seeds the source its font belongs to.
const _legacyCustomFont = typeof _settings.customFont === "string" ? _settings.customFont : "";
const _legacyIsGoogle = isGoogleFont(_legacyCustomFont);
export const $customGoogleFont = persistAtom<string>("customGoogleFont", _legacyIsGoogle ? _legacyCustomFont : "");
export const $customSystemFont = persistAtom<string>("customSystemFont", _legacyIsGoogle ? "" : _legacyCustomFont);
function syncActiveCustomFont() {
  const font = $customFontSource.get() === "google" ? $customGoogleFont.get() : $customSystemFont.get();
  if ($customFont.get() !== font) $customFont.set(font);
}
for (const store of [$customFontSource, $customGoogleFont, $customSystemFont]) store.listen(syncActiveCustomFont);
syncActiveCustomFont();
export const $alwaysShowInFullscreen = persistAtom<string>("alwaysShowInFullscreen", "None");
export const $showVolumeSliderFullscreen = persistAtom<string>("showVolumeSliderFullscreen", "Off");
export const $releaseYearPosition = persistAtom<string>("releaseYearPosition", "Off");
export const $coverArtAnimation = persistAtom<boolean>("coverArtAnimation", true);
// Scatter word-synced lyrics into a floating physics field instead of line layout.
export const $spaceGravityMode = persistAtom<boolean>("spaceGravityMode", false);
export const $memeFormat = persistAtom<string>("memeFormat", "Off");
export const $showScrollToActiveButton = persistAtom<boolean>("showScrollToActiveButton", true);
export const $animateFullscreenClose = persistAtom<boolean>("animateFullscreenClose", false);
export const $enableExperimentalWordSync = persistAtom<boolean>("enableExperimentalWordSync", false);
// What Experimental Word Sync makes of unsynced lyrics: estimated word timing, or line timing only.
export type StaticSyncTarget = "word" | "line";
export const $staticSyncTarget = persistAtom<StaticSyncTarget>("staticSyncTarget", "word");
export const $lyricsSourceOrder = persistAtom<string>(
  "lyricsSourceOrder",
  JSON.stringify(["spicy", "musixmatch", "apple", "spotify", "lrclib", "netease"])
);
export const $disabledLyricsSources = persistAtom<string>(
  "disabledLyricsSources",
  JSON.stringify(["lrclib", "netease"])
);
export const $ignoreMusixmatchWordSync = persistAtom<boolean>("ignoreMusixmatchWordSync", true);
export const $prioritizeAppleMusicQuality = persistAtom<boolean>("prioritizeAppleMusicQuality", true);
export const $musixmatchToken = persistAtom<string>("musixmatchToken", "");
// Reserved for upstream's in-artwork volume controller. This fork keeps its
// own placement selector, so the controller stays disabled.
export const $showVolumeSlider = persistAtom<boolean>("showVolumeSlider", false);
// The album's animated cover, played over the still one when it has one.
export const $motionArtwork = persistAtom<boolean>("motionArtwork", true);
// With Canvas Stage on, what plays when a song has both a Canvas and motion artwork.
export type MotionArtworkPriority = "motion" | "canvas";
export const $motionArtworkPriority = persistAtom<MotionArtworkPriority>("motionArtworkPriority", "motion");
// What plays on the popup's full-window cover: the album's motion artwork, the song's Canvas,
// either with the other as a fallback, or just the still cover.
export type PopupCoverArtwork = "motionFirst" | "canvasFirst" | "motion" | "canvas" | "off";
export const POPUP_COVER_ARTWORK_OPTIONS: readonly PopupCoverArtwork[] = ["motionFirst", "canvasFirst", "motion", "canvas", "off"];
export const POPUP_COVER_ARTWORK_LABELS: Record<PopupCoverArtwork, string> = {
  motionFirst: "Motion Artwork, else Canvas",
  canvasFirst: "Canvas, else Motion Artwork",
  motion: "Motion Artwork Only",
  canvas: "Canvas Only",
  off: "Still Cover",
};
export const $popupCoverArtwork = persistAtom<PopupCoverArtwork>("popupCoverArtwork", "motionFirst");
// With lyrics on in the popup, a song with no lyrics shows the full-window cover instead of the
// notice, and the next song with lyrics brings them back.
export const $popupCoverWhenNoLyrics = persistAtom<boolean>("popupCoverWhenNoLyrics", true);
// The popup shows the album cover in the lyrics' place (with the Popup Player Dock).
export const $popupShowsCover = persistAtom<boolean>("popupShowsCover", false);
// In the popup mini player, show darkened/blurred Canvas or motion artwork behind lyrics instead of Kawarp.
export const $popupLyricsArtworkBg = persistAtom<boolean>("popupLyricsArtworkBg", false);
// Spotify Canvas videos may play on the Canvas Stage; off leaves the stage to motion artwork only.
export const $canvasOnStage = persistAtom<boolean>("canvasOnStage", true);
// Motion artwork may fill the Canvas Stage (while Canvas Stage is on); off keeps it on the NowBar cover.
export const $motionArtworkOnStage = persistAtom<boolean>("motionArtworkOnStage", true);
// Unsynced lyrics scroll through at the song's pace: "basic" follows loudness, "advanced" the voice.
export type StaticAutoScroll = "off" | "basic" | "advanced";
export const $staticAutoScroll = persistAtom<StaticAutoScroll>("staticAutoScroll", "off");
// With the NowBar turned off, it still comes in for songs with a Canvas or motion artwork.
export const $nowBarForMovingArtwork = persistAtom<boolean>("nowBarForMovingArtwork", false);
// lrc.red lyrics synced by its model (lrc:byModel) are used like any other; off skips them.
export const $lrcRedAcceptModelSynced = persistAtom<boolean>("lrcRedAcceptModelSynced", true);
// Playback timing offset in milliseconds (bipolar: negative = earlier, positive = later)
export const $playbackOffset = persistAtom<number>("playbackOffset", 0);
export const $allowHidingSettings = persistAtom<boolean>("allowHidingSettings", false);
export const $hideHidingIcon = persistAtom<boolean>("hideHidingIcon", false);
// The upstream 6.5 settings panel can be enabled without removing this fork's classic layout.
export const $useUpstreamSettingsLayout = persistAtom<boolean>("useUpstreamSettingsLayout", false);
export const $lyricsDbView = persistAtom<"list" | "flow">("lyricsDbView", "flow");
const initialHiddenSettingIds = Array.isArray(_settings.hiddenSettingIds)
  ? _settings.hiddenSettingIds.filter((id): id is string => typeof id === "string" && SETTING_IDS.has(id))
  : [];
export const $hiddenSettingIds = persistAtom<string[]>("hiddenSettingIds", initialHiddenSettingIds);
// Clicking a line seeks this much earlier, so Spotify's ~300ms fade-in on seek
// doesn't swallow the start of the line.
export const $seekFadeCompensation = persistAtom<boolean>("seekFadeCompensation", true);
// Start auto-scrolling to a line this many ms before it becomes active.
export const $scrollLeadEnabled = persistAtom<boolean>("scrollLeadEnabled", false);
export const $scrollLeadMs = persistAtom<number>("scrollLeadMs", 250);
// Spring-driven auto-scroll instead of the browser's native smooth scroll.
export const $smoothScrolling = persistAtom<boolean>("smoothScrolling", false);
export const $calmBloomScroll = persistAtom<boolean>("calmBloomScroll", false);
export type ScrollMotionBlurMode = "smooth" | "directional";
export const $scrollMotionBlur = persistAtom<boolean>("scrollMotionBlur", true);
export const $scrollMotionBlurMode = persistAtom<ScrollMotionBlurMode>("scrollMotionBlurMode", "smooth");
// Frame rate cap for everything that redraws every frame (lyrics animation,
// animated background, smooth-scroll glide). On high refresh rate displays every
// extra frame is another repaint of the whole page, so this bounds the per-second
// work. Off by default, which draws on every display refresh as before; the
// slider value only applies once the cap is turned on.
export const $animationFpsCapEnabled = persistAtom<boolean>("animationFpsCapEnabled", false);
export const $animationFpsCap = persistAtom<number>("animationFpsCap", 60);

// Version atom — NOT persisted, set once at startup
export const $spicyLyricsVersion = atom<string>(
  (window as any)._spicy_lyrics_metadata?.LoadedVersion ?? ProjectVersion
);

// Runtime (ephemeral) atoms
export const $currentLyricsType = atom<string>("None");
export const $lyricsContainerExists = atom<boolean>(false);
// Keeps a mounted lyrics page idle while the NPV card body is collapsed.
// This is runtime-only: a new page always resumes rendering when it opens.
export const $lyricsRendererPaused = atom<boolean>(false);
export const $currentlyFetching = atom<boolean>(false);
export const $currentLyricsData = atom<string>("");
