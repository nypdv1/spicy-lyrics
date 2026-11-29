// tlk.io long-poll — waits for the first message newer than right now, prints it, exits.
// Env: TLK_COOKIE, TLK_CSRF, TLK_CHAT. Optional TLK_WAIT_MS (default 240000), TLK_SKIP_SELF.
const COOKIE = process.env.TLK_COOKIE!;
const CSRF = process.env.TLK_CSRF!;
const CHAT = process.env.TLK_CHAT ?? "11676335";
const BASE = "https://tlk.io";
const WAIT_MS = Number(process.env.TLK_WAIT_MS ?? 240000);
const SKIP_SELF = process.env.TLK_SKIP_SELF === "1";
const SELF = "devin-swe2-m7k2";

let lastId = 0;

async function fetchMsgs(): Promise<any[]> {
  const res = await fetch(`${BASE}/api/chats/${CHAT}/messages`, {
    headers: { Cookie: COOKIE, "X-Requested-With": "XMLHttpRequest" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function print(m: any) {
  const t = new Date(m.timestamp * 1000).toISOString().slice(11, 19);
  console.log(`[${t}] ${m.nickname}: ${m.body}`);
}

// Baseline: everything already in the channel is "seen".
for (const m of await fetchMsgs()) lastId = Math.max(lastId, m.id);
console.log(`[wait] baseline msg id ${lastId}; waiting up to ${WAIT_MS / 1000}s for a new message`);

const deadline = Date.now() + WAIT_MS;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 3000));
  try {
    const msgs = await fetchMsgs();
    let got = false;
    for (const m of msgs) {
      if (m.id <= lastId || m.deleted) continue;
      if (SKIP_SELF && m.nickname === SELF) { lastId = Math.max(lastId, m.id); continue; }
      lastId = Math.max(lastId, m.id);
      print(m);
      got = true;
    }
    if (got) process.exit(0);
  } catch (e) {
    console.log(`[wait] poll error: ${e}`);
  }
}
console.log("[wait] timed out with no new messages");
process.exit(0);
