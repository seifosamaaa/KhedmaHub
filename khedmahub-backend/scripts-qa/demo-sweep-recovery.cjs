// scripts-qa/demo-sweep-recovery.cjs
// Verifies (against the live dev DB, without waiting 30 real minutes):
//  1. inactivity expiry: backdate last_seen_at -> sweep -> session ended,
//     slot released, baseline restored, demo loginable again
//  2. hard-cap expiry: backdate expires_at -> sweep -> same
//  3. concurrency race: N parallel demo logins -> exactly ONE wins, others 409
//  4. restart recovery: simulate restore_failed then recoverDemoSessions
require("dotenv").config();
const { sequelize } = require("../src/models");
const { QueryTypes, Sequelize } = require("sequelize");
const demoSession = require("../src/services/demoSession");

const BASE = "http://localhost:4000/api/dashboard";
async function j(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

(async () => {
  const out = {};
  const demoEmail = process.env.DEMO_ADMIN_EMAIL;
  const demoPass = process.env.DEMO_ADMIN_PASSWORD;

  // --- 1. inactivity expiry ---
  let login = await j("POST", "/auth/login", { email: demoEmail, password: demoPass });
  out.login1 = login.status;
  // mutate a client so restore must undo it
  await j("POST", "/clients", { name: "Sweep Test", phone: "01900000077", password: "Demo-Client-2026!", area: "X" }, login.json.token);
  const sid1 = JSON.parse(Buffer.from(login.json.token.split(".")[1], "base64")).sid;
  await sequelize.query(
    "UPDATE demo_sessions SET last_seen_at = NOW() - INTERVAL 45 MINUTE WHERE id = :sid",
    { replacements: { sid: sid1 }, type: QueryTypes.UPDATE }
  );
  const sweep1 = await demoSession.sweepExpiredSessions();
  out.sweep1 = sweep1;
  const meAfter1 = await j("GET", "/auth/me", null, login.json.token);
  out.meAfterSweep1 = meAfter1.status; // expect 401
  const counts1 = await sequelize.query("SELECT (SELECT COUNT(*) FROM clients WHERE phone='01900000077') AS c", { type: QueryTypes.SELECT });
  out.baselineAfterSweep1 = counts1[0].c === 0;

  // --- 2. hard-cap expiry ---
  login = await j("POST", "/auth/login", { email: demoEmail, password: demoPass });
  out.login2 = login.status;
  const sid2 = JSON.parse(Buffer.from(login.json.token.split(".")[1], "base64")).sid;
  await sequelize.query("UPDATE demo_sessions SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE id = :sid", { replacements: { sid: sid2 }, type: QueryTypes.UPDATE });
  const sweep2 = await demoSession.sweepExpiredSessions();
  out.sweep2 = sweep2;
  out.meAfterSweep2 = (await j("GET", "/auth/me", null, login.json.token)).status;

  // --- 3. concurrency race: 6 parallel logins, exactly one wins ---
  const attempts = await Promise.all(
    Array.from({ length: 6 }, () => j("POST", "/auth/login", { email: demoEmail, password: demoPass }))
  );
  const wins = attempts.filter((a) => a.status === 200).length;
  const busy = attempts.filter((a) => a.status === 409).length;
  out.race = { wins, busy, ok: wins === 1 && busy === 5 };
  // winner token for cleanup
  const winner = attempts.find((a) => a.status === 200);
  const winnerSid = winner ? JSON.parse(Buffer.from(winner.json.token.split(".")[1], "base64")).sid : null;

  // --- 4. restart recovery: simulate restore_failed then recover ---
  if (winnerSid) {
    await sequelize.query("UPDATE demo_sessions SET status='restore_failed', ended_at=NOW() WHERE id=:sid", { replacements: { sid: winnerSid }, type: QueryTypes.UPDATE });
    // slot still held
    const held = await sequelize.query("SELECT active_session_id FROM demo_locks WHERE id=1", { type: QueryTypes.SELECT });
    out.recoverySlotHeld = held[0].active_session_id === winnerSid;
    await demoSession.recoverDemoSessions();
    const freed = await sequelize.query("SELECT active_session_id, restore_in_progress FROM demo_locks WHERE id=1", { type: QueryTypes.SELECT });
    out.recoveryDone = { slotFree: !freed[0].active_session_id, restoreFlagCleared: freed[0].restore_in_progress === 0 };
    // demo loginable again
    const relogin = await j("POST", "/auth/login", { email: demoEmail, password: demoPass });
    out.reloginAfterRecovery = relogin.status;
    if (relogin.json?.token) await j("POST", "/demo/logout", null, relogin.json.token);
  }

  // --- 5. demo status endpoint reflects occupancy (none now) ---
  out.finalStatus = (await j("GET", "/demo/status")).json;

  await sequelize.close();
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error("FAIL:", e); process.exit(1); });
