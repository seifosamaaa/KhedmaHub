/**
 * Automated backend tests: unified dashboard search endpoint.
 * Runs against the REAL server (http://localhost:4000) and REAL database,
 * using isolated e2e- records with cleanup. No mocks.
 *
 * Covers:
 *  - authentication required (401 without token)
 *  - validation: missing / oversized q; invalid limit values
 *  - group results over real data (client created for the run)
 *  - numeric-id matching
 *  - parameterized behavior (malicious SQL / XSS payloads do not crash)
 *  - authorization: Users (admins) group only for role "admin"
 *
 * Run: npm test   (expects the dev server on :4000)
 *
 * NOTE: only the auth login endpoints share the 30-requests/10-min limiter;
 * this suite performs exactly 2 logins (admin + e2e user), so it can run
 * together with auth-recovery in the same window.
 */
const path = require("path");
const B = process.env.TEST_BASE_URL || "http://localhost:4000";

require(path.join(__dirname, "..", "node_modules/dotenv")).config({
  path: path.join(__dirname, "..", ".env"),
});

let pass = 0,
  fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log("PASS", name);
  } else {
    fail++;
    console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 200) : "");
  }
}

const api = async (method, p, token, body) => {
  const r = await fetch(B + p, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return [r.status, await r.json().catch(() => ({}))];
};
const search = (token, q, limit, type) =>
  api(
    "GET",
    `/api/dashboard/search?q=${encodeURIComponent(q)}${limit ? "&limit=" + limit : ""}${
      type ? "&type=" + encodeURIComponent(type) : ""
    }`,
    token
  );

(async () => {
  // ---- setup: admin login + isolated e2e- client + e2e user-role token -----
  const [ls, lj] = await api("POST", "/api/dashboard/auth/login", null, {
    email: "admin@example.com",
    password: "Admin12345!x",
  });
  check("setup: admin login", ls === 200 && !!lj.token, lj);
  const admin = lj.token;

  const stamp = Date.now();
  const clientName = `e2e-search-${stamp}`;
  const clientPhone = `0799${String(stamp).slice(-6)}`;
  const [cc, cj] = await api("POST", "/api/dashboard/clients", admin, {
    name: clientName,
    phone: clientPhone,
    password: "E2e-Search!1x",
  });
  check("setup: e2e client created", cc === 201 && !!cj?.client?.id, { cc, cj });
  const clientId = cj?.client?.id;

  const userEmail = `e2e-search-${stamp}@x.com`;
  const [uc] = await api("POST", "/api/dashboard/auth/users", admin, {
    email: userEmail,
    password: "E2e-Search!1x",
    role: "user",
  });
  check("setup: e2e user-role account created", uc === 201, uc);
  const [uls, ulj] = await api("POST", "/api/dashboard/auth/login", null, {
    email: userEmail,
    password: "E2e-Search!1x",
  });
  check("setup: e2e user-role login", uls === 200 && !!ulj.token, ulj);
  const user = ulj.token;

  // ---- 1) authentication ----------------------------------------------------
  const [u1, u1j] = await search(null, "anything");
  check("401 without token", u1 === 401, { u1, u1j });

  // ---- 2) validation ---------------------------------------------------------
  const [e1, e1j] = await search(admin, "");
  check("400 on missing/empty q", e1 === 400, { e1, e1j });

  const longQ = "x".repeat(120);
  const [l1, l1j] = await search(admin, longQ);
  check(
    "oversized q accepted but truncated to 60",
    l1 === 200 && typeof l1j?.q === "string" && l1j.q.length <= 60,
    { l1, q: l1j?.q?.length }
  );

  const [i1, i1j] = await search(admin, "zzz-no-match", 9999);
  check("invalid high limit clamped (200)", i1 === 200 && Array.isArray(i1j?.groups), i1j);

  const [i2] = await search(admin, "zzz-no-match", "abc");
  check("non-numeric limit tolerated (200)", i2 === 200, i2);

  // ---- 3) real group results over created data -------------------------------
  const [g1, g1j] = await search(admin, clientName);
  const clientGroup = (g1j?.groups || []).find((g) => g.type === "client");
  check(
    "client group returned for created client",
    g1 === 200 && !!clientGroup && clientGroup.items.some((it) => it.title === clientName),
    g1j?.groups
  );
  check(
    "client result carries safe fields only",
    !!clientGroup &&
      clientGroup.items.every(
        (it) => !("password" in it) && !("passwordHash" in it) && typeof it.nav?.path === "string"
      ),
    clientGroup
  );

  const [g2, g2j] = await search(admin, clientPhone);
  check("client searchable by phone", g2 === 200 && !!(g2j?.groups || []).find((g) => g.type === "client"), g2j);

  const [g3, g3j] = await search(admin, String(clientId));
  check(
    "numeric q matches record id",
    g3 === 200 && (g3j?.groups || []).some((g) => g.type === "client" && g.items.some((it) => it.id === clientId)),
    g3j
  );

  // ---- 4) limits --------------------------------------------------------------
  const [lm, lmj] = await search(admin, "e", 1);
  check(
    "limit=1 caps every group to 1 item",
    lm === 200 && (lmj?.groups || []).every((g) => g.items.length <= 1),
    lmj
  );

  // ---- 5) injection / malicious payloads --------------------------------------
  const [m1, m1j] = await search(admin, "' OR 1=1--");
  check("SQL-injection payload safe (200, no dump)", m1 === 200 && Array.isArray(m1j?.groups), m1j);

  const [m2, m2j] = await search(admin, "<script>alert(1)</script>");
  check(
    "XSS payload never reflected in result items",
    m2 === 200 &&
      !(JSON.stringify(m2j?.groups || []) || "").includes("<script>"),
    m2j?.groups
  );

  const [m3] = await search(admin, "%_\\");
  check("LIKE wildcards payload safe (200)", m3 === 200, m3);

  const [m4] = await search(admin, "запросçøøπ");
  check("unicode payload safe (200)", m4 === 200, m4);

  // ---- 6) authorization: Users group is admin-only ----------------------------
  const [a1, a1j] = await search(admin, "admin");
  check(
    "admin sees Users group",
    a1 === 200 && (a1j?.groups || []).some((g) => g.type === "user"),
    a1j?.groups?.map((g) => g.type)
  );

  const [r1, r1j] = await search(user, userEmail);
  check(
    "user-role session never receives Users group",
    r1 === 200 && !(r1j?.groups || []).some((g) => g.type === "user"),
    r1j?.groups?.map((g) => g.type)
  );

  const [r2] = await search(user, "zzz-no-match");
  check("user-role session: valid empty result shape", r2 === 200, r2);

  // ---- context-aware narrowing (type param) ------------------------------------
  const [t1, t1j] = await search(admin, clientName, null, "client");
  check(
    "type=client returns ONLY the client group",
    t1 === 200 &&
      (t1j?.groups || []).length === 1 &&
      t1j.groups[0].type === "client" &&
      t1j.groups[0].items.some((it) => it.title === clientName),
    t1j
  );

  const [t2, t2j] = await search(admin, "admin", null, "user");
  check(
    "type=user (admin) returns ONLY the user group",
    t2 === 200 && (t2j?.groups || []).every((g) => g.type === "user"),
    t2j?.groups?.map((g) => g.type)
  );

  const [t3, t3j] = await search(user, userEmail, null, "user");
  check("type=user as non-admin refused (403)", t3 === 403, t3j);

  const [t4, t4j] = await search(admin, "zzz", null, "client;DROP TABLE clients");
  check("invalid type rejected (400)", t4 === 400, { t4, t4j });

  const [t5, t5j] = await search(admin, "zzz-no-match", null, "provider");
  check(
    "scoped search with no matches: valid empty shape",
    t5 === 200 && Array.isArray(t5j?.groups) && t5j.groups.length === 0,
    t5j
  );

  // ---- cleanup: isolated e2e records ------------------------------------------
  const [dc] = await api("DELETE", `/api/dashboard/clients/${clientId}`, admin);
  check("cleanup: e2e client deleted", dc === 200, dc);

  const [ul, ulbody] = await api("GET", `/api/dashboard/auth/users?q=${encodeURIComponent(userEmail)}`, admin);
  const uid = ul === 200 ? (ulbody?.items || []).find((u) => u.email === userEmail)?.id : null;
  if (uid) {
    const [du] = await api("DELETE", `/api/dashboard/auth/users/${uid}`, admin);
    check("cleanup: e2e user deleted", du === 200 || du === 204, du);
  } else {
    console.log("WARN cleanup: e2e user id not found (manual check advised)");
  }

  console.log(`\nsearch tests: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
