import { createTooltip } from "../../utils/tooltip.ts";
import fetchLyrics, { HoldsTemporaryUpload, ShowQueueLoader } from "../../utils/Lyrics/fetchLyrics.ts";
import { ClearLyricsLoader } from "../../utils/Lyrics/LyricsLoader.ts";
import { LyricsQueueRetry } from "../../utils/Lyrics/LyricsQueueRetry.ts";
import { SkeletonMarkup } from "../../utils/Lyrics/LyricsSkeleton.ts";
import { $forceCompactMode, $romanization } from "../../utils/uiState.ts";
import { DestroyAllLyricsContainers } from "../../utils/Lyrics/Applyer/CreateLyricsContainer.ts";
import ApplyLyrics, {
  ApplyLyricsIfCurrent,
  cleanupApplyLyricsAbortController,
  InvalidatePendingLyricsApplication,
  ShouldReapplyRenderedLyricsForSpaceGravity,
  UpdateRenderedRomanization,
} from "../../utils/Lyrics/Global/Applyer.ts";
import { UpdateRenderedSpaceGravity } from "../../utils/Lyrics/Applyer/Synced/Syllable.ts";
import {
  addLinesEvListener,
  isRomanized,
  removeLinesEvListener,
  SetLyricsRendererWindow,
  setRomanizedStatus,
} from "../../utils/Lyrics/lyrics.ts";
import {
  CleanupScrollEvents,
  InitializeScrollEvents,
  ResetLastLine,
  ScrollToCurrentActiveLine,
  UpdateScrollToActiveButton,
} from "../../utils/Scrolling/ScrollToActiveLine.ts";
import {
  ClearScrollSimplebar,
  ScrollSimplebar,
} from "../../utils/Scrolling/Simplebar/ScrollSimplebar.ts";
import { toCssFontFamily } from "../../utils/cssFontFamily.ts";
import { SyncCustomFontSize } from "../../utils/customFontSize.ts";
import ApplyDynamicBackground, { KawarpMap, PAGE_BACKGROUND_KEY } from "../DynamicBG/dynamicBackground.ts";
import {
  isBloomRenderer,
  isLyricVideoRenderer,
  $creditsFollowLastLine,
  $currentLyricsData,
  $customFont,
  $customFontEnabled,
  $enableExperimentalWordSync,
  $staticSyncTarget,
  $duetLinePadding,
  $lineHoverBackground,
  $memeFormat,
  $lyricsContainerExists,
  $lyricsRendererPaused,
  $lyricsSize,
  $minimalLyricsMode,
  $pinnedFooterMode,
  $rightAlignLyrics,
  $centerLyrics,
  $showScrollToActiveButton,
  $romanizationDisplay,
  $showVolumeSlider,
  $simpleLyricsMode,
  $lyricsCacheAction,
  $showLyricsCacheActionButton,
  $spaceGravityMode,
  $rendererVisualStyle,
  $syllableMerge,
  $syllablePace,
  $ttmlMakerMode,
  $viewControlsPosition,
  $popupShowsCover,
} from "../../utils/stores.ts";
import Global from "../Global/Global.ts";
import Session from "../Global/Session.ts";
import { SpotifyPlayer } from "../Global/SpotifyPlayer.ts";
import { Icons, KnockoutDisc } from "../Styling/Icons.ts";
import {
  DisableCompactMode,
  EnableCompactMode,
  IsCompactMode,
} from "../Utils/CompactMode.ts";
import Fullscreen, {
  EnterSpicyLyricsFullscreen,
  ExitFullscreenElement,
  IsFullscreenClosing,
} from "../Utils/Fullscreen.ts";
import {
  NowBarObj,
  NowBar_SwapSides,
  Session_NowBar_SetSide,
  Session_OpenNowBar,
  ToggleNowBar,
  OpenNowBar,
} from "../Utils/NowBar.ts";
import TransferElement from "../Utils/TransferElement.ts";
import { SeatRomanizationToggle, SyncViewSwitch } from "../Utils/QueueView.ts";
import { IsPIP, _IsPIP_after, ClosePopupLyrics } from "../Utils/PopupLyrics.ts";
import { WatchDockCredits } from "../../utils/Lyrics/Applyer/Credits/DockCredits.ts";
import { IsExternalCinemaLyrics, CloseExternalCinemaLyrics } from "../Utils/ExternalCinemaLyrics.ts";
import { NPVCardOwnsPage, DeRenderNPVCard } from "../Utils/NPVLyrics.ts";
import { CleanUpIsByCommunity } from "../../utils/Lyrics/Applyer/Credits/ApplyIsByCommunity.tsx";
import { CleanUpLoadStats } from "../../utils/Lyrics/Applyer/Credits/LoadStats.ts";
import { OpenLyricsDBPanel } from "../../utils/openLyricsDBPanel.tsx";
import { openSettingsPanel } from "../../utils/settings.ts";
import Logger from "../../utils/Logger.ts";
import { setStockPlaybarPage } from "../../utils/themeMatcher.ts";
import {
  ApplyExperimentClasses,
  isExperimentEnabled,
  onExperimentChange,
  onExperimentDefinitionChange,
} from "../../utils/experiments.ts";
import {
  lyricsSizeChanged,
  romanizedRowsToggled,
  syncPinnedFooterLV,
  triggerRemeasureLV,
} from "../../utils/Lyrics/LyricsVirtualizer.ts";
import { $animatorPreset } from "../../utils/Lyrics/Animator/Tuning.ts";
import {
  getLyricsCacheActionLabel,
  normalizeLyricsCacheAction,
  RunLyricsCacheAction,
} from "../../utils/LyricsCacheTools.ts";

const pageLogger = new Logger("Page View");
const controlsLogger = new Logger("View Controls");

function applyAnimatorPreset(element: HTMLElement): void {
  element.dataset.animatorPreset = $animatorPreset.get();
}

function applyPinnedFooterMode(element: HTMLElement): void {
  const mode = $pinnedFooterMode.get();
  element.classList.toggle("PinnedFooterMode_NoWriters", mode === "No Writers");
  element.classList.toggle("PinnedFooterMode_Full", mode === "Full");
  SyncPinnedFooterRoom(element);
}

// While the pinned footer holds credits at the bottom of the lyrics, the lyrics container says
// so (HasPinnedCredits) with the footer's height, so what else sits there (Up Next, NextUp.ts)
// rises above it instead of covering it.
let pinnedFooterObserver: ResizeObserver | null = null;

function SyncPinnedFooterRoom(page: HTMLElement | null | undefined = PageContainer): void {
  const container = page?.querySelector<HTMLElement>(".LyricsContainer");
  const layer = container?.querySelector<HTMLElement>(":scope > .LyricsPinnedFooter");
  if (!container) return;
  const height = layer && layer.childElementCount > 0 ? layer.offsetHeight : 0;
  const pinned =
    height > 0 &&
    !!page?.matches(":is(.PinnedFooterMode_NoWriters, .PinnedFooterMode_Full):not(.SpaceGravityMode, .CardMode)");
  container.classList.toggle("HasPinnedCredits", pinned);
  if (pinned) container.style.setProperty("--SL-PinnedCreditsHeight", `${Math.ceil(height)}px`);
  else container.style.removeProperty("--SL-PinnedCreditsHeight");
}

function ObservePinnedFooter(page: HTMLElement): void {
  pinnedFooterObserver?.disconnect();
  const layer = page.querySelector<HTMLElement>(".LyricsContainer > .LyricsPinnedFooter");
  if (!layer) return;
  pinnedFooterObserver = new ResizeObserver(() => SyncPinnedFooterRoom(page));
  pinnedFooterObserver.observe(layer);
}

interface TippyInstance {
  destroy: () => void;
  [key: string]: any;
}

export const Tooltips: {
  Close: TippyInstance | null;
  CompactModeToggle: TippyInstance | null;
  RomanizationToggle: TippyInstance | null;
  NowBarToggle: TippyInstance | null;
  FullscreenToggle: TippyInstance | null;
  CinemaView: TippyInstance | null;
  NowBarSideToggle: TippyInstance | null;
  LyricsManager: TippyInstance | null;
  Settings: TippyInstance | null;
  CacheAction: TippyInstance | null;
} = {
  Close: null,
  CompactModeToggle: null,
  RomanizationToggle: null,
  NowBarToggle: null,
  FullscreenToggle: null,
  CinemaView: null,
  NowBarSideToggle: null,
  LyricsManager: null,
  Settings: null,
  CacheAction: null,
};

let cacheActionRunning = false;

const PageView = {
  Open: OpenPage,
  Destroy: DestroyPage,
  AppendViewControls,
  IsOpened: false,
  IsTippyCapable: true,
};

export const GetPageRoot = () =>
  // Keep animated lyrics outside Spotify's observed scrollbar viewport.
  document.querySelector<HTMLElement>(":is(.Root__main-view, :where(#main-view)) .main-view-container:has([data-overlayscrollbars-viewport])") ??
  document.querySelector<HTMLElement>(
    ":is(.Root__main-view, :where(#main-view)) .main-view-container div[data-overlayscrollbars-viewport]"
  ) ??
  (() => {
    const child = document.querySelector<HTMLElement>(
      ":is(.Root__main-view, :where(#main-view)) .main-view-container .main-view-container__scroll-node-child"
    );
    return child?.parentElement as HTMLElement | null;
  })() ??
  document.querySelector<HTMLElement>(
    ":is(.Root__main-view, :where(#main-view)) .main-view-container .os-host"
  ) ??
  document.querySelector<HTMLElement>(
    ":is(.Root__main-view, :where(#main-view)) .main-view-container .uGZUPBPcDpzSYqKcQT8r > div"
  );

let PageMountObserver: MutationObserver | null = null;

function cancelPendingPageMount() {
  PageMountObserver?.disconnect();
  PageMountObserver = null;
}

let PageResizeListener: ResizeObserver | null = null;
// Scrolls the title and artists when they are wider than the player.
export let PageContainer: HTMLElement | null = null;
export let IsCardMode = false;

$animatorPreset.listen(() => {
  if (!PageContainer) return;
  applyAnimatorPreset(PageContainer);
  triggerRemeasureLV();
});

function applyCustomFontSetting(fontFamily: string, targetDocument: Document = PageContainer?.ownerDocument ?? document) {
  const cssFontFamily = toCssFontFamily(fontFamily);
  if ($customFontEnabled.get() && cssFontFamily) {
    targetDocument.documentElement.style.setProperty("--spicy-custom-font", cssFontFamily);
  } else {
    targetDocument.documentElement.style.removeProperty("--spicy-custom-font");
  }
  SyncCustomFontSize(targetDocument);
  const page = PageContainer;
  if (page?.ownerDocument === targetDocument) {
    targetDocument.defaultView?.requestAnimationFrame(() => {
      if (PageContainer === page && page.isConnected) triggerRemeasureLV();
    });
  }
}

async function OpenPage(
  AppendTo: HTMLElement | undefined = undefined,
  options?: { cardMode?: boolean }
) {

  // A request for the main lyrics page takes ownership from the detached Cinema
  // window. Opening Cinema passes an element from its own document, so it does
  // not trip this handoff.
  if (IsExternalCinemaLyrics && (AppendTo === undefined || AppendTo.ownerDocument === document)) {
    await CloseExternalCinemaLyrics();
  }

  if (_IsPIP_after) {
    await ClosePopupLyrics();
    // After closing, open again with the same arguments
    return OpenPage(AppendTo, options);
  }

  if (!options?.cardMode && NPVCardOwnsPage()) {
    // The NPV card holds the global page; hand it over to the real requester.
    await DeRenderNPVCard();
    return OpenPage(AppendTo, options);
  }

  cancelPendingPageMount();
  if (PageView.IsOpened) return;

  // The main-view page belongs to the /SpicyLyrics route. The awaits above can
  // outlast a quick navigate-away; opening now would strand the page on
  // whatever route the user moved to, with nothing left to destroy it.
  if (
    AppendTo === undefined &&
    !options?.cardMode &&
    Spicetify.Platform?.History?.location?.pathname !== "/SpicyLyrics"
  ) {
    return;
  }

  const pageRoot = AppendTo ?? GetPageRoot();
  if (!pageRoot) {
    pageLogger.warn("Cannot open page: main view is unavailable");
    if (AppendTo === undefined && !options?.cardMode) {
      PageMountObserver = new MutationObserver(() => {
        if (Spicetify.Platform.History.location.pathname !== "/SpicyLyrics") {
          cancelPendingPageMount();
          return;
        }
        if (!GetPageRoot()) return;
        cancelPendingPageMount();
        void OpenPage();
      });
      PageMountObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
    return;
  }

  IsCardMode = !!options?.cardMode;
  /* if (!HoverMode) {
        PageView.IsTippyCapable = false;
    } */
  const targetDocument = AppendTo?.ownerDocument ?? document;
  const elem = targetDocument.createElement("div");
  elem.id = "SpicyLyricsPage";
  // Spotify's OverlayScrollbars (main view, NPV panel) ignores mutations inside
  // this marker. Without it, every per-frame word style write made it re-measure
  // its viewport, forcing an extra style + layout pass mid-frame. The page's size
  // never depends on its content, so there is nothing for it to pick up.
  elem.setAttribute("data-scroll-size-contained", "");

  elem.classList.add("SpicyRenderer");

  if (IsCardMode) {
    elem.classList.add("CardMode");
  }

  /* if (HoverMode) {
        elem.classList.add("TippyMode");
    } */
  //const extractedColors = ((await Spicetify.colorExtractor(SpotifyPlayer.GetUri() ?? "spotify:track:31CsSZ9KlQmEu0JvWSkM3j")) as any) ?? { VIBRANT_NON_ALARMING: "#999999" };
  //const vibrantNonAlarmingColor = extractedColors?.VIBRANT_NON_ALARMING ?? "#999999";
  elem.innerHTML = `
        <div class="ContentBox">
            <div class="NowBar">
                <div class="CenteredView">
                    <div class="Header">
                        <div class="MediaBox">
                            <div class="MediaContent"></div>
                            <div class="MediaImageContainer">
                              <div class="fi_FromImage ib_ImageBox"></div>
                              <div class="ti_ToImage ib_ImageBox"></div>
                            </div>
                        </div>
                        <div class="Metadata">
                            <div class="SongName">
                                <span></span>
                            </div>
                            <div class="Artists">
                                <span></span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="LyricsContainer">
                <div class="loaderContainer" aria-hidden="true">
                    <div id="DotLoader" aria-hidden="true"></div>
                    <p class="loaderMessage" role="status" aria-live="polite" hidden></p>
                </div>
                ${SkeletonMarkup}
                <div class="LyricsContent ScrollbarScrollable"></div>
                <div class="LyricsPinnedFooter"></div>
                <button id="ScrollToActiveLyric" class="ScrollToActiveLyric" type="button" aria-label="Scroll to active lyric">
                    <svg class="NoFill" xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </button>
            </div>
            <div class="ViewControls"></div>
        </div>
    `;

  if ($viewControlsPosition.get() === "Top") {
    elem.classList.add("ViewControlsPosition_Top")
  } else if ($viewControlsPosition.get() === "Bottom") {
    elem.classList.add("ViewControlsPosition_Bottom")
  }

  /* 
        <div class="SongMoreInfo">
            <div class="Content">
                <div class="SongMetadata">
                    <img src="" class="SongArtwork">
                    <div class="SongMetadataTextContent">
                        <p class="SongName">
                            <span></span>
                        </p>
                        <p class="ArtistsNames">
                            <span></span>
                        </p>
                    </div>
                </div>
                <div class="SongAnnotation">
                    <div class="BackgroundVisualizer">    
                        <p class="Annotation">
                            <span></span>
                        </p>
                    </div>
                </div>
            </div>
        </div>
    */

  
  applyAnimatorPreset(elem);
  PageContainer = elem;

  elem.style.setProperty("--SL-LyricsScale", String($lyricsSize.get() / 100));

  if (!$customFontEnabled.get()) {
    elem.classList.add("UseSpicyFont");
  }
  applyCustomFontSetting($customFont.get(), targetDocument);

  elem.classList.toggle("GibberishLyricsMode", $memeFormat.get() === "Gibberish");

  // Bloom, or Simple Lyrics Mode with its Refreshed look (isBloomRenderer).
  elem.classList.toggle("BloomRenderer", isBloomRenderer());
  elem.classList.toggle("LyricVideoRenderer", isLyricVideoRenderer());

  if ($minimalLyricsMode.get()) {
    elem.classList.add("MinimalLyricsMode");
  }

  if (!$lineHoverBackground.get()) {
    elem.classList.add("NoLineHoverBackground");
  }

  if ($duetLinePadding.get()) {
    elem.classList.add("DuetLinePadding");
  }

  // Opens the romanization rows under each line (Mixed.css).
  if (isRomanized) {
    elem.classList.add("RomanizedRowsShown");
  }

  if ($creditsFollowLastLine.get()) {
    elem.classList.add("CreditsFollowLastLine");
  }
  elem.classList.toggle("CenterLyrics", $centerLyrics.get());

  // Gates the raised .PlaybackControls / tightened .Heart offsets that make room for
  // the volume band — without it, turning the setting off would leave a gap.
  if ($showVolumeSlider.get()) {
    elem.classList.add("ShowVolumeSlider");
  }

  ApplyExperimentClasses(elem);
  applyPinnedFooterMode(elem);
  ObservePinnedFooter(elem);
  WatchDockCredits(elem);

  const contentBox = elem.querySelector<HTMLElement>(
    ".ContentBox"
  );
  // Card mode stays transparent — the NPV's own dynamic background shows through.
  if (contentBox && !IsCardMode) {
    try {
      ApplyDynamicBackground(contentBox, PAGE_BACKGROUND_KEY);
    } catch (err) {
      pageLogger.error("Error applying dynamic background", err);
    }
  }

  pageRoot.appendChild(elem);

  addLinesEvListener();
  SetLyricsRendererWindow(targetDocument.defaultView);

  elem.querySelector<HTMLButtonElement>("#ScrollToActiveLyric")?.addEventListener("click", () => {
    ScrollToCurrentActiveLine();
  });

  {
    const currentUri = Spicetify?.Player?.data?.item?.uri;
    if (currentUri) {
      // If a 503 retry loop is already running for this track, re-show the
      // queue loader right away so reopening the page / swapping views restores
      // the queued state with no flash of empty content.
      if (LyricsQueueRetry.IsRetryingFor(currentUri)) {
        ShowQueueLoader();
      }
      fetchLyrics(currentUri).then((lyrics) => ApplyLyricsIfCurrent(currentUri, lyrics));
    }
  }

  if (!IsCardMode) {
    Session_OpenNowBar();

    /* const ArtworkButton = document.querySelector<HTMLElement>("#SpicyLyricsPage .ContentBox .NowBar .Header .Artwork");

      ArtworkButton.addEventListener("click", () => {
          NowBar_SwapSides();
      }) */

    Session_NowBar_SetSide();

    AppendViewControls();

    DisableCompactMode();
  } else if (IsCompactMode()) {
    // A previous PiP/fullscreen open left the module flag set; the card page
    // never enables compact mode, and a stale flag makes ScrollToActiveLine
    // pin the active line to the top instead of centering it.
    DisableCompactMode();
  }

  PageResizeListener = new ResizeObserver(() => {
    if (!Fullscreen.IsOpen || !Fullscreen.CinemaViewOpen) return;
    Compactify(elem);
  });

  PageResizeListener.observe(elem);

  if (AppendTo === undefined) {
    const legacyPage = document.querySelector<HTMLElement>(
      ":is(.Root__main-view, :where(#main-view)) .main-view-container .os-host"
    );
    if (legacyPage) {
      legacyPage.style.containerType = "inline-size";
    }
  }

  // UpdateSongMoreInfo()

  $lyricsContainerExists.set(true);
  $lyricsRendererPaused.set(false);
  PageView.IsOpened = true;
  setStockPlaybarPage(elem);

  if (IsPIP) {
    elem?.classList.add("ForcedCompactMode");
    OpenNowBar(true);
    EnableCompactMode();
  }

  applyAnimatorPreset(elem);
  PageContainer = elem;

  const contentType = SpotifyPlayer.GetContentType();
  if (contentType === "episode") {
    elem?.classList.add("episode-content-type");
  } else {
    elem?.classList.remove("episode-content-type");
  }

  Global.Event.evoke("page:open", { cardMode: IsCardMode });
}

/* Global.Event.listen("playback:songchange", () => {
    if (!PageView.IsOpened) return;
    UpdateSongMoreInfo();
}) */

export const isSizeReadyToBeCompacted = () =>
  (PageContainer?.ownerDocument.defaultView ?? window).matchMedia("(max-width: 70.812rem)").matches;

export function Compactify(Element: HTMLElement | undefined = undefined) {
  if (!Fullscreen.IsOpen) return;
  const elem = Element ?? PageContainer;
  if (!elem) return;
  // The popup is always in its own compact mode (ForcedCompactMode, set on open). Measured
  // against its own small window it would also pass for a narrow main window, and the full-page
  // compact sizes (huge lyrics, the title over them) would land on the Popup Player Dock.
  if (IsPIP) {
    elem.classList.remove("CompactifyEnabledCompactMode");
    return;
  }
  if (isSizeReadyToBeCompacted()) {
    elem.classList.add("CompactifyEnabledCompactMode");
    EnableCompactMode();
  } else {
    if (!elem.classList.contains("CompactifyEnabledCompactMode")) return;
    elem.classList.remove("CompactifyEnabledCompactMode");
    if (elem.classList.contains("ForcedCompactMode")) return;
    DisableCompactMode();
  }
}

// Deliberately synchronous (async only so callers can keep awaiting it): an
// await in here let an Open, a second Destroy, or a Fullscreen close tail run
// against a half torn-down page.
async function DestroyPage() {
  cancelPendingPageMount();
  if (!PageView.IsOpened) return;
  pageLogger.debug("Destroying page");
  PageView.IsOpened = false;

  // Return the persistent renderer loop before an auxiliary page window closes.
  SetLyricsRendererWindow(window);
  InvalidatePendingLyricsApplication();
  ClearLyricsLoader();
  cleanupApplyLyricsAbortController();

  // Skip the exit animation — the page is going away — and cancel any animated
  // close already playing, so it can't re-insert this page afterwards.
  Fullscreen.CloseImmediately();

  KawarpMap.get(PAGE_BACKGROUND_KEY)?.dispose();
  KawarpMap.delete(PAGE_BACKGROUND_KEY);
  ResetLastLine();
  CleanupScrollEvents();
  PageResizeListener?.disconnect(); // Disconnect the observer
  PageResizeListener = null;
  pinnedFooterObserver?.disconnect();
  pinnedFooterObserver = null;
  $lyricsContainerExists.set(false);
  $lyricsRendererPaused.set(false);
  DestroyAllLyricsContainers();
  CleanUpIsByCommunity();
  CleanUpLoadStats();

  const legacyPage = document.querySelector<HTMLElement>(
    ":is(.Root__main-view, :where(#main-view)) .main-view-container .os-host"
  );
  if (legacyPage) {
    legacyPage.style.containerType = "";
  }

  // Let integrations which are mounted inside the page preserve their live media
  // while this view hands off to a replacement (for example NPV -> full page).
  Global.Event.evoke("page:will-destroy", PageContainer);
  PageContainer?.remove();
  setStockPlaybarPage(null);
  removeLinesEvListener();
  (Object.keys(Tooltips) as (keyof typeof Tooltips)[]).forEach((key) => {
    Tooltips[key]?.destroy();
    Tooltips[key] = null;
  });
  ClearScrollSimplebar();
  IsCardMode = false;
  Global.Event.evoke("page:destroy", null);
  PageView.IsTippyCapable = true;
  PageContainer = null;
}

export let LyricsApplied = false;

Global.Event.listen("lyrics:not-apply", () => {
  CleanupScrollEvents();
  LyricsApplied = false;
  CleanUpIsByCommunity();
  CleanUpLoadStats();
});

Global.Event.listen("lyrics:apply", ({ Type }: { Type: string }) => {
  CleanupScrollEvents();

  if (!Type) return;
  if (Type === "Static") {
    // Unsynced lyrics only need to know about hand scrolls, so auto-scroll can let go.
    if (ScrollSimplebar) InitializeScrollEvents(ScrollSimplebar);
    return;
  }
  if (ScrollSimplebar) {
    InitializeScrollEvents(ScrollSimplebar);
    //QueueForceScroll(); // Queue a force scroll instead of directly calling with true
    LyricsApplied = true;
  }

  setTimeout(() => triggerRemeasureLV(), 1000);
  setTimeout(() => triggerRemeasureLV(), 1500);
});

// Player Below the Cover stacks the view controls in a column beside the cover
// (PlayerBelowCover.css), where a tooltip above or below a button would sit on its
// neighbour. There they open sideways, toward the lyrics. Decided on each show, since
// the layout comes and goes with the experiment, compact mode and Canvas Stage.
function ViewControlTooltipProps(): Record<string, unknown> {
  const base = (Spicetify.TippyProps ?? {}) as Record<string, unknown> & {
    placement?: string;
    onShow?: (instance: any) => unknown;
  };
  return {
    ...base,
    onShow(instance: any) {
      const page = PageContainer;
      // Seated in the Lyrics / Queue switch (QueueView.ts), a toggle is in a row, not the column.
      const column =
        !!page &&
        !instance.reference?.closest?.(".ViewSwitch") &&
        page.classList.contains("Fullscreen") &&
        page.classList.contains("Exp_PlayerBelowCover") &&
        !page.classList.contains("CanvasImmersive") &&
        !page.classList.contains("CompactMode") &&
        !page.classList.contains("ForcedCompactMode");
      const placement = column
        ? page.classList.contains("NowBarSide__Right")
          ? "left"
          : "right"
        : (base.placement ?? "top");
      if (instance.props?.placement !== placement) instance.setProps({ placement });
      return base.onShow?.(instance);
    },
  };
}

// A toggle whose click swaps its own glyph gets that glyph eased in (SL_IconSwapIn, default.css).
// The controls are rebuilt whole, and one click can rebuild them more than once, so the swap is
// armed by the click and carried across rebuilds: the first starts the animation, a later one
// picks it up where it had got to instead of starting it over.
// A grouped toggle keeps its glyph, so its disc fills in or clears instead (SL_ToggleSwap).
const ICON_SWAP_MS = 200;
const TOGGLE_SWAP_MS = 320;
const ICON_SWAP_ARM_MS = 3000;
let IconSwap: { id: string; armedAt: number; startedAt: number | null } | null = null;

function ArmIconSwap(id: string) {
  IconSwap = { id, armedAt: performance.now(), startedAt: null };
}

// A grouped toggle answers the click itself: its disc starts filling or clearing at once, and the
// rebuild that follows picks the motion up where it has got to (ApplyIconSwap).
function PressToggle(button: Element) {
  if (!button.classList.contains("ViewToggle")) return;
  const now = performance.now();
  // A button rebuilt after an earlier flip still carries that replay; this flip is a transition.
  // The style has to settle without the replay first, or the flip lands in the same style change
  // and the disc snaps instead of transitioning.
  if (button.classList.contains("SL_ToggleSwap")) {
    button.classList.remove("SL_ToggleSwap");
    (button as HTMLElement).style.removeProperty("--ToggleSwapDelay");
    void getComputedStyle(button.querySelector(".SL_KnockoutDisc") ?? button).opacity;
  }
  button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
  IconSwap = { id: button.id, armedAt: now, startedAt: now };
}

function ApplyIconSwap(controls: HTMLElement) {
  if (!IconSwap) return;
  const now = performance.now();
  const button = controls.querySelector<HTMLElement>(`#${IconSwap.id}`);
  const isToggle = button?.classList.contains("ViewToggle") ?? false;
  const elapsed = IconSwap.startedAt === null ? 0 : now - IconSwap.startedAt;
  if (
    elapsed >= (isToggle ? TOGGLE_SWAP_MS : ICON_SWAP_MS) ||
    now - IconSwap.armedAt > ICON_SWAP_ARM_MS
  ) {
    IconSwap = null;
    return;
  }
  if (isToggle && button) {
    IconSwap.startedAt ??= now;
    button.classList.add("SL_ToggleSwap");
    if (elapsed > 0) button.style.setProperty("--ToggleSwapDelay", `-${Math.round(elapsed)}ms`);
    return;
  }
  const svg = button?.querySelector<SVGElement>("svg");
  if (!svg) return;
  IconSwap.startedAt ??= now;
  svg.classList.add("SL_IconSwapIn");
  if (elapsed > 0) svg.style.animationDelay = `-${Math.round(elapsed)}ms`;
}

// Which markup the controls were last built with, so a remote override that flips the grouped
// layout without touching the stored value still gets them rebuilt.
let RenderedGroupedControls: boolean | null = null;

function AppendViewControls(ReAppend: boolean = false) {
  if (IsCardMode) return;
  if (!PageContainer) return;
  controlsLogger.debug("Append view controls");
  // The Lyrics / Queue switch lives in its own corner but comes and goes with the same views.
  SyncViewSwitch();
  const elem = PageContainer.querySelector<HTMLElement>(
    ".ContentBox .ViewControls"
  );
  if (!elem) return;

  // Safely destroy existing tooltips first
  Object.keys(Tooltips).forEach((key) => {
    const tippy = Tooltips[key as keyof typeof Tooltips];
    if (tippy?.destroy && typeof tippy.destroy === "function") {
      tippy.destroy();
      Tooltips[key as keyof typeof Tooltips] = null;
    }
  });

  if (ReAppend) elem.innerHTML = "";
  const isNoLyrics =
    $currentLyricsData.get() === `NO_LYRICS:${SpotifyPlayer.GetUri()}`;
  const isTTMLMakerMode = $ttmlMakerMode.get();
  const cacheAction = normalizeLyricsCacheAction($lyricsCacheAction.get());
  const showCacheActionButton = $showLyricsCacheActionButton.get() && !IsPIP;
  const grouped = isExperimentEnabled("groupedViewControls");
  RenderedGroupedControls = grouped;
  // Grouped, a toggle keeps one glyph and shows its state as a filled disc; otherwise the glyph
  // itself changes with the state.
  const toggle = (id: string, pressed: boolean, groupedIcon: string, legacyIcon: string) =>
    grouped
      ? `<button id="${id}" class="ViewControl ViewToggle" aria-pressed="${pressed}">${groupedIcon}${KnockoutDisc(groupedIcon, `SL_Knockout_${id}`)}</button>`
      : `<button id="${id}" class="ViewControl">${legacyIcon}</button>`;
  elem.innerHTML = `
        ${
          Fullscreen.IsOpen || Fullscreen.CinemaViewOpen
            ? ""
            : IsPIP ? "" : `<button id="CinemaView" class="ViewControl">${Icons.CinemaView}</button>`
        }
        ${
          Fullscreen.IsOpen || Fullscreen.CinemaViewOpen || NowBarObj.Open
            ? IsPIP ? "" : toggle(
                "CompactModeToggle",
                IsCompactMode(),
                Icons.EnableCompactModeIcon,
                IsCompactMode()
                  ? Icons.DisableCompactModeIcon
                  : Icons.EnableCompactModeIcon
              )
            : ""
        }
        ${
          // Popup only, with the dock (whose layout the cover needs): lyrics or the album cover.
          IsPIP && isExperimentEnabled("popupDock")
            ? toggle("PopupLyricsToggle", !$popupShowsCover.get(), Icons.Lyrics, Icons.Lyrics)
            : ""
        }
        ${toggle(
          "RomanizationToggle",
          isRomanized,
          Icons.EnableRomanization,
          isRomanized ? Icons.DisableRomanization : Icons.EnableRomanization
        )}
        ${
          !Fullscreen.IsOpen &&
          !Fullscreen.CinemaViewOpen
            ? IsPIP ? "" : toggle(
                "NowBarToggle",
                PageContainer.classList.contains("NowBarStatus__Open"),
                Icons.NowBar,
                Icons.NowBar
              )
            : ""
        }
        ${
          NowBarObj.Open
            ? IsPIP ? "" : `<button id="NowBarSideToggle" class="ViewControl">${Icons.NowBarSideSwap}</button>`
            : ""
        }
        ${
          Fullscreen.IsOpen
            ? (IsPIP ? "" : toggle(
                "FullscreenToggle",
                !Fullscreen.CinemaViewOpen,
                Icons.Fullscreen,
                Fullscreen.CinemaViewOpen
                  ? Icons.Fullscreen
                  : Icons.CloseFullscreen
              ))
            : ""
        }
        ${
          isTTMLMakerMode && !IsPIP
            ? `<button id="LyricsManager" class="ViewControl">${Icons.LoadTTML}</button>`
            : ""
        }
        ${
          showCacheActionButton
            ? `<button id="CacheAction" class="ViewControl" ${
                cacheActionRunning ? "disabled aria-busy=\"true\"" : ""
              }>${Icons.ClearCache}</button>`
            : ""
        }
        <button id="SettingsToggle" class="ViewControl">${Icons.Settings}</button>
        <button id="Close" class="ViewControl">${Icons.Close}</button>
    `;
  ApplyIconSwap(elem);

  let targetElem: HTMLElement | null = elem;
  if (Fullscreen.IsOpen) {
    const mediaContent = PageContainer?.querySelector<HTMLElement>(
      ".ContentBox .NowBar .Header .MediaBox .MediaContent"
    );
    if (mediaContent) {
      TransferElement(elem, mediaContent);
      const viewControls =
        mediaContent.querySelector<HTMLElement>(".ViewControls");
      if (viewControls) {
        targetElem = viewControls;
      }
    }
  } else {
    const contentBox = PageContainer?.querySelector<HTMLElement>(".ContentBox");
    if (
      PageContainer?.querySelector<HTMLElement>(
        ".ContentBox .NowBar .Header .ViewControls"
      ) &&
      contentBox
    ) {
      TransferElement(elem, contentBox);
    }
  }

  if (targetElem) {
    SetupTippy(targetElem);
  }
  // Wired up, the romanization toggle moves into the Lyrics / Queue switch where there is one.
  SeatRomanizationToggle();

  function SetupTippy(elem: HTMLElement) {
    // PiP cannot host Spotify Tippy instances, but Cinema can use its own document.
    const tippyProps = (target: HTMLElement) => ({
      ...ViewControlTooltipProps(),
      ...(target.ownerDocument === document
        ? {}
        : { appendTo: () => target.ownerDocument.body }),
    });

    const closeButton = elem.querySelector("#Close");
    if (closeButton) {
      closeButton.addEventListener("click", async () => {
        if (IsPIP) {
          await ClosePopupLyrics();
          globalThis.focus();
          return;
        }
        if (IsExternalCinemaLyrics) {
          await CloseExternalCinemaLyrics();
          globalThis.focus();
          return;
        }

        if ((Fullscreen.IsOpen || IsFullscreenClosing()) && !(await Fullscreen.Close())) return;
        Session.GoBackFrom("/SpicyLyrics");
      });
      try {
        if (!IsPIP) {
          Tooltips.Close = createTooltip(closeButton, {
            ...tippyProps(closeButton),
            content: `Close Page`,
          });
        }
      } catch (err) {
        controlsLogger.warn("Failed to setup Close tooltip", err);
      }
    }

    const compactModeToggle = elem.querySelector("#CompactModeToggle");
    if (compactModeToggle) {
      try {
        if (!IsPIP) {
          Tooltips.CompactModeToggle = createTooltip(compactModeToggle, {
            ...tippyProps(compactModeToggle),
            content: `${
              IsCompactMode() ? "Disable Compact Mode" : "Enable Compact Mode"
            }`,
          });
        }
        compactModeToggle.addEventListener("click", () => {
          if (grouped) PressToggle(compactModeToggle);
          else ArmIconSwap("CompactModeToggle");
          // Use PageContainer instead of document.querySelector
          const SpicyLyricsPage = PageContainer;
          if (Fullscreen.IsOpen || Fullscreen.CinemaViewOpen) {
            if (IsCompactMode()) {
              SpicyLyricsPage?.classList.remove("ForcedCompactMode");
              DisableCompactMode();
              $forceCompactMode.set(false);
            } else {
              SpicyLyricsPage?.classList.add("ForcedCompactMode");
              EnableCompactMode();
              $forceCompactMode.set(true);
            }

            setTimeout(() => {
              AppendViewControls(true);
            }, 65);
            return;
          }

          if (IsCompactMode()) {
            DisableCompactMode();
          } else {
            EnableCompactMode();
          }

          setTimeout(() => {
            AppendViewControls(true);
          }, 65);
        });
      } catch (err) {
        controlsLogger.warn("Failed to setup Compact Mode tooltip", err);
      }
    }

    const popupLyricsToggle = elem.querySelector<HTMLElement>("#PopupLyricsToggle");
    if (popupLyricsToggle) {
      const showsLyrics = !$popupShowsCover.get();
      // The popup can't host tooltips, so the label says what a press does.
      const label = showsLyrics ? "Show the album cover" : "Show lyrics";
      popupLyricsToggle.setAttribute("aria-label", label);
      popupLyricsToggle.title = label;
      // Without the grouped disc, the one glyph dims while the cover is shown.
      if (!grouped) popupLyricsToggle.style.opacity = showsLyrics ? "" : "0.55";
      popupLyricsToggle.addEventListener("click", () => {
        if (grouped) PressToggle(popupLyricsToggle);
        $popupShowsCover.set(!$popupShowsCover.get());
        AppendViewControls();
      });
    }

    const romanizationToggle = elem.querySelector("#RomanizationToggle");
    if (romanizationToggle) {
      try {
        if (!IsPIP) {
          Tooltips.RomanizationToggle = createTooltip(romanizationToggle, {
            ...tippyProps(romanizationToggle),
            content: isRomanized ? `Disable Romanization` : `Enable Romanization`,
          });
        }
        romanizationToggle.addEventListener("click", async () => {
          const songUri = SpotifyPlayer.GetUri();
          if (!songUri) return;
          if (grouped) PressToggle(romanizationToggle);
          else ArmIconSwap("RomanizationToggle");
          // Under each line, the rows are already built: they open or close in
          // place. A fetch in flight builds them too, and the class decides.
          if ($romanizationDisplay.get() === "underLine") {
            romanizedRowsToggled(() => setRomanizedStatus(!isRomanized));
            AppendViewControls();
            return;
          }
          const useRomanized = !isRomanized;

          if (UpdateRenderedRomanization(useRomanized)) {
            AppendViewControls();
            return;
          }

          const lyrics = await fetchLyrics(songUri, {
            keepCurrentLyricsVisible: true,
          });

          setRomanizedStatus(useRomanized);

          await ApplyLyrics(lyrics);
          AppendViewControls();
        });
      } catch (err) {
        controlsLogger.warn("Failed to setup Romanization tooltip", err);
      }
    }

    if (!Fullscreen.IsOpen && !Fullscreen.CinemaViewOpen) {
      const nowBarButton = elem.querySelector("#NowBarToggle");
      if (nowBarButton) {
        try {
          if (!IsPIP) {
            Tooltips.NowBarToggle = createTooltip(nowBarButton, {
              ...tippyProps(nowBarButton),
              content: `NowBar`,
            });
          }
          nowBarButton.addEventListener("click", () => {
            if (grouped) PressToggle(nowBarButton);
            ToggleNowBar();
          });
        } catch (err) {
          controlsLogger.warn("Failed to setup NowBar tooltip", err);
        }
      }

    }

    const fullscreenBtn = elem.querySelector("#FullscreenToggle");
    if (fullscreenBtn) {
      try {
        if (!IsPIP) {
          Tooltips.FullscreenToggle = createTooltip(fullscreenBtn, {
            ...tippyProps(fullscreenBtn),
            content: `${
              Fullscreen.CinemaViewOpen ? "Fullscreen" : "Cinema View"
            }`,
          });
        }
        fullscreenBtn.addEventListener("click", async () => {
          if (grouped) PressToggle(fullscreenBtn);
          // If we're in cinema view, go to full fullscreen
          if (Fullscreen.CinemaViewOpen) {
            Fullscreen.CinemaViewOpen = false;
            await EnterSpicyLyricsFullscreen();
            PageView.AppendViewControls(true);
          } else {
            Fullscreen.CinemaViewOpen = true;
            await ExitFullscreenElement();
            PageView.AppendViewControls(true);
          }
          setTimeout(Compactify, 250);
        });
      } catch (err) {
        controlsLogger.warn("Failed to setup Fullscreen tooltip", err);
      }
    }

    const cinemaViewBtn = elem.querySelector("#CinemaView");
    if (cinemaViewBtn && !Fullscreen.IsOpen) {
      try {
        if (!IsPIP) {
          Tooltips.CinemaView = createTooltip(cinemaViewBtn, {
            ...tippyProps(cinemaViewBtn),
            content: `Cinema View`,
          });
        }
        cinemaViewBtn.addEventListener("click", async () => {
          Fullscreen.Open(true);
        });
      } catch (err) {
        controlsLogger.warn("Failed to setup Cinema View tooltip", err);
      }
    }

    const nowBarSideToggleBtn = elem.querySelector("#NowBarSideToggle");
    if (
      nowBarSideToggleBtn &&
      NowBarObj.Open &&
      !(isNoLyrics && (Fullscreen.IsOpen || Fullscreen.CinemaViewOpen))
    ) {
      try {
        if (!IsPIP) {
          Tooltips.NowBarSideToggle = createTooltip(nowBarSideToggleBtn, {
            ...tippyProps(nowBarSideToggleBtn),
            content: `Swap NowBar Side`,
          });
        }
        nowBarSideToggleBtn.addEventListener("click", () => NowBar_SwapSides());
      } catch (err) {
        controlsLogger.warn("Failed to setup NowBar Side Toggle tooltip", err);
      }
    }

    const settingsButton = elem.querySelector("#SettingsToggle");
    if (settingsButton) {
      try {
        if (!IsPIP) {
          Tooltips.Settings = createTooltip(settingsButton, {
            ...tippyProps(settingsButton),
            content: `Spicy Lyrics Settings`,
          });
        } else {
          // The popup can't host tooltips, so the label says what a press does.
          settingsButton.setAttribute("aria-label", "Open settings in Spotify");
          (settingsButton as HTMLElement).title = "Open settings in Spotify";
        }
        settingsButton.addEventListener("click", () => {
          // The popup is too small for the panel: it opens in Spotify's window, brought forward.
          if (IsPIP) {
            openSettingsPanel(document);
            globalThis.focus();
            return;
          }
          openSettingsPanel(PageContainer?.ownerDocument ?? document);
        });
      } catch (err) {
        controlsLogger.warn("Failed to setup Settings tooltip", err);
      }
    }

    const cacheActionButton = elem.querySelector<HTMLButtonElement>("#CacheAction");
    if (cacheActionButton) {
      try {
        if (!IsPIP) {
          Tooltips.CacheAction = Spicetify.Tippy(cacheActionButton, {
            ...tippyProps(cacheActionButton),
            content: getLyricsCacheActionLabel(cacheAction),
          });
        }
        cacheActionButton.setAttribute("aria-label", getLyricsCacheActionLabel(cacheAction));
        cacheActionButton.addEventListener("click", async () => {
          if (cacheActionRunning) return;
          cacheActionRunning = true;
          cacheActionButton.disabled = true;
          cacheActionButton.setAttribute("aria-busy", "true");
          try {
            await RunLyricsCacheAction(cacheAction, true);
          } finally {
            cacheActionRunning = false;
            if (cacheActionButton.isConnected) {
              cacheActionButton.disabled = false;
              cacheActionButton.removeAttribute("aria-busy");
            }
          }
        });
      } catch (err) {
        controlsLogger.warn("Failed to setup cache action", err);
      }
    }

    const lyricsManagerButton = elem.querySelector("#LyricsManager");
    if (lyricsManagerButton && isTTMLMakerMode) {
      try {
        if (!IsPIP) {
          Tooltips.LyricsManager = createTooltip(lyricsManagerButton, {
            ...tippyProps(lyricsManagerButton),
            content: `Load TTML`,
          });
        }
        lyricsManagerButton.addEventListener("click", () => {
          if (IsPIP) {
            globalThis.focus();
          }
          
          OpenLyricsDBPanel(PageContainer?.ownerDocument ?? document);
        });
      } catch (err) {
        controlsLogger.warn("Failed to setup Load TTML tooltip", err);
      }
    }
  }
}

// --- Reactive setting subscriptions ---

function RefreshRightAlignedLyrics() {
  const lyricsContainer = PageContainer?.querySelector<HTMLElement>(
    ".LyricsContainer .LyricsContent .SpicyLyricsScrollContainer"
  );
  if (!lyricsContainer || lyricsContainer.dataset.lyricsType === "Static") return;

  const lines = lyricsContainer.querySelectorAll<HTMLElement>(".line");
  lines.forEach((line) => {
    line.classList.toggle("OppositeAligned");
  });

  lyricsContainer.classList.toggle(
    "HasDuetLines",
    Boolean(lyricsContainer.querySelector(".line.OppositeAligned"))
  );
  triggerRemeasureLV();
}

// Rebuilds the lyrics after a setting that shapes them changes. A "Just once" upload
// rebuilds from what's held: refetching would swap it for the song's normal lyrics.
function rebuildLyrics() {
  const uri = SpotifyPlayer.GetUri();
  if (!HoldsTemporaryUpload(uri)) $currentLyricsData.set("");
  if (uri) fetchLyrics(uri).then(ApplyLyrics);
}

function SyncBloomClass() {
  PageContainer?.classList.toggle("BloomRenderer", isBloomRenderer());
  PageContainer?.classList.toggle("LyricVideoRenderer", isLyricVideoRenderer());
}

// The letter split, word springs and line timing are fixed when the lyrics are
// built, so a style change rebuilds them.
$rendererVisualStyle.listen(() => {
  if (!PageContainer) return;
  SyncBloomClass();
  rebuildLyrics();
});

$simpleLyricsMode.listen((v) => {
  if (!PageContainer) return;
  PageContainer.classList.toggle("SimpleLyricsMode", v);
  SyncBloomClass();
  rebuildLyrics();
});

$minimalLyricsMode.listen((v) => {
  if (!PageContainer) return;
  PageContainer.classList.toggle("MinimalLyricsMode", v);
  rebuildLyrics();
});

$enableExperimentalWordSync.listen(() => {
  if (!PageContainer) return;
  const uri = SpotifyPlayer.GetUri();
  $currentLyricsData.set("");
  if (uri) fetchLyrics(uri).then(ApplyLyrics);
});

// Only unsynced lyrics change, and only while word sync is on.
$staticSyncTarget.listen(() => {
  if (!PageContainer || !$enableExperimentalWordSync.get()) return;
  ReapplyCurrentLyrics();
});

$syllableMerge.listen(rebuildLyrics);
$syllablePace.listen(rebuildLyrics);
// Rows under each line are built with romanization off too, so the toggle can
// open them in place; switching to or from them always renders again.
$romanizationDisplay.listen(rebuildLyrics);

// Synchronous, so romanizedRowsToggled sees the rows change inside its flip.
$romanization.listen((v) => {
  PageContainer?.classList.toggle("RomanizedRowsShown", v);
});

// CSS sizes the text. The list's cached row heights and scroll position are JS, so those follow.
$lyricsSize.listen((v, previous) => {
  if (!PageContainer) return;
  PageContainer.style.setProperty("--SL-LyricsScale", String(v / 100));
  lyricsSizeChanged(v / previous);
  ResetLastLine();
});

$memeFormat.listen((v) => {
  if (!PageContainer) return;
  PageContainer.classList.toggle("GibberishLyricsMode", v === "Gibberish");
  const uri = SpotifyPlayer.GetUri();
  $currentLyricsData.set("");
  if (uri) fetchLyrics(uri).then(ApplyLyrics);
});

$rightAlignLyrics.listen(() => {
  if (!PageContainer) return;
  RefreshRightAlignedLyrics();
});

$lineHoverBackground.listen((v) => {
  if (!PageContainer) return;
  PageContainer.classList.toggle("NoLineHoverBackground", !v);
});

$spaceGravityMode.listen((v) => {
  if (!PageContainer) return;
  // Space Gravity turns Bloom off while it is on (isBloomRenderer).
  SyncBloomClass();
  if (ShouldReapplyRenderedLyricsForSpaceGravity(v)) {
    ReapplyCurrentLyrics();
    return;
  }
  const page = PageContainer;
  (page.ownerDocument.defaultView ?? window).requestAnimationFrame(() => {
    if (PageContainer !== page || $spaceGravityMode.get() !== v) return;
    if (!UpdateRenderedSpaceGravity(v)) {
      // Line/static lyrics have no gravity renderer. Keep the preference for
      // their next word-synced track without changing this renderer's layout.
      PageContainer.classList.remove("SpaceGravityMode");
      return;
    }
    PageContainer.classList.toggle("SpaceGravityMode", v);
  });
});

$duetLinePadding.listen((v) => {
  PageContainer?.classList.toggle("DuetLinePadding", v);
});

$creditsFollowLastLine.listen((v) => {
  PageContainer?.classList.toggle("CreditsFollowLastLine", v);
});

$centerLyrics.listen((v) => {
  if (!PageContainer) return;
  PageContainer.classList.toggle("CenterLyrics", v);
  triggerRemeasureLV();
  syncPinnedFooterLV();
});

$customFontEnabled.listen((v) => {
  if (!PageContainer) return;
  PageContainer.classList.toggle("UseSpicyFont", !v);
  applyCustomFontSetting($customFont.get());
});

$customFont.listen((v) => {
  applyCustomFontSetting(v);
});

// Experiments own their CSS hook here; NowBar.ts handles the rebuild for the ones
// that need one. Adding an experiment requires no change to this file.
function ReapplyCurrentLyrics(): void {
  const rawLyrics = $currentLyricsData.get();
  if (rawLyrics && !rawLyrics.startsWith("NO_LYRICS:")) {
    try {
      void ApplyLyrics([JSON.parse(rawLyrics), 200]);
      return;
    } catch {
      // Fall through to the normal fetch path for non-JSON notice states.
    }
  }

  const uri = SpotifyPlayer.GetUri();
  if (uri) void fetchLyrics(uri).then(ApplyLyrics);
}

onExperimentChange((experiment) => {
  if (!PageContainer) return;
  ApplyExperimentClasses(PageContainer);
  if (experiment.id === "refreshedSimpleLyrics") SyncBloomClass();
  if (experiment.rebuildsLyrics || (experiment.id === "refreshedSimpleLyrics" && $simpleLyricsMode.get())) ReapplyCurrentLyrics();
  if (experiment.id === "groupedViewControls") AppendViewControls(true);
  // Romaji is made when the lyrics are fetched, so rebuild them.
  if (experiment.id === "romajiAsWritten") {
    rebuildLyrics();
  }
});

onExperimentDefinitionChange(() => {
  if (PageContainer) ApplyExperimentClasses(PageContainer);
});

$pinnedFooterMode.listen(() => {
  if (!PageContainer) return;
  applyPinnedFooterMode(PageContainer);
  ReapplyCurrentLyrics();
  if (
    RenderedGroupedControls !== null &&
    RenderedGroupedControls !== isExperimentEnabled("groupedViewControls")
  ) {
    AppendViewControls(true);
  }
});

$viewControlsPosition.listen((v) => {
  if (!PageContainer) return;
  PageContainer.classList.toggle("ViewControlsPosition_Top", v === "Top");
  PageContainer.classList.toggle("ViewControlsPosition_Bottom", v === "Bottom");
  AppendViewControls(true);
});

$ttmlMakerMode.listen(() => {
  if (!PageContainer) return;
  AppendViewControls(true);
});

$showScrollToActiveButton.listen(() => {
  UpdateScrollToActiveButton();
});

$showLyricsCacheActionButton.listen(() => {
  if (!PageContainer) return;
  AppendViewControls(true);
});

$lyricsCacheAction.listen(() => {
  if (!PageContainer) return;
  AppendViewControls(true);
});

export default PageView;
