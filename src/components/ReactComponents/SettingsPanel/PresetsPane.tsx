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
} from "../../../utils/settingsPresets.ts";
import { Row, SectionTitle, Select } from "./components.tsx";

const presetDate = (preset: SavedSettingsPreset) =>
  new Date(preset.createdAt).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

export function PresetsPane({ onBack }: { onBack?: () => void }) {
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
    <div className="slm sl-sp-panel" style={{ padding: "8px 0" }}>
      {onBack && (
        <div className="sl-sp-toolbar">
          <button className="sl-sp-btn" type="button" onClick={onBack}>
            Back
          </button>
        </div>
      )}
      <SectionTitle>Settings Presets</SectionTitle>
      <Row
        label="Saved preset"
        description="Applying a preset puts every setting back the way it was when it was saved — including experiments and animator tuning. Your other presets are untouched."
      >
        <span style={{ display: "flex", gap: 8 }}>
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
            className="sl-sp-btn"
            type="button"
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
      <div className="sl-sp-preset-actions">
        <input
          className="sl-sp-text-input"
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          placeholder="Preset name"
          aria-label="Preset name"
        />
        <button
          className="sl-sp-btn"
          type="button"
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
        <button
          className="sl-sp-btn"
          type="button"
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
          className="sl-sp-btn"
          type="button"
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
                error instanceof Error ? error.message : "Could not copy preset."
              );
            }
          }}
        >
          Share
        </button>
        <button
          className="sl-sp-btn"
          type="button"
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
      </div>
      {message && <p className="sl-sp-description sl-sp-preset-message">{message}</p>}
      {presets.length === 0 && (
        <p className="sl-sp-description">
          No presets yet — name your current setup above and hit Save.
        </p>
      )}
    </div>
  );
}

export default PresetsPane;
