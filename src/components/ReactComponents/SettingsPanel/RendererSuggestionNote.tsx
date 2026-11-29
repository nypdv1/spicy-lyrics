import React from "react";
import { useStore } from "@nanostores/react";
import { $rendererVisualStyle, RENDERER_VISUAL_STYLE_LABELS } from "../../../utils/stores.ts";
import {
  RENDERER_SETTING_SUGGESTIONS,
  $suggestionValues,
} from "../../../utils/rendererSuggestions.ts";

/**
 * Under the Renderer Visual Style row in either settings layout: one chip per
 * setting the active renderer suggests whose value differs; a chip applies its
 * suggestion. Returns null when everything is already at the suggested values
 * or the renderer suggests nothing.
 */
export function RendererSuggestionNote() {
  const style = useStore($rendererVisualStyle);
  useStore($suggestionValues);
  const suggestions = RENDERER_SETTING_SUGGESTIONS[style];
  if (!suggestions) return null;
  const pending = suggestions.filter((s) => s.atom.get() !== s.recommended);
  if (pending.length === 0) return null;
  const styleName = RENDERER_VISUAL_STYLE_LABELS[style].replace(/ \(.+\)$/, "");
  return (
    <span className="sl-suggestion">
      Suggested for {styleName}:{" "}
      {pending.map((s) => (
        <button
          key={s.label}
          type="button"
          className="sl-suggestion-chip"
          title={`Set ${s.label} to ${s.valueLabel}`}
          onClick={() => s.atom.set(s.recommended)}
        >
          {s.label} → {s.valueLabel}
        </button>
      ))}
    </span>
  );
}
