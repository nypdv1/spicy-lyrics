import { persistAtom, PersistedSettings } from "./stores.ts";

export type SavedSettingsPreset = {
  id: string;
  name: string;
  createdAt: number;
  settings: Record<string, unknown>;
};

// Never part of a snapshot: the preset list itself, and the Musixmatch token,
// which is a credential a shared preset shouldn't carry.
const EXCLUDED_KEYS = new Set([
  "savedSettingsPresets",
  "selectedSettingsPresetId",
  "musixmatchToken",
]);

export const $savedSettingsPresets = persistAtom<SavedSettingsPreset[]>(
  "savedSettingsPresets",
  []
);
export const $selectedSettingsPresetId = persistAtom<string | null>(
  "selectedSettingsPresetId",
  null
);

// A built-in entry that's always at the top of the picker: applying it unsets
// every persisted setting back to its default. It isn't stored in the list, so
// it can't be deleted, shared or overwritten.
export const DEFAULTS_PRESET_ID = "builtin:defaults";
export const DEFAULTS_PRESET_NAME = "Defaults";

// The current value of every persisted setting, so applying the preset brings
// the panel back to exactly what it looked like when it was saved.
function snapshotSettings(): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const [key, entry] of PersistedSettings) {
    if (EXCLUDED_KEYS.has(key)) continue;
    settings[key] = entry.get();
  }
  return settings;
}

// Keys a snapshot doesn't know (newer build's settings) go back to unset, so a
// preset always describes the whole state rather than a partial override.
function applySettingsValues(settings: Record<string, unknown>): void {
  for (const [key, entry] of PersistedSettings) {
    if (EXCLUDED_KEYS.has(key)) continue;
    if (Object.hasOwn(settings, key)) entry.set(settings[key]);
    else entry.unset();
  }
}

function cleanPreset(preset: unknown): SavedSettingsPreset | null {
  if (!preset || typeof preset !== "object" || Array.isArray(preset)) return null;
  const { id, name, createdAt, settings } = preset as Record<string, unknown>;
  if (typeof id !== "string" || typeof name !== "string") return null;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return null;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (EXCLUDED_KEYS.has(key) || !PersistedSettings.has(key)) continue;
    cleaned[key] = value;
  }
  return {
    id,
    name,
    createdAt: typeof createdAt === "number" ? createdAt : Date.now(),
    settings: cleaned,
  };
}

const same = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);
function cleanupSavedPresets() {
  const current = $savedSettingsPresets.get();
  if (!Array.isArray(current)) {
    $savedSettingsPresets.set([]);
    return;
  }
  const normalized = current.flatMap((preset) => {
    const cleaned = cleanPreset(preset);
    return cleaned ? [cleaned] : [];
  });
  if (!same(current, normalized)) $savedSettingsPresets.set(normalized);
}
$savedSettingsPresets.listen(cleanupSavedPresets);

export function saveSettingsPreset(name: string): string | null {
  const trimmed = name.trim().slice(0, 80);
  if (!trimmed) return null;
  const presets = $savedSettingsPresets.get();
  const existing = presets.find(
    (preset) => preset.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase()
  );
  const settings = snapshotSettings();
  const id =
    existing?.id ??
    `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const preset: SavedSettingsPreset = {
    id,
    name: trimmed,
    createdAt: Date.now(),
    settings,
  };
  $savedSettingsPresets.set(
    existing
      ? presets.map((item) => (item.id === id ? preset : item))
      : [...presets, preset]
  );
  $selectedSettingsPresetId.set(id);
  return id;
}

export function loadSettingsPreset(id: string): void {
  if (id === DEFAULTS_PRESET_ID) {
    applyDefaultSettings();
    return;
  }
  const preset = $savedSettingsPresets.get().find((item) => item.id === id);
  if (!preset) return;
  applySettingsValues(preset.settings);
  $selectedSettingsPresetId.set(id);
}

export function applyDefaultSettings(): void {
  for (const [key, entry] of PersistedSettings) {
    if (EXCLUDED_KEYS.has(key)) continue;
    entry.unset();
  }
  $selectedSettingsPresetId.set(DEFAULTS_PRESET_ID);
}

/** The saved preset carrying `name` (case-insensitive), if saving would overwrite it. */
export function findPresetByName(name: string): SavedSettingsPreset | undefined {
  const needle = name.trim().toLocaleLowerCase();
  return $savedSettingsPresets
    .get()
    .find((preset) => preset.name.toLocaleLowerCase() === needle);
}

export function deleteSettingsPreset(id: string): void {
  $savedSettingsPresets.set(
    $savedSettingsPresets.get().filter((item) => item.id !== id)
  );
  if ($selectedSettingsPresetId.get() === id) $selectedSettingsPresetId.set(null);
}

const SHARE_PREFIX = "SLSP1:";
const encodeBase64Url = (value: string) =>
  btoa(unescape(encodeURIComponent(value)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
const decodeBase64Url = (value: string) =>
  decodeURIComponent(
    escape(
      atob(
        value.replace(/-/g, "+").replace(/_/g, "/") +
          "=".repeat((4 - (value.length % 4)) % 4)
      )
    )
  );

export function shareSettingsPreset(preset: SavedSettingsPreset): string {
  return `${SHARE_PREFIX}${encodeBase64Url(
    JSON.stringify({ name: preset.name, settings: preset.settings })
  )}`;
}

export function importSettingsPreset(code: string): string {
  if (code.length > 262_144) throw new Error("Preset code is too large.");
  if (!code.startsWith(SHARE_PREFIX))
    throw new Error("Not a Spicy Lyrics settings preset.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Url(code.slice(SHARE_PREFIX.length)));
  } catch {
    throw new Error("Preset code is invalid or damaged.");
  }
  const cleaned = cleanPreset({ ...(parsed as object), id: "import" });
  if (!cleaned || Object.keys(cleaned.settings).length === 0)
    throw new Error("Preset has no recognized settings.");
  const baseName = cleaned.name.trim() || "Imported Preset";
  const existing = new Set(
    $savedSettingsPresets.get().map((preset) => preset.name.toLocaleLowerCase())
  );
  let name = baseName.slice(0, 80);
  let suffix = 2;
  while (existing.has(name.toLocaleLowerCase()))
    name = `${baseName.slice(0, 80)} (${suffix++})`;
  const id = `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const preset: SavedSettingsPreset = {
    id,
    name,
    createdAt: Date.now(),
    settings: cleaned.settings,
  };
  $savedSettingsPresets.set([...$savedSettingsPresets.get(), preset]);
  applySettingsValues(preset.settings);
  $selectedSettingsPresetId.set(id);
  return name;
}

cleanupSavedPresets();
