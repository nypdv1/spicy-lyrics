import {
  AdvancedIcon,
  AppearanceIcon,
  ExperimentsIcon,
  InterfaceIcon,
  LyricsIcon,
  SourcesIcon,
} from "./icons.tsx";

/**
 * The single category vocabulary shared by the classic and upstream settings
 * renderers. A setting's category belongs here, not in either panel's tabs.
 */
export const SETTINGS_CATEGORIES = [
  { id: "appearance", label: "Appearance", classicLabel: "Appearance", icon: AppearanceIcon },
  { id: "lyrics", label: "Lyrics", classicLabel: "Lyrics Display", icon: LyricsIcon },
  { id: "effects", label: "Effects", classicLabel: "Effects", icon: ExperimentsIcon },
  { id: "interface", label: "Interface", classicLabel: "Interface", icon: InterfaceIcon },
  { id: "sources", label: "Sources", classicLabel: "Sources", icon: SourcesIcon },
  { id: "advanced", label: "Advanced", classicLabel: "Advanced", icon: AdvancedIcon },
] as const;

export type SettingsCategoryId = (typeof SETTINGS_CATEGORIES)[number]["id"];

/** The authoritative category for every fork-only row. */
export const FORK_SETTING_CATEGORIES: Record<string, SettingsCategoryId> = {
  "appearance-background-type": "appearance",
  "appearance-background-blur": "appearance",
  "appearance-beat-sync-background": "appearance",
  "appearance-pinned-footer": "appearance",
  "appearance-npv-background": "appearance",
  "appearance-sliderbar-styling": "appearance",
  "appearance-settings-design": "appearance",
  "appearance-fps-limit": "appearance",
  "appearance-fps-cap": "appearance",
  "appearance-custom-font": "appearance",
  "appearance-cover-art-animation": "effects",
  "lyrics-space-gravity": "effects",
  "lyrics-word-filters": "effects",
  "lyrics-simple-mode": "effects",
  "effects-animator-presets": "effects",
  "effects-renderer-style": "effects",
  "interface-no-lyrics-notice": "interface",
  "interface-lock-media-box": "interface",
  "interface-disable-popup": "interface",
  "interface-popup-cover": "interface",
  "interface-popup-cover-artwork": "interface",
  "interface-popup-lyrics-artwork-bg": "interface",
  "interface-popup-cover-no-lyrics": "interface",
  "interface-view-controls": "interface",
  "interface-always-fullscreen": "interface",
  "interface-auto-queue": "interface",
  "interface-release-year": "interface",
  "interface-music-video-stage": "interface",
  "interface-nowbar-moving-artwork": "interface",
  "interface-motion-artwork": "interface",
  "interface-motion-artwork-priority": "interface",
  "interface-motion-artwork-stage": "interface",
  "interface-canvas-stage": "interface",
  "interface-animate-close": "interface",
  "interface-escape-key": "interface",
  "interface-disable-npv": "interface",
  "interface-hide-empty-npv": "interface",
  "interface-open-profiles-browser": "interface",
  "interface-remove-spotify-lyrics": "interface",
  "sources-lrcred-model": "sources",
  "advanced-cache-button": "sources",
  "advanced-cache-actions": "sources",
};

/**
 * Subcategories within a tab, in display order. Each one is a heading in its tab,
 * and `settingIds` are the rows that sit under it. A tab short enough to read at a
 * glance has none. The ids are what anchors and the jump bar refer to, so keep
 * them stable; labels can change freely.
 */
export const SETTINGS_SUBCATEGORIES = [
  {
    id: "appearance-background",
    category: "appearance",
    label: "Background",
    settingIds: ["appearance-background-type", "appearance-background-blur", "appearance-beat-sync-background", "appearance-npv-background"],
  },
  {
    id: "appearance-font",
    category: "appearance",
    label: "Font",
    settingIds: ["appearance-custom-font"],
  },
  {
    id: "appearance-controls",
    category: "appearance",
    label: "Controls & Footer",
    settingIds: ["appearance-pinned-footer", "appearance-sliderbar-styling"],
  },
  {
    id: "appearance-settings",
    category: "appearance",
    label: "Settings Panel",
    settingIds: ["appearance-settings-design", "appearance-upstream-layout"],
  },
  {
    id: "appearance-performance",
    category: "appearance",
    label: "Performance",
    settingIds: ["appearance-fps-limit", "appearance-fps-cap"],
  },
  {
    id: "lyrics-layout",
    category: "lyrics",
    label: "Layout",
    settingIds: ["lyrics-size", "lyrics-center", "lyrics-right-align", "lyrics-wide-duet-padding", "lyrics-romanization-display", "lyrics-line-hover", "lyrics-minimal-mode", "lyrics-credits-follow-singer", "lyrics-loading-skeleton"],
  },
  {
    id: "lyrics-timing",
    category: "lyrics",
    label: "Timing",
    settingIds: ["lyrics-playback-offset", "lyrics-seek-compensation"],
  },
  {
    id: "lyrics-scrolling",
    category: "lyrics",
    label: "Scrolling",
    settingIds: ["lyrics-early-scroll", "lyrics-early-scroll-time", "lyrics-static-autoscroll", "lyrics-smooth-scrolling", "lyrics-calm-bloom-scroll", "lyrics-scroll-motion-blur", "lyrics-scroll-motion-blur-mode", "lyrics-scroll-active"],
  },
  {
    id: "lyrics-words",
    category: "lyrics",
    label: "Words & Syllables",
    settingIds: ["lyrics-syllable-merge", "lyrics-syllable-pace", "lyrics-vocal-stutters", "lyrics-long-word-threshold"],
  },
  {
    id: "interface-general",
    category: "interface",
    label: "General",
    settingIds: ["interface-no-lyrics-notice", "interface-view-controls", "interface-remove-spotify-lyrics", "interface-open-profiles-browser", "lyrics-community-display-names"],
  },
  {
    id: "interface-fullscreen",
    category: "interface",
    label: "Fullscreen & Cinema",
    settingIds: ["interface-always-fullscreen", "interface-animate-close", "interface-escape-key", "interface-auto-queue", "interface-hide-nowbar-cinema"],
  },
  {
    id: "interface-nowbar",
    category: "interface",
    label: "NowBar & Artwork",
    settingIds: ["interface-lock-media-box", "interface-release-year", "interface-nowbar-moving-artwork", "interface-motion-artwork", "interface-motion-artwork-priority", "interface-motion-artwork-stage", "interface-canvas-stage"],
  },
  {
    id: "interface-popup",
    category: "interface",
    label: "Popup Window",
    settingIds: ["interface-disable-popup", "interface-popup-cover", "interface-popup-cover-no-lyrics", "interface-popup-cover-artwork", "interface-popup-lyrics-artwork-bg"],
  },
  {
    id: "interface-sidebar",
    category: "interface",
    label: "Now Playing Sidebar",
    settingIds: ["interface-disable-npv", "interface-hide-empty-npv"],
  },
] as const satisfies ReadonlyArray<{ id: string; category: SettingsCategoryId; label: string; settingIds: readonly string[] }>;

export type SettingsSubcategoryId = (typeof SETTINGS_SUBCATEGORIES)[number]["id"];

export const subcategoriesIn = (category: SettingsCategoryId) =>
  SETTINGS_SUBCATEGORIES.filter((subcategory) => subcategory.category === category);

export const getSubcategory = (id: SettingsSubcategoryId) =>
  SETTINGS_SUBCATEGORIES.find((subcategory) => subcategory.id === id)!;

export const settingsInCategory = (category: SettingsCategoryId) =>
  Object.entries(FORK_SETTING_CATEGORIES)
    .filter(([, value]) => value === category)
    .map(([id]) => id);
