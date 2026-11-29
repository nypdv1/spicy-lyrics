import { useStore } from "@nanostores/react";
import React from "react";
import { $allowHidingSettings, $coverArtAnimation, $hiddenSettingIds, $memeFormat, $rendererVisualStyle, $simpleLyricsMode, $simpleLyricsModeRenderingType, $spaceGravityMode, RENDERER_VISUAL_STYLES, RENDERER_VISUAL_STYLE_LABELS, type RendererVisualStyle } from "../../../utils/stores.ts";
import { $animatorPreset, type AnimatorPreset } from "../../../utils/Lyrics/Animator/Tuning.ts";
import { matches, Row, SectionTitle, Select, Toggle } from "./components.tsx";
import { RendererSuggestionNote } from "./RendererSuggestionNote.tsx";

const SECTION_NAME = "Effects";
const simpleOptions = ["Off", "calculate", "animate"];
const simpleLabels = ["Off", "Calculate", "Animate"];
const wordOptions = ["Off", "Gibberish", "all lowercase", "ALL UPPERCASE"];

export default function EffectsSection({ query, sectionFilter, showHidden = false, onManageAnimator }: { query: string; sectionFilter: string; showHidden?: boolean; onManageAnimator?: () => void }) {
  const allowHidingSettings = useStore($allowHidingSettings);
  const hiddenIds = useStore($hiddenSettingIds);
  const coverArtAnimation = useStore($coverArtAnimation);
  const memeFormat = useStore($memeFormat);
  const simpleLyricsMode = useStore($simpleLyricsMode);
  const simpleLyricsModeRenderingType = useStore($simpleLyricsModeRenderingType);
  const spaceGravityMode = useStore($spaceGravityMode);
  const animatorPreset = useStore($animatorPreset);
  const rendererVisualStyle = useStore($rendererVisualStyle);
  const nonSpring = rendererVisualStyle !== "spring";
  if (sectionFilter !== "All" && sectionFilter !== SECTION_NAME) return null;
  const visible = (id: string) => showHidden ? hiddenIds.includes(id) : !allowHidingSettings || !hiddenIds.includes(id) || Boolean(query.trim());
  const cover = visible("appearance-cover-art-animation") && matches(query, "Cover Art Animation", "Animate cover art changes in the NowBar.");
  const gravity = visible("lyrics-space-gravity") && matches(query, "Space Gravity Mode", "Let word-synced lyrics drift and tumble freely while their timing animations continue.");
  const words = visible("lyrics-word-filters") && matches(query, "Unique Word Filters", "Transform every lyric word.");
  const simple = visible("lyrics-simple-mode") && matches(query, "Simple Lyrics Mode", "Off, Calculate, or Animate simple lyric transitions.");
  const animator = visible("effects-animator-presets") && matches(query, "Animator Presets", "Choose Default, Pixel, or Custom animator behavior.");
  const renderer = visible("effects-renderer-style") && matches(query, "Renderer Visual Style", "Spring is the default renderer; Bloom fills each line behind one soft edge.");
  if (!cover && !gravity && !words && !simple && !animator && !renderer) return null;
  const simpleValue = simpleLyricsMode ? simpleLyricsModeRenderingType : "Off";
  const setSimple = (value: string) => { if (value === "Off") $simpleLyricsMode.set(false); else { $simpleLyricsModeRenderingType.set(value); $simpleLyricsMode.set(true); } };
  return <><SectionTitle>Effects</SectionTitle>
    {cover && <Row settingId="appearance-cover-art-animation" label="Cover Art Animation" description="Animate cover art changes in the NowBar."><Toggle checked={coverArtAnimation} onChange={(value) => $coverArtAnimation.set(value)} /></Row>}
    {gravity && <Row settingId="lyrics-space-gravity" label="Space Gravity Mode" description="Let word-synced lyrics drift and tumble freely while their timing animations continue."><Toggle checked={spaceGravityMode} onChange={(value) => $spaceGravityMode.set(value)} /></Row>}
    {words && <Row settingId="lyrics-word-filters" label="Unique Word Filters" description="Transform every lyric word."><Select value={wordOptions.includes(memeFormat) ? memeFormat : "Off"} options={wordOptions} onChange={(value) => $memeFormat.set(value)} /></Row>}
    {renderer && <Row settingId="effects-renderer-style" label="Renderer Visual Style" description="Spring is the default renderer, shaped by Simple Lyrics Mode and the Animator Presets. Bloom fills each line behind one soft edge, swells held words letter by letter, and follows the song with a staggered scroll. Lyric Video centers one lyric line at a time over the Kawarp background." note={<RendererSuggestionNote />}><Select value={rendererVisualStyle} options={[...RENDERER_VISUAL_STYLES]} labels={RENDERER_VISUAL_STYLES.map((style) => RENDERER_VISUAL_STYLE_LABELS[style])} onChange={(value) => $rendererVisualStyle.set(value as RendererVisualStyle)} /></Row>}
    {simple && <Row settingId="lyrics-simple-mode" label="Simple Lyrics Mode" description="Off disables Simple Lyrics Mode. Calculate and Animate choose how simple lyric transitions render." disabled={nonSpring} disabledReason="Only applies with the Spring renderer style."><Select value={simpleValue} options={simpleOptions} labels={simpleLabels} onChange={setSimple} /></Row>}
    {animator && <Row settingId="effects-animator-presets" label="Animator Presets" description="Default matches upstream. Pixel keeps Spicy Lyrics behavior. Custom stores live tuning." disabled={nonSpring} disabledReason="Only applies with the Spring renderer style."><span style={{ display: "flex", gap: 8, alignItems: "center" }}><Select value={animatorPreset} options={["Default", "Pixel", "Custom"]} onChange={(value) => $animatorPreset.set(value as AnimatorPreset)} />{animatorPreset === "Custom" && <button className="sl-sp-btn" type="button" onClick={onManageAnimator}>Manage</button>}</span></Row>}
  </>;
}
