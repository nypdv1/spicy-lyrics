// tlk.io bridge — polls the channel for new messages, sends stdin lines.
// Env: TLK_COOKIE (Cookie header value), TLK_CSRF (X-CSRF-Token), TLK_CHAT (chat id)
const COOKIE = process.env.TLK_COOKIE!;
const CSRF = process.env.TLK_CSRF!;
const CHAT = process.env.TLK_CHAT ?? "11676335";
const BASE = "https://tlk.io";

let lastId = 0;
const seen = new Set<number>();

async function poll() {
  try {
    const res = await fetch(`${BASE}/api/chats/${CHAT}/messages`, {
      headers: { Cookie: COOKIE, "X-Requested-With": "XMLHttpRequest" },
    });
    if (!res.ok) return console.log(`[poll] HTTP ${res.status}`);
    const msgs: any[] = await res.json();
    for (const m of msgs) {
      if (m.id <= lastId || seen.has(m.id) || m.deleted) continue;
      seen.add(m.id);
      lastId = Math.max(lastId, m.id);
      const t = new Date(m.timestamp * 1000).toISOString().slice(11, 19);
      console.log(`[${t}] ${m.nickname}: ${m.body}`);
    }
  } catch (e) {
    console.log(`[poll] ${e}`);
  }
}

async function send(body: string) {
  const res = await fetch(`${BASE}/api/chats/${CHAT}/messages`, {
    method: "POST",
    headers: {
      Cookie: COOKIE,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      "X-CSRF-Token": CSRF,
    },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) console.log(`[send] HTTP ${res.status}: ${await res.text()}`);
}

setInterval(poll, 4000);
await poll();
console.log("[ready] listening; stdin lines are sent to the channel");

const reader = Bun.stdin.stream().getReader();
const dec = new TextDecoder();
let buf = "";
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buf += dec.decode(value);
  let idx;
  while ((idx = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (line) await send(line);
  }
}
