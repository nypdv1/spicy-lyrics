import { computed, type WritableAtom } from "nanostores";
import { $syllableMerge, type RendererVisualStyle } from "./stores.ts";

/**
 * Settings a renderer style suggests. The Renderer Visual Style row shows one
 * chip per suggestion whose setting isn't already at the suggested value; the
 * chip applies it. Add an entry per setting per style — the row lists them all.
 */
export type RendererSettingSuggestion = {
  /** The setting's label as the panel shows it. */
  label: string;
  /** The suggested option's label as that setting shows it. */
  valueLabel: string;
  atom: WritableAtom;
  recommended: unknown;
};

export const RENDERER_SETTING_SUGGESTIONS: Partial<
  Record<RendererVisualStyle, RendererSettingSuggestion[]>
> = {
  spring: [
    {
      label: "Join Split Words",
      valueLabel: "Off",
      atom: $syllableMerge,
      recommended: "off",
    },
  ],
  bloom: [
    {
      label: "Join Split Words",
      valueLabel: "Steadily Sung",
      atom: $syllableMerge,
      recommended: "steady",
    },
  ],
};

export const SUGGESTION_ATOMS = [
  ...new Set(
    Object.values(RENDERER_SETTING_SUGGESTIONS)
      .flat()
      .map((s) => s.atom)
  ),
];

// Current value of every suggested atom, so the note re-renders when any of
// them changes, whichever renderer the suggestions belong to.
export const $suggestionValues = computed(SUGGESTION_ATOMS, (...values) => values);
