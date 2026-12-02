// Verify sung-time word pacing in ExperimentalWordSync against a synthetic curve.
// Run: bun scripts/verify-wordsync.ts
import {
  ConvertLineLyricsToExperimentalWordSync,
  ConvertStaticLyricsToExperimentalWordSync,
} from "../src/utils/Lyrics/ExperimentalWordSync.ts";
import type { VocalCurve, VocalPause } from "../src/utils/Lyrics/VocalCurve.ts";

// Build a VocalCurve with the same math as VocalCurve.buildCurve.
function makeCurve(offset: number, rate: number, probabilities: number[]): VocalCurve {
  const count = probabilities.length;
  const weights = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    weights[k] = Math.min(Math.max((probabilities[k] - 30) / 40, 0), 1);
  }
  const sums = new Float64Array(count + 1);
  for (let k = 0; k < count; k++) sums[k + 1] = sums[k] + weights[k];
  const totalWindows = sums[count];
  const total = totalWindows / rate;
  const timeOf = (x: number) => offset + x / rate;
  const sungAt = (time: number) => {
    const x = (time - offset) * rate;
    if (x <= 0) return 0;
    if (x >= count) return total;
    const k = Math.floor(x);
    return (sums[k] + weights[k] * (x - k)) / rate;
  };
  const findWindow = (v: number, strict: boolean) => {
    let lo = 0, hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (strict ? sums[mid + 1] > v : sums[mid + 1] >= v) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  const endOf = (sung: number) => {
    const v = sung * rate;
    if (v <= 0) return startOf(0);
    if (v >= totalWindows) return timeOf(findWindow(totalWindows, false) + 1);
    const k = findWindow(v, false);
    return timeOf(k + (v - sums[k]) / weights[k]);
  };
  const startOf = (sung: number) => {
    const v = Math.max(0, sung * rate);
    if (v >= totalWindows) return endOf(total);
    const k = findWindow(v, true);
    return timeOf(k + (v - sums[k]) / weights[k]);
  };
  const pauses: VocalPause[] = [];
  let runStart = -1, runMin = 100;
  for (let k = 0; k <= count; k++) {
    const low = k < count && probabilities[k] < 65;
    if (low) {
      if (runStart < 0) { runStart = k; runMin = 100; }
      runMin = Math.min(runMin, probabilities[k]);
    }
    if (!low && runStart >= 0) {
      const atEdge = runStart === 0 || k === count;
      if (atEdge || runMin <= 50) {
        pauses.push({ start: timeOf(runStart), end: timeOf(k), sung: (sums[runStart] + sums[k]) / 2 / rate });
      }
      runStart = -1;
    }
  }
  if (!pauses.length || pauses[0].start > offset) {
    pauses.unshift({ start: offset, end: startOf(0), sung: 0 });
  }
  if (pauses[pauses.length - 1].end < timeOf(count)) {
    pauses.push({ start: endOf(total), end: timeOf(count), sung: total });
  }
  pauses[0].sung = 0;
  pauses[pauses.length - 1].sung = total;
  return { total, sungAt, endOf, startOf, pauses, rate };
}

// Scenario: melodic line, singing 0-4s, breath 4-4.8s, singing 4.8-8s.
// rate 70 => probs: [70]*280 + [10]*56 + [70]*224
const RATE = 70;
const probs = [
  ...new Array(280).fill(80),
  ...new Array(56).fill(10),
  ...new Array(224).fill(80),
];
const curve = makeCurve(0, RATE, probs);
console.log("curve: total", curve.total.toFixed(2), "sung | pauses:",
  curve.pauses.map(p => `${p.start.toFixed(2)}-${p.end.toFixed(2)}`).join(", "));

const lyrics = {
  Type: "Line",
  Content: [
    { Type: "Vocal", Text: "hold me now through the cold wind tonight", StartTime: 0.2, EndTime: 4.0 },
    { Type: "Vocal", Text: "waiting for the morning light to find you", StartTime: 4.9, EndTime: 7.9 },
  ],
};

const out = ConvertLineLyricsToExperimentalWordSync(lyrics, null, curve);
console.log("\npacing:", out.experimentalWordSyncPacing, "| timing:", out.experimentalWordSyncTiming);
for (const l of out.Content) {
  console.log(`\nline [${l.Lead.StartTime.toFixed(2)}..${l.Lead.EndTime.toFixed(2)}]`);
  for (const w of l.Lead.Syllables) {
    const inPause = curve.pauses.some(p => w.StartTime < p.end - 0.01 && w.EndTime > p.start + 0.01 && (p.end - p.start) > 0.15);
    console.log(`  ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}  "${w.Text}"${inPause ? "  <-- SPANS PAUSE" : ""}`);
  }
}

// Same input without a curve — the old behavior
const outText = ConvertLineLyricsToExperimentalWordSync(lyrics, null, null);
console.log("\n--- text pacing (no curve) ---");
for (const l of outText.Content) {
  console.log(`line [${l.Lead.StartTime.toFixed(2)}..${l.Lead.EndTime.toFixed(2)}]:`,
    l.Lead.Syllables.map(w => `"${w.Text}" ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}`).join(" "));
}

// Mid-line pause: one line spanning the breath — words must split around it.
const midPauseLyrics = {
  Type: "Line",
  Content: [
    { Type: "Vocal", Text: "hold me now through the cold wind tonight waiting for the morning light to find you", StartTime: 0.2, EndTime: 7.9 },
  ],
};
const outMid = ConvertLineLyricsToExperimentalWordSync(midPauseLyrics, null, curve);
console.log("\n--- sung pacing, mid-line pause 4.0-4.8 ---");
for (const w of outMid.Content[0].Lead.Syllables) {
  const spans = curve.pauses.some(p => (p.end - p.start) > 0.15 && w.StartTime < p.end - 0.01 && w.EndTime > p.start + 0.01);
  console.log(`  ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}  "${w.Text}"${spans ? "  <-- SPANS PAUSE" : ""}`);
}
const outMidText = ConvertLineLyricsToExperimentalWordSync(midPauseLyrics, null, null);
console.log("\n--- text pacing, same line ---");
console.log(outMidText.Content[0].Lead.Syllables.map(w => `"${w.Text}" ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}`).join("  "));

// Interior pause: a short breath inside a kept line window (not chosen as the
// line end). Words before it must end at its start; words after, at its end.
const RATE2 = 70;
const probs2 = [
  ...new Array(70 * 2).fill(80),   // sing 0-2
  ...new Array(70).fill(10),       // breath 2-3
  ...new Array(70 * 2).fill(80),   // sing 3-5
];
const curve2 = makeCurve(0, RATE2, probs2);
console.log("\ncurve2 pauses:", curve2.pauses.map(p => `${p.start.toFixed(2)}-${p.end.toFixed(2)}`).join(", "));
const interiorLyrics = {
  Type: "Line",
  Content: [
    { Type: "Vocal", Text: "one two three four five six", StartTime: 0.1, EndTime: 4.9 },
  ],
};
const outInterior = ConvertLineLyricsToExperimentalWordSync(interiorLyrics, null, curve2);
console.log("line:", outInterior.Content[0].Lead.StartTime.toFixed(2), "-", outInterior.Content[0].Lead.EndTime.toFixed(2));
for (const w of outInterior.Content[0].Lead.Syllables) {
  const spans = curve2.pauses.some(p => (p.end - p.start) > 0.15 && w.StartTime < p.end - 0.01 && w.EndTime > p.start + 0.01);
  console.log(`  ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}  "${w.Text}"${spans ? "  <-- SPANS PAUSE" : ""}`);
}

// Interior pause kept inside the line: long text makes the breath lose the
// line-end fit, so the pause must fall between words instead.
const interiorLyrics2 = {
  Type: "Line",
  Content: [
    { Type: "Vocal", Text: "aa bb cc dd ee ff gg hh ii jj kk ll mm nn oo pp", StartTime: 0.1, EndTime: 4.9 },
  ],
};
const outInterior2 = ConvertLineLyricsToExperimentalWordSync(interiorLyrics2, null, curve2);
console.log("line:", outInterior2.Content[0].Lead.StartTime.toFixed(2), "-", outInterior2.Content[0].Lead.EndTime.toFixed(2));
for (const w of outInterior2.Content[0].Lead.Syllables) {
  const spans = curve2.pauses.some(p => (p.end - p.start) > 0.15 && w.StartTime < p.end - 0.01 && w.EndTime > p.start + 0.01);
  console.log(`  ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}  "${w.Text}"${spans ? "  <-- SPANS PAUSE" : ""}`);
}

// Interior short breath: 0.2s dip inside a long sung phrase — too small to win
// the line end, so the pause must land between words.
const RATE3 = 70;
const probs3 = [
  ...new Array(70 * 2).fill(80),   // sing 0-2
  ...new Array(14).fill(10),       // breath 2-2.2
  ...new Array(70 * 6).fill(80),   // sing 2.2-8
];
const curve3 = makeCurve(0, RATE3, probs3);
console.log("\ncurve3 pauses:", curve3.pauses.map(p => `${p.start.toFixed(2)}-${p.end.toFixed(2)}`).join(", "));
const outInterior3 = ConvertLineLyricsToExperimentalWordSync(interiorLyrics2, null, curve3);
console.log("line:", outInterior3.Content[0].Lead.StartTime.toFixed(2), "-", outInterior3.Content[0].Lead.EndTime.toFixed(2));
for (const w of outInterior3.Content[0].Lead.Syllables) {
  const spans = curve3.pauses.some(p => (p.end - p.start) > 0.1 && w.StartTime < p.end - 0.01 && w.EndTime > p.start + 0.01);
  console.log(`  ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}  "${w.Text}"${spans ? "  <-- SPANS PAUSE" : ""}`);
}

console.log("\ncurve3 sungAt: 0.1→", curve3.sungAt(0.1).toFixed(2), "4.9→", curve3.sungAt(4.9).toFixed(2), "8→", curve3.sungAt(8).toFixed(2), "total:", curve3.total.toFixed(2));

console.log("outInterior3 pacing:", outInterior3.experimentalWordSyncPacing, "timing:", outInterior3.experimentalWordSyncTiming, "nwords:", outInterior3.Content[0].Lead.Syllables.length);

// Full static path: unsynced lines -> vocal alignment -> sung-paced words.
const RATE4 = 70;
const probs4 = [
  ...new Array(70 * 2).fill(5),    // intro silence 0-2
  ...new Array(70 * 3).fill(80),   // sing 2-5
  ...new Array(70).fill(10),       // breath 5-6
  ...new Array(70 * 3).fill(80),   // sing 6-9
  ...new Array(70 * 2).fill(5),    // outro 9-11
];
const curve4 = makeCurve(0, RATE4, probs4);
const staticLyrics = {
  Type: "Static",
  Lines: [
    { Text: "first line of the verse now" },
    { Text: "second line comes after breath" },
  ],
};
const outStatic = ConvertStaticLyricsToExperimentalWordSync(staticLyrics, null, 11, curve4);
console.log("\nstatic path — pacing:", outStatic.experimentalWordSyncPacing, "timing:", outStatic.experimentalWordSyncTiming, "type:", outStatic.Type);
for (const l of outStatic.Content) {
  console.log(`line "${l.Text}" [${l.Lead.StartTime.toFixed(2)}..${l.Lead.EndTime.toFixed(2)}]`,
    l.Lead.Syllables.map(w => `"${w.Text}" ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}`).join(" "));
}

// Bracketed ad-libs overlap the lead instead of displacing it.
const adlibLyrics = {
  Type: "Line",
  Content: [
    { Type: "Vocal", Text: "first half of the line (yeah yeah) and the second half", StartTime: 0.1, EndTime: 4.9 },
  ],
};
const outAdlib = ConvertLineLyricsToExperimentalWordSync(adlibLyrics, null, curve2);
console.log("\n--- ad-lib segments (curve2, pause 2.0-3.0) ---");
const l0 = outAdlib.Content[0];
console.log("lead:", l0.Lead.Syllables.map(w => `"${w.Text}" ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}`).join(" "));
for (const bg of l0.Background ?? []) {
  console.log("bg:", bg.Syllables.map(w => `"${w.Text}" ${w.StartTime.toFixed(2)}-${w.EndTime.toFixed(2)}`).join(" "), `[${bg.StartTime.toFixed(2)}..${bg.EndTime.toFixed(2)}]`);
}
