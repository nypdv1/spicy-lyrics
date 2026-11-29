import { useStore } from "@nanostores/react";
import React, { useEffect, useRef, useState } from "react";
import {
  $savedSettingsPresets,
  $selectedSettingsPresetId,
  DEFAULTS_PRESET_ID,
  DEFAULTS_PRESET_NAME,
  deleteSettingsPreset,
  findPresetByName,
  importSettingsPreset,
  loadSettingsPreset,
  saveSettingsPreset,
  shareSettingsPreset,
  type SavedSettingsPreset,
} from "../../../../utils/settingsPresets.ts";
import { PresetsIcon } from "./icons.tsx";
import { Row, Select } from "./components.tsx";
import type { SectionDef } from "./model.ts";

const presetDate = (preset: SavedSettingsPreset) =>
  new Date(preset.createdAt).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

/** The tab body: save the whole setup, apply a saved preset, share or import one. */
export function PresetsPane() {
  const presets = useStore($savedSettingsPresets);
  const selectedPresetId = useStore($selectedSettingsPresetId);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [presetToLoad, setPresetToLoad] = useState(selectedPresetId ?? "");
  const selected = presets.find((preset) => preset.id === presetToLoad);
  useEffect(() => setPresetToLoad(selectedPresetId ?? ""), [selectedPresetId]);

  // Two-tap confirm: the first click arms the button and says what it'll do,
  // the second runs it. It disarms itself if the confirm never comes.
  const [armed, setArmed] = useState<string | null>(null);
  const armTimer = useRef(0);
  const arm = (action: string, run: () => void | Promise<void>, warn: string) => {
    window.clearTimeout(armTimer.current);
    if (armed === action) {
      setArmed(null);
      void run();
      return;
    }
    setArmed(action);
    setMessage(warn);
    armTimer.current = window.setTimeout(() => setArmed(null), 5000);
  };

  const loadId = presetToLoad || DEFAULTS_PRESET_ID;
  const isDefaults = loadId === DEFAULTS_PRESET_ID;
  const loadName = isDefaults
    ? DEFAULTS_PRESET_NAME
    : (selected?.name ?? "preset");
  const existing = findPresetByName(name);
  const doSave = () => {
    if (saveSettingsPreset(name)) {
      setMessage(`Saved ${name.trim()}.`);
      setName("");
    }
  };

  return (
    <div className="sl-us-card">
      <Row
        label="Saved preset"
        description="Applying a preset puts every setting back the way it was when it was saved — including experiments and animator tuning."
      >
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Select
            value={loadId}
            options={[DEFAULTS_PRESET_ID, ...presets.map((preset) => preset.id)]}
            labels={[
              DEFAULTS_PRESET_NAME,
              ...presets.map(
                (preset) => `${preset.name} · ${presetDate(preset)}`
              ),
            ]}
            onChange={setPresetToLoad}
          />
          <button
            type="button"
            className="sl-us-btn"
            onClick={() =>
              arm(
                "apply",
                () => {
                  loadSettingsPreset(loadId);
                  setMessage(
                    isDefaults ? "Restored defaults." : `Applied ${loadName}.`
                  );
                },
                `Applying ${loadName} replaces your whole setup — click Confirm.`
              )
            }
          >
            {armed === "apply" ? "Confirm" : "Apply"}
          </button>
        </span>
      </Row>
      <Row
        label="Save current setup"
        description="Name it and every setting — look, behaviour, experiments — is kept as one preset."
      >
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            className="sl-us-input"
            type="text"
            value={name}
            placeholder="Preset name"
            aria-label="Preset name"
            spellCheck={false}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <button
            type="button"
            className="sl-us-btn"
            disabled={!name.trim()}
            onClick={() => {
              if (existing)
                arm(
                  "overwrite",
                  doSave,
                  `"${existing.name}" already exists — click Confirm to overwrite it.`
                );
              else doSave();
            }}
          >
            {armed === "overwrite" ? "Confirm" : "Save"}
          </button>
        </span>
      </Row>
      <Row
        label="Share & import"
        description="A preset code carries the whole setup. Import applies it on the spot and keeps it in the list."
      >
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            className="sl-us-btn"
            disabled={!selected}
            onClick={() =>
              arm(
                "delete",
                () => {
                  deleteSettingsPreset(presetToLoad);
                  setPresetToLoad("");
                  setMessage("Preset deleted.");
                },
                `Delete ${selected?.name ?? "preset"} permanently — click Confirm.`
              )
            }
          >
            {armed === "delete" ? "Confirm" : "Delete"}
          </button>
          <button
            type="button"
            className="sl-us-btn"
            disabled={!selected}
            onClick={async () => {
              try {
                const code = shareSettingsPreset(selected!);
                const clipboard = Spicetify.Platform?.ClipboardAPI;
                if (clipboard?.copy) await clipboard.copy(code);
                else if (navigator.clipboard)
                  await navigator.clipboard.writeText(code);
                else throw new Error("Clipboard is unavailable.");
                setMessage("Preset copied to clipboard.");
              } catch (error) {
                setMessage(
                  error instanceof Error
                    ? error.message
                    : "Could not copy preset."
                );
              }
            }}
          >
            Share
          </button>
          <button
            type="button"
            className="sl-us-btn"
            onClick={() =>
              arm(
                "import",
                async () => {
                  try {
                    const clipboard = Spicetify.Platform?.ClipboardAPI;
                    const code = clipboard?.paste
                      ? await clipboard.paste()
                      : await navigator.clipboard?.readText();
                    if (!code?.trim())
                      throw new Error("Clipboard has no preset code.");
                    setMessage(`Imported ${importSettingsPreset(code.trim())}.`);
                  } catch (error) {
                    setMessage(
                      error instanceof Error
                        ? error.message
                        : "Could not import preset."
                    );
                  }
                },
                "Importing applies the code to your setup on the spot — click Confirm."
              )
            }
          >
            {armed === "import" ? "Confirm" : "Import"}
          </button>
        </span>
      </Row>
      {(message || presets.length === 0) && (
        <p className="sl-us-intro">
          {message || "No presets yet — name your current setup above and hit Save."}
        </p>
      )}
    </div>
  );
}

export const presetsSection: SectionDef = {
  id: "presets",
  title: "Presets",
  icon: PresetsIcon,
  secondary: true,
  intro:
    "Save the whole setup — look, behaviour, experiments — as named presets you can switch between or share.",
  // The tab renders PresetsPane (see index.tsx); this row is what search finds.
  groups: () => [
    {
      settings: [
        {
          id: "manageSettingsPresets",
          label: "Manage Presets",
          description:
            "Save the whole setup as a named preset, switch between presets, share one as a code.",
          keywords: "preset profile theme backup save load share import",
          Control: () => (
            <button
              type="button"
              className="sl-us-btn"
              onClick={() =>
                saveSettingsPreset(
                  `Preset ${$savedSettingsPresets.get().length + 1}`
                )
              }
            >
              Save current
            </button>
          ),
        },
      ],
    },
  ],
};
