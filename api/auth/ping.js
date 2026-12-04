import { tursoExecute } from "./_turso.js";

/**
 * Launch heartbeat: the app reports "this signed-in user opened the app"
 * so the owner sees real USAGE, not just downloads. Fire-and-forget on the
 * app side; UPDATE-only here so a heartbeat can never mint a user row —
 * accounts are created exclusively by the verified callback.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).end();
    return;
  }
  const body = typeof req.body === "object" && req.body ? req.body : {};
  const sub = String(body.sub || "");
  // This endpoint is unauthenticated; whatever it stores is shown in the
  // registry, so only a plain version / platform token is ever kept.
  const plain = (v) => (/^[\w.+-]{1,32}$/.test(String(v || "")) ? String(v) : "");
  const version = plain(body.appVersion);
  const platform = plain(body.platform);
  if (!/^\d{5,32}$/.test(sub)) {
    res.status(400).json({ ok: false });
    return;
  }
  try {
    await tursoExecute([
      {
        sql: "UPDATE users SET last_seen_at = ?, launches = launches + 1, app_version = ?, platform = ? WHERE sub = ?",
        args: [new Date().toISOString(), version, platform, sub],
      },
    ]);
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error("[auth/ping] failed:", e?.message);
    res.status(200).json({ ok: false });
  }
}
