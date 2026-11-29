import { useStore } from "@nanostores/react";
import React, { useEffect, useState } from "react";
import { $useUpstreamSettingsLayout } from "../../../utils/stores.ts";
import LegacyPanel from "./LegacyPanel.tsx";
import UpstreamSettingsPanel from "./UpstreamSettingsPanel.tsx";

export type { SettingsPanelState } from "./LegacyPanel.tsx";

// Time for the outgoing layout to settle before the new one takes its place;
// the incoming fade is handled by the `sl-layout-swap--in` CSS animation.
const LAYOUT_SWAP_MS = 140;

export default function SettingsPanel(props: React.ComponentProps<typeof LegacyPanel>) {
  const useUpstreamLayout = useStore($useUpstreamSettingsLayout);
  const [displayed, setDisplayed] = useState(useUpstreamLayout);
  const [leaving, setLeaving] = useState(false);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (useUpstreamLayout === displayed) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // Skips the settle-out beat; the reduced keyframe still fades the new one in.
      setDisplayed(useUpstreamLayout);
      setEntered(true);
      return;
    }
    setLeaving(true);
    const timer = window.setTimeout(() => {
      setDisplayed(useUpstreamLayout);
      setLeaving(false);
      setEntered(true);
    }, LAYOUT_SWAP_MS);
    return () => window.clearTimeout(timer);
  }, [useUpstreamLayout, displayed]);

  return (
    <div className={`sl-layout-swap${leaving ? " sl-layout-swap--out" : ""}${entered ? " sl-layout-swap--in" : ""}`}>
      {displayed
        ? <UpstreamSettingsPanel onManageAnimator={props.onManageAnimator && (() => props.onManageAnimator?.(props.initialState ?? { query: "", sectionFilter: "Appearance", scrollTop: 0 }))} />
        : <LegacyPanel {...props} />}
    </div>
  );
}
