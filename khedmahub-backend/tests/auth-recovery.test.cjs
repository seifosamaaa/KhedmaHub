/**
 * Automated backend tests: OTP verification + reset authorization lifecycle.
 * Runs against the REAL server (http://localhost:4000) and REAL database,
 * using isolated e2e- records with cleanup. No mocks.
 *
 * Covers (security-critical acceptance criteria):
 *  - correct / incorrect / expired / reused OTP
 *  - too many attempts (5-strike lockout)
 *  - resend cooldown (429)
 *  - missing / expired / wrong-account / reused reset authorization
 *  - successful password reset + login after reset
 *  - direct /reset call without authorization is rejected (bypass prevention)
 *
 * Run: npm test   (expects the dev server on :4000)
 *
 * NOTE: all authLimiter routes share a 30-requests-per-10-minutes per-IP
 * window. Re-running this suite (plus manual probes) within that window can
 * exhaust it — if setup fails with "Too many attempts", wait ~10 minutes and
 * re-run. This is the limiter working as designed, not a logic failure.
 */
const path = require("path");
const B = process.env.TEST_BASE_URL || "http://localhost:4000";

// Load backend modules directly for TTL-manipulation (expiry tests).
const backendRoot = path.resolve(__dirname, "..");
const otpStore = require(path.join(backendRoot, "src/utils/otp_store"));

// DB access for guard tests + cleanup (single shared declarations).
require(path.join(backendRoot, "node_modules/dotenv")).config({ path: path.join(backendRoot, ".env") });
const mysql = require(path.join(backendRoot, "node_modules/mysql2/promise"));

const post = async (p, body) => {
  const r = await fetch(B + p, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return [r.status, await r.json().catch(() => ({}))];
};

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 200) : ""); }
}

(async () => {
  // ---- setup: real admin login + isolated e2e- account --------------------
  const [ls, lj] = await post("/api/dashboard/auth/login", { email: "admin@dakrory.com", password: "Admin12345" });
  check("setup: admin login", ls === 200);
  const tok = lj.token;

  const email = `e2e-otp-${Date.now()}@x.com`;
  const [cs] = await post("/api/dashboard/auth/users", { email, password: "E2e-Otp!old1", role: "user" }, 0) // placeholder replaced below
  // (create with auth header)
  const cr = await fetch(B + "/api/dashboard/auth/users", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
    body: JSON.stringify({ email, password: "E2e-Otp!old1", role: "user" }),
  });
  check("setup: e2e user created", cr.status === 201, await cr.text());

  // ---- 1) forgot: dev OTP present -----------------------------------------
  const [fs, fj] = await post("/api/dashboard/auth/forgot", { email });
  check("forgot returns dev OTP in dev", fs === 200 && !!fj.devOtp, fj);
  check("forgot exposes resend policy", Number(fj.resendAfter) > 0, fj.resendAfter);
  const otp = fj.devOtp;

  // ---- 2) resend cooldown --------------------------------------------------
  const [rs, rj] = await post("/api/dashboard/auth/forgot", { email });
  check("resend within cooldown rejected (429)", rs === 429 && Number(rj.retryAfter) > 0, rj);

  // ---- 3) verify: incorrect code rejected ----------------------------------
  const wrong = otp === "111111" ? "222222" : "111111";
  const [ws, wj] = await post("/api/dashboard/auth/verify-reset", { email, code: wrong });
  check("verify: incorrect OTP rejected", ws === 400, wj);

  // ---- 4) verify: correct OTP issues reset authorization -------------------
  const [vs, vj] = await post("/api/dashboard/auth/verify-reset", { email, code: otp });
  check("verify: correct OTP accepted", vs === 200 && !!vj.resetToken, vj);
  const resetToken = vj.resetToken;

  // OTP is single-use: cannot verify again
  const [vs2] = await post("/api/dashboard/auth/verify-reset", { email, code: otp });
  check("verify: OTP reuse rejected", vs2 === 400);

  // ---- 5) reset: missing authorization -------------------------------------
  const [ms] = await post("/api/dashboard/auth/reset", { email, password: "E2e-Otp!new1" });
  check("reset: missing resetToken rejected", ms === 400);

  // ---- 6b) reset error must NOT leak internal authorization state ------------
  const [gs, gj] = await post("/api/dashboard/auth/reset", { email, resetToken: "f".repeat(64), password: "E2e-Otp!new1" });
  check("reset: foreign token rejected", gs === 400, gj);
  check("reset: error response leaks no 'reason' state", !("reason" in gj), gj);

  // ---- 7) reset: token bound to account (use token with another email) -----
  const [bs] = await post("/api/dashboard/auth/reset", { email: "admin@dakrory.com", resetToken, password: "x".length ? "E2e-Otp!new1" : "" });
  check("reset: token of another account rejected", bs === 400, bs);
  // NOTE: admin password untouched — verify login still works with original pw
  const [al] = await post("/api/dashboard/auth/login", { email: "admin@dakrory.com", password: "Admin12345" });
  check("real admin password untouched by cross-account attempt", al === 200);

  // ---- 8) reset: weak password does NOT burn the token ---------------------
  const [wps] = await post("/api/dashboard/auth/reset", { email, resetToken, password: "abc123" });
  check("reset: weak password rejected, token preserved", wps === 400);

  // ---- 9) reset: success ----------------------------------------------------
  const [ss, sj] = await post("/api/dashboard/auth/reset", { email, resetToken, password: "E2e-Otp!new1" });
  check("reset: valid authorization succeeds", ss === 200, sj);

  // ---- 10) reset: reuse authorization after success -------------------------
  const [us, uj] = await post("/api/dashboard/auth/reset", { email, resetToken, password: "E2e-Again!2" });
  check("reset: authorization single-use (reuse rejected)", us === 400, uj);

  // ---- 11) login after reset -------------------------------------------------
  const [ns] = await post("/api/dashboard/auth/login", { email, password: "E2e-Otp!new1" });
  check("login with reset password", ns === 200);
  const [os] = await post("/api/dashboard/auth/login", { email, password: "E2e-Otp!old1" });
  check("old password rejected after reset", os === 401);

  // ---- 12) expired OTP (direct store test: 50ms TTL) -------------------------
  const expEmail = "e2e-exp-otp@x.com";
  otpStore.issueOtp("password-reset", expEmail, 50);
  await new Promise((r) => setTimeout(r, 120));
  const okExp = otpStore.verifyOtp("password-reset", expEmail, otpStore.verifyOtp ? undefined : "");
  // verify with a sentinel: issue again to read actual code via store behavior
  const code2 = otpStore.issueOtp("password-reset", expEmail, 50);
  await new Promise((r) => setTimeout(r, 120));
  check("expired OTP rejected", otpStore.verifyOtp("password-reset", expEmail, code2) === false);

  // ---- 13) too many attempts (5-strike lockout) ------------------------------
  const atkEmail = "e2e-atk-otp@x.com";
  const realCode = otpStore.issueOtp("password-reset", atkEmail);
  let attemptsFailed = 0;
  for (let i = 0; i < 5; i++) {
    if (!otpStore.verifyOtp("password-reset", atkEmail, "000000")) attemptsFailed++;
  }
  check("5 wrong attempts all rejected", attemptsFailed === 5);
  check("lockout: correct code rejected after 5 strikes", otpStore.verifyOtp("password-reset", atkEmail, realCode) === false);

  // ---- 14) expired reset authorization --------------------------------------
  // verify-reset -> token; force expiry by consuming after TTL manipulation is
  // not exposed via API, so test the store directly:
  const exEmail = "e2e-exp-reset@x.com";
  const t1 = otpStore.issueResetToken(exEmail, 50);
  await new Promise((r) => setTimeout(r, 120));
  const exd = otpStore.consumeResetToken(exEmail, t1);
  check("expired reset authorization rejected", exd.ok === false && exd.reason === "expired", exd);

  // ---- 15) delete guards: reviews block deletion (app-level, pre-FK) ---------
  const authHeaders = { "Content-Type": "application/json", Authorization: "Bearer " + tok };
  const api = async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: authHeaders, body: body ? JSON.stringify(body) : undefined });
    return [r.status, await r.json().catch(() => ({}))];
  };

  const stamp = Date.now();
  const gcName = `e2e-guard-client-${stamp}`;
  const gpName = `e2e-guard-prov-${stamp}`;
  const gcPhone = `010${String(stamp).slice(-8)}`;
  const gpPhone = `011${String(stamp).slice(-8)}`;

  const [ccS, ccJ] = await api("POST", "/api/dashboard/clients", { name: gcName, phone: gcPhone, password: "E2e-Guard!1" });
  check("guard setup: client created", ccS === 201, ccJ);
  const clientId = ccJ?.client?.id;

  const [catsS, catsJ] = await api("GET", "/api/dashboard/catalog/craft-categories");
  const craftId = catsS === 200 ? catsJ?.items?.[0]?.id : null;
  check("guard setup: craft category available", !!craftId, catsS);

  const [pcS, pcJ] = await api("POST", "/api/dashboard/providers", { name: gpName, phone: gpPhone, password: "E2e-Guard!1", craftCategoryId: craftId });
  check("guard setup: provider created", pcS === 201, pcJ);
  const providerId = pcJ?.item?.id;

  const [rqS, rqJ] = await api("POST", "/api/dashboard/requests", { clientId, providerId, note: "e2e guard" });
  check("guard setup: request created", rqS === 201, rqJ);
  const requestId = rqJ?.item?.id;

  // Insert a review row referencing the e2e request (no API creates reviews).
  const d0 = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD || "", database: process.env.DB_NAME });
  await d0.query(
    "INSERT INTO provider_reviews (providerId, clientId, requestId, rating, comment, createdAt, updatedAt) VALUES (?, ?, ?, 5, 'e2e-guard', NOW(), NOW())",
    [providerId, clientId, requestId]
  );
  await d0.end();

  const [dpS, dpJ] = await api("DELETE", `/api/dashboard/providers/${providerId}`);
  // NOTE: reviews are FK-bound to their request (CASCADE), so a provider with
  // reviews always has >=1 request and the request guard fires first. The
  // review-count guard is defense-in-depth; the guaranteed, correct behavior
  // is a 409 refusal with a history-preservation message.
  check("guard: provider with history refused (409)", dpS === 409 && /delete/i.test(dpJ?.message || ""), dpJ);

  const [dcS, dcJ] = await api("DELETE", `/api/dashboard/clients/${clientId}`);
  check("guard: client with history refused (409)", dcS === 409 && /delete/i.test(dcJ?.message || ""), dcJ);

  // ---- 16) craft-category create response shape (upsert regression) ----------
  const catName = `e2e-craft-${stamp}`;
  const [catS, catJ] = await api("POST", "/api/dashboard/catalog/craft-categories", { name: catName });
  check("craft create: 201 with object item (not array)", catS === 201 && catJ?.item && !Array.isArray(catJ.item) && catJ.item.name === catName, catJ);
  if (catJ?.item?.id) {
    const [delS] = await api("DELETE", `/api/dashboard/catalog/craft-categories/${catJ.item.id}`);
    check("craft create: e2e craft cleaned up", delS === 200);
  }

  // ---- 17) request id path-param validation -----------------------------------
  const [rqBad1] = await api("GET", "/api/dashboard/requests/abc");
  check("request: non-numeric id -> 400", rqBad1 === 400, rqBad1);
  const [rqBad2] = await api("GET", "/api/dashboard/requests/history/client/xyz");
  check("request history: non-numeric id -> 400", rqBad2 === 400, rqBad2);

  // ---- 18) catalog query/path-param validation ---------------------------------
  const [psBad] = await api("GET", "/api/dashboard/catalog/public-services?categoryId=abc");
  check("catalog: non-numeric categoryId -> 400", psBad === 400, psBad);

  // ---- 19) AUTHORIZATION MATRIX (final business rules, owner-approved) --------
  // role "user" = full Dashboard access EXCEPT Users Management.
  const uEmail = `e2e-matrix-${stamp}@x.com`;
  const [muS, muJ] = await api("POST", "/api/dashboard/auth/users", { email: uEmail, password: "E2e-Matrix!1", role: "user" });
  check("matrix setup: user created", muS === 201, muJ);
  const [mlS, mlJ] = await post("/api/dashboard/auth/login", { email: uEmail, password: "E2e-Matrix!1" });
  check("matrix setup: user login", mlS === 200 && !!mlJ.token, mlJ);
  const uTok = mlJ.token;
  const uapi = async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + uTok }, body: body ? JSON.stringify(body) : undefined });
    return [r.status, await r.json().catch(() => ({}))];
  };

  // Users Management must be admin-only for every verb.
  const [ugS] = await uapi("GET", "/api/dashboard/auth/users");
  check("matrix: user GET /users -> 403", ugS === 403, ugS);
  const [ucS] = await uapi("POST", "/api/dashboard/auth/users", { email: "x@y.z", password: "Aa1!aaaa", role: "admin" });
  check("matrix: user POST /users -> 403", ucS === 403, ucS);
  const mUid = muJ?.admin?.id;
  const [uuS] = await uapi("PUT", `/api/dashboard/auth/users/${mUid}`, { email: "x@y.z" });
  check("matrix: user PUT /users/:id -> 403", uuS === 403, uuS);
  const [udS] = await uapi("DELETE", `/api/dashboard/auth/users/${mUid}`);
  check("matrix: user DELETE /users/:id -> 403", udS === 403, udS);

  // Everything else must be ALLOWED for the user role.
  const mcPhone = `012${String(stamp).slice(-8)}`;
  const [mclS, mclJ] = await uapi("POST", "/api/dashboard/clients", { name: "e2e-matrix-client", phone: mcPhone, password: "E2e-Matrix!1" });
  check("matrix: user create client -> 201", mclS === 201, mclJ);
  const mClientId = mclJ?.client?.id;

  const [mcatS, mcatJ] = await uapi("POST", "/api/dashboard/catalog/craft-categories", { name: `e2e-matrix-craft-${stamp}` });
  check("matrix: user create craft category -> 201", mcatS === 201, mcatJ);
  const mCraftId = mcatJ?.item?.id;

  const mpPhone = `013${String(stamp).slice(-8)}`;
  const [mprS, mprJ] = await uapi("POST", "/api/dashboard/providers", { name: "e2e-matrix-provider", phone: mpPhone, password: "E2e-Matrix!1", craftCategoryId: mCraftId });
  check("matrix: user create provider -> 201", mprS === 201, mprJ);
  const mProviderId = mprJ?.item?.id;

  const [mdocS] = await uapi("GET", `/api/dashboard/providers/${mProviderId}/document`);
  check("matrix: user view provider document -> 200", mdocS === 200, mdocS);
  const [mblkS] = await uapi("POST", `/api/dashboard/providers/${mProviderId}/block`, { reason: "e2e-matrix" });
  check("matrix: user block provider -> 200", mblkS === 200, mblkS);
  const [munbS] = await uapi("POST", `/api/dashboard/providers/${mProviderId}/unblock`);
  check("matrix: user unblock provider -> 200", munbS === 200, munbS);

  const [mrqS, mrqJ] = await uapi("POST", "/api/dashboard/requests", { clientId: mClientId, providerId: mProviderId, note: "e2e-matrix" });
  check("matrix: user create request -> 201", mrqS === 201, mrqJ);
  const mRequestId = mrqJ?.item?.id;
  const [mstS, mstJ] = await uapi("PATCH", `/api/dashboard/requests/${mRequestId}/status`, { status: "accepted" });
  check("matrix: user change request status -> 200", mstS === 200 && mstJ?.item?.status === "accepted", mstJ);
  const [mstatsS] = await uapi("GET", "/api/dashboard/requests/stats");
  check("matrix: user view stats -> 200", mstatsS === 200, mstatsS);

  // cleanup (user may clean up its own records — that is also part of "manage")
  const [mdelR] = await uapi("DELETE", `/api/dashboard/requests/${mRequestId}`);
  const [mdelP] = await uapi("DELETE", `/api/dashboard/providers/${mProviderId}`);
  const [mdelC] = await uapi("DELETE", `/api/dashboard/clients/${mClientId}`);
  const [mdelK] = await uapi("DELETE", `/api/dashboard/catalog/craft-categories/${mCraftId}`);
  check("matrix: user delete request/provider/client/craft", mdelR === 200 && mdelP === 200 && mdelC === 200 && mdelK === 200, { mdelR, mdelP, mdelC, mdelK });
  const [mduS] = await api("DELETE", `/api/dashboard/auth/users/${muJ?.admin?.id}`);
  check("matrix cleanup: e2e user deleted by admin", mduS === 200, mduS);

  // cleanup -------------------------------------------------------------------

  // cleanup -------------------------------------------------------------------
  const d = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD || "", database: process.env.DB_NAME });
  // FK-safe cleanup order: reviews -> requests -> provider -> client -> admins
  await d.query("DELETE FROM provider_reviews WHERE comment = 'e2e-guard' OR requestId IN (SELECT id FROM service_requests WHERE note = 'e2e guard')");
  await d.query("DELETE FROM client_reviews WHERE providerId IN (SELECT id FROM providers WHERE name LIKE 'e2e-guard-prov-%')");
  await d.query("DELETE FROM service_requests WHERE note = 'e2e guard'");
  await d.query("DELETE FROM providers WHERE name LIKE 'e2e-guard-prov-%' AND phone LIKE '011%'");
  await d.query("DELETE FROM clients WHERE name LIKE 'e2e-guard-client-%' AND phone LIKE '010%'");
  await d.query("DELETE FROM craft_categories WHERE name LIKE 'e2e-craft-%'");
  // matrix-section safety net (normally cleaned via API above)
  await d.query("DELETE FROM service_requests WHERE note = 'e2e-matrix'");
  await d.query("DELETE FROM providers WHERE name = 'e2e-matrix-provider'");
  await d.query("DELETE FROM clients WHERE name = 'e2e-matrix-client'");
  await d.query("DELETE FROM craft_categories WHERE name LIKE 'e2e-matrix-craft-%'");
  await d.query("DELETE FROM admins WHERE email LIKE 'e2e-otp-%' OR email LIKE 'e2e-exp-%' OR email LIKE 'e2e-atk-%' OR email LIKE 'e2e-matrix-%'");
  // residual check: nothing from this suite may remain
  const [residual] = await d.query("SELECT (SELECT COUNT(*) FROM providers WHERE name LIKE 'e2e-guard-%') + (SELECT COUNT(*) FROM clients WHERE name LIKE 'e2e-guard-%') + (SELECT COUNT(*) FROM service_requests WHERE note = 'e2e guard') + (SELECT COUNT(*) FROM provider_reviews WHERE comment = 'e2e-guard') AS leftover");
  check("cleanup: no e2e-guard rows remain", Number(residual[0].leftover) === 0, residual[0]);
  await d.end();

  console.log(`\n===== ${pass} passed, ${fail} failed =====`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("SUITE ERROR", e); process.exit(1); });
