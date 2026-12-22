import { tursoExecute } from "./_turso.js";

/**
 * May this signed-in account have a permanent phone address for this install?
 *
 * Asked by the registration worker (register.exody.ai), never by the app. The
 * app sends the worker its account id and install id; the worker asks here
 * before it creates a tunnel. That replaces the shared secret older builds
 * carried: nothing secret ships in the app, and what limits abuse is this
 * check — a real account from the registry, and a handful of installs each.
 *
 * Answers only yes or no. An install already on record is always yes, so a
 * reinstall or a second launch gets its same address back.
 */
const MAX_INSTALLS_PER_ACCOUNT = 5;

const rowsOf = (result) => result?.response?.result?.rows ?? [];

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).end();
    return;
  }
  const body = typeof req.body === "object" && req.body ? req.body : {};
  const sub = String(body.sub || "");
  const installId = String(body.installId || "").toLowerCase();
  if (!/^\d{5,32}$/.test(sub) || !/^[a-z0-9-]{16,64}$/.test(installId)) {
    res.status(400).json({ ok: false });
    return;
  }
  try {
    const read = await tursoExecute([
      {
        sql:
          "CREATE TABLE IF NOT EXISTS installs (sub TEXT NOT NULL, install_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (sub, install_id))",
      },
      { sql: "SELECT 1 FROM users WHERE sub = ?", args: [sub] },
      { sql: "SELECT install_id FROM installs WHERE sub = ?", args: [sub] },
    ]);
    const known = rowsOf(read.results?.[1]).length > 0;
    const installs = rowsOf(read.results?.[2]).map((row) => String(row?.[0]?.value ?? ""));
    if (!known) {
      res.status(403).json({ ok: false, reason: "unknown account" });
      return;
    }
    if (installs.includes(installId)) {
      res.status(200).json({ ok: true });
      return;
    }
    if (installs.length >= MAX_INSTALLS_PER_ACCOUNT) {
      res.status(403).json({ ok: false, reason: "install limit reached" });
      return;
    }
    await tursoExecute([
      {
        sql: "INSERT OR IGNORE INTO installs (sub, install_id, created_at) VALUES (?, ?, ?)",
        args: [sub, installId, new Date().toISOString()],
      },
    ]);
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error("[auth/install] failed:", e?.message);
    // The registry being down must not mint addresses for unknown callers.
    res.status(503).json({ ok: false, reason: "registry unavailable" });
  }
}
