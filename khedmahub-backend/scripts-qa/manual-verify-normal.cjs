// scripts-qa/manual-verify-normal.cjs — post-cleanup manual verification.
// Verifies NORMAL admin auth flows and that demo surfaces are gone.
// Prints NO secrets. Uses SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD from .env.
require("dotenv").config();

const BASE = "http://localhost:4000/api/dashboard";
async function j(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

(async () => {
  const out = {};
  const ownerEmail = String(process.env.SEED_ADMIN_EMAIL || "").trim().toLowerCase();
  const ownerPass = String(process.env.SEED_ADMIN_PASSWORD || "");

  // 1. Normal admin login
  const login = await j("POST", "/auth/login", { email: ownerEmail, password: ownerPass });
  const token = login.json && login.json.token;
  out.ownerLogin = {
    status: login.status,
    role: login.json && login.json.admin && login.json.admin.role,
    email: login.json && login.json.admin && login.json.admin.email,
    hasIsDemoField: !!(login.json && login.json.admin && "isDemo" in (login.json.admin || {})),
    hasSidInToken: (() => {
      if (!token) return null;
      try {
        const p = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString());
        return "sid" in p;
      } catch { return null; }
    })(),
  };

  if (!token) { console.log(JSON.stringify(out, null, 1)); console.error("owner login failed — aborting"); process.exit(1); }

  // 2. /me
  const me = await j("GET", "/auth/me", null, token);
  out.me = {
    status: me.status,
    email: me.json && me.json.admin && me.json.admin.email,
    role: me.json && me.json.admin && me.json.admin.role,
    hasIsDemoField: !!(me.json && me.json.admin && "isDemo" in (me.json.admin || {})),
  };

  // 3. Authenticated business reads
  const clients = await j("GET", "/clients?limit=5&offset=0", null, token);
  out.clientsList = { status: clients.status, rows: (clients.json && (clients.json.total ?? (clients.json.clients || clients.json.data || []).length)) || null };
  const requests = await j("GET", "/requests?limit=5&offset=0", null, token);
  out.requestsList = { status: requests.status };

  // 4. Dashboard search
  const search = await j("GET", "/search?q=ahmed", null, token);
  out.search = { status: search.status, ok: search.status === 200 };

  // 5. CRUD round-trip (create → delete) on a scratch client
  const created = await j("POST", "/clients", {
    name: "Post-Cleanup Verify Client",
    phone: "01900000999",
    password: "Verify-2026-Tmp!",
    area: "Verification",
    address: "Scratch St 1",
  }, token);
  const newId = created.json && (created.json.client && created.json.client.id || created.json.id);
  out.clientCreate = { status: created.status, id: newId };
  if (newId) {
    const del = await j("DELETE", `/clients/${newId}`, null, token);
    out.clientDelete = { status: del.status };
  }

  // 6. Demo surfaces must be gone
  const demoInfo = await j("GET", "/demo/info");
  const demoStatus = await j("GET", "/demo/status");
  const demoLogout = await j("POST", "/demo/logout", null, token);
  out.demoEndpointsGone = {
    info: demoInfo.status,      // expect 404
    status: demoStatus.status,  // expect 404
    logout: demoLogout.status,  // expect 404
  };

  // 7. Demo account must be rejected
  const demoLogin = await j("POST", "/auth/login", { email: "demo@khedmahub.com", password: "Demo-2026-Khedma!" });
  out.demoAccountDeleted = { status: demoLogin.status }; // expect 401

  // 8. Forgot-password still works generically (rate limiter shared — single call)
  // (skipped here to keep the limiter window clean for the test suite)

  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error("VERIFY_ERROR:", e.message); process.exit(1); });
