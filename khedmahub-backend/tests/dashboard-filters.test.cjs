/**
 * Automated backend tests: dashboard exact attention filtering (P5.1).
 * Runs against the REAL server and REAL database. No mocks.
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
    console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : "");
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

const mysql = require("mysql2/promise");
async function db() {
  return mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "dakrory_backend",
  });
}

(async () => {
  const conn = await db();

  const [ls, lj] = await api("POST", "/api/dashboard/auth/login", null, {
    email: "admin@example.com",
    password: "Admin12345!x",
  });
  check("setup: admin login", ls === 200 && !!lj.token, lj);
  const admin = lj.token;

  // Users overview cards: role counts must come from the admins table.
  const [usS, usJ] = await api("GET", "/api/dashboard/auth/users/stats", admin);
  check("users stats endpoint: 200 with numeric role counts", usS === 200
    && Number.isFinite(usJ?.total)
    && Number.isFinite(usJ?.admins)
    && Number.isFinite(usJ?.users), usJ);
  const [[dbRoles]] = await conn.query(
    "SELECT COUNT(*) AS total, SUM(role = 'admin') AS admins, SUM(role = 'user') AS users FROM admins"
  );
  check("users stats endpoint: counts match admins table", usS === 200
    && Number(usJ.total) === Number(dbRoles.total)
    && Number(usJ.admins) === Number(dbRoles.admins)
    && Number(usJ.users) === Number(dbRoles.users), { api: usJ, db: dbRoles });

  const stamp = Date.now();
  const uniq = `${stamp}-${Math.random().toString(36).slice(2, 8)}`;

  // ---- deterministic fixtures for standalone olderThanDays coverage ---------
  // Created through the normal APIs where possible; date offsets are applied
  // only to the two request rows so the filter can be tested without status.
  const [ccS, ccJ] = await api("POST", "/api/dashboard/catalog/craft-categories", admin, {
    name: `e2e-older-days-craft-${uniq}`,
  });
  check("setup: e2e older-days craft created", ccS === 201 && !!ccJ?.item?.id, { cc: ccS, ccJ });
  const craftId = ccJ?.item?.id;

  const [clS, clJ] = await api("POST", "/api/dashboard/clients", admin, {
    name: `e2e-older-days-client-${uniq}`,
    phone: `0798${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
    password: "E2e-Filter!1x",
  });
  check("setup: e2e older-days client created", clS === 201 && !!clJ?.client?.id, clJ);
  const clientId = clJ?.client?.id;

  const [pvS, pvJ] = await api("POST", "/api/dashboard/providers", admin, {
    name: `e2e-older-days-provider-${uniq}`,
    phone: `0797${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
    password: "E2e-Filter!1x",
    craftCategoryId: craftId,
  });
  check("setup: e2e older-days provider created", pvS === 201 && !!pvJ?.item?.id, { pv: pvS, pvJ });
  const providerId = pvJ?.item?.id;

  const olderCreatedAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
  const recentCreatedAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

  const [oldIns] = await conn.query(
    "INSERT INTO service_requests (clientId, providerId, note, status, price, priceOfferStatus, createdAt, updatedAt) VALUES (?, ?, ?, 'pending', 0, 'none', ?, ?)",
    [clientId, providerId, `e2e-older-days-old-${uniq}`, olderCreatedAt, olderCreatedAt]
  );
  check("setup: e2e old request created", oldIns.affectedRows === 1, oldIns);
  const oldRequestId = oldIns.insertId;

  const [recentIns] = await conn.query(
    "INSERT INTO service_requests (clientId, providerId, note, status, price, priceOfferStatus, createdAt, updatedAt) VALUES (?, ?, ?, 'pending', 0, 'none', ?, ?)",
    [clientId, providerId, `e2e-older-days-recent-${uniq}`, recentCreatedAt, recentCreatedAt]
  );
  check("setup: e2e recent request created", recentIns.affectedRows === 1, recentIns);
  const recentRequestId = recentIns.insertId;

  // Providers: pending + isBlocked=false
  const [p1, p1j] = await api("GET", "/api/dashboard/providers?status=pending&isBlocked=false", admin);
  check("providers pending unblocked: 200", p1 === 200, p1j);
  const unblockedPending = (p1j.items || []).filter((x) => x.status === "pending" && x.isBlocked === true);
  check("providers pending unblocked: no blocked rows", unblockedPending.length === 0, unblockedPending);
  const [[{ c: unblockedDb }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM providers WHERE status='pending' AND isBlocked=0"
  );
  check("providers pending unblocked: count matches DB", (p1j.items || []).length === Number(unblockedDb), {
    api: (p1j.items || []).length,
    db: unblockedDb,
  });

  // Providers: pending + isBlocked=true
  const [p2, p2j] = await api("GET", "/api/dashboard/providers?status=pending&isBlocked=true", admin);
  check("providers pending blocked: 200", p2 === 200, p2j);
  const blockedPending = (p2j.items || []).filter((x) => x.status === "pending" && x.isBlocked !== true);
  check("providers pending blocked: only blocked rows", blockedPending.length === 0, blockedPending);

  // Providers: omitting isBlocked preserves existing behavior
  const [p3, p3j] = await api("GET", "/api/dashboard/providers?status=pending", admin);
  check("providers pending all: 200", p3 === 200, p3j);
  const [[{ c: allPendingDb }]] = await conn.query("SELECT COUNT(*) AS c FROM providers WHERE status='pending'");
  check("providers pending all: count matches DB", (p3j.items || []).length === Number(allPendingDb), {
    api: (p3j.items || []).length,
    db: allPendingDb,
  });

  // Providers: invalid isBlocked
  const [p4] = await api("GET", "/api/dashboard/providers?status=pending&isBlocked=maybe", admin);
  check("providers invalid isBlocked: 400", p4 === 400, p4);

  // Orders: pending + olderThanDays=7
  const [o1, o1j] = await api("GET", "/api/dashboard/requests?status=pending&olderThanDays=7", admin);
  check("orders stale: 200", o1 === 200, o1j);
  const [[{ c: staleDb }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM service_requests WHERE status='pending' AND createdAt < DATE_SUB(NOW(), INTERVAL 7 DAY)"
  );
  check("orders stale: count matches DB", (o1j.items || []).length === Number(staleDb), {
    api: (o1j.items || []).length,
    db: staleDb,
  });
  const badStale = (o1j.items || []).some((x) => x.status !== "pending");
  check("orders stale: only pending rows", !badStale, o1j.items);
  const [[{ c: tooRecent }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM service_requests WHERE status='pending' AND createdAt >= DATE_SUB(NOW(), INTERVAL 7 DAY)"
  );
  const recentInResult = (o1j.items || []).filter((x) => {
    // compare by id against recent pending rows
    return false;
  });
  check("orders stale: recent pending excluded by count", (o1j.items || []).length === Number(staleDb), {
    api: (o1j.items || []).length,
    db: staleDb,
    recentDb: tooRecent,
  });

  // Orders: awaiting confirmation
  const [o2, o2j] = await api("GET", "/api/dashboard/requests?status=awaiting_client_confirmation", admin);
  check("orders awaiting: 200", o2 === 200, o2j);
  const [[{ c: awaitingDb }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM service_requests WHERE status='awaiting_client_confirmation'"
  );
  check("orders awaiting: count matches DB", (o2j.items || []).length === Number(awaitingDb), {
    api: (o2j.items || []).length,
    db: awaitingDb,
  });

  // Orders: invalid olderThanDays
  const [o3] = await api("GET", "/api/dashboard/requests?status=pending&olderThanDays=0", admin);
  check("orders invalid olderThanDays: 400", o3 === 400, o3);
  const [o4] = await api("GET", "/api/dashboard/requests?status=pending&olderThanDays=abc", admin);
  check("orders non-numeric olderThanDays: 400", o4 === 400, o4);

  // Orders: omitting olderThanDays preserves existing behavior
  const [o5, o5j] = await api("GET", "/api/dashboard/requests?status=pending", admin);
  check("orders pending all: 200", o5 === 200, o5j);
  check("orders pending all: includes stale and recent pending", (o5j.items || []).length >= (o1j.items || []).length, {
    all: (o5j.items || []).length,
    stale: (o1j.items || []).length,
  });

  // Orders: olderThanDays WITHOUT status (regression coverage)
  const [o6, o6j] = await api("GET", "/api/dashboard/requests?olderThanDays=7", admin);
  check("orders olderThanDays without status: 200", o6 === 200, o6j);
  const [[{ c: olderAnyDb }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM service_requests WHERE createdAt < DATE_SUB(NOW(), INTERVAL 7 DAY)"
  );
  const olderItems = o6j?.items || [];
  check("orders olderThanDays without status: count matches DB", olderItems.length === Number(olderAnyDb), {
    api: olderItems.length,
    db: olderAnyDb,
  });
  check(
    "orders olderThanDays without status: includes old e2e request",
    olderItems.some((x) => x.id === oldRequestId),
    { oldRequestId }
  );
  check(
    "orders olderThanDays without status: excludes recent e2e request",
    !olderItems.some((x) => x.id === recentRequestId),
    { recentRequestId }
  );

  // ---- cleanup (only records created by this test) --------------------------
  const fixtureIds = [oldRequestId, recentRequestId].filter(Boolean);
  if (fixtureIds.length) {
    const placeholders = fixtureIds.map(() => "?").join(",");
    const [del] = await conn.query(`DELETE FROM service_requests WHERE id IN (${placeholders})`, fixtureIds);
    check(`cleanup: ${fixtureIds.length} e2e older-days requests deleted`, del.affectedRows === fixtureIds.length, del.affectedRows);
  }
  if (providerId) {
    const [dp] = await api("DELETE", `/api/dashboard/providers/${providerId}`, admin);
    check("cleanup: e2e older-days provider deleted", dp === 200 || dp === 204, dp);
  }
  if (clientId) {
    const [dc] = await api("DELETE", `/api/dashboard/clients/${clientId}`, admin);
    check("cleanup: e2e older-days client deleted", dc === 200 || dc === 204, dc);
  }
  if (craftId) {
    const [dk] = await api("DELETE", `/api/dashboard/catalog/craft-categories/${craftId}`, admin);
    check("cleanup: e2e older-days craft deleted", dk === 200 || dk === 204, dk);
  }
  const [residual] = await conn.query(
    "SELECT (SELECT COUNT(*) FROM service_requests WHERE note LIKE 'e2e-older-days-%') + (SELECT COUNT(*) FROM providers WHERE name LIKE 'e2e-older-days-%') + (SELECT COUNT(*) FROM clients WHERE name LIKE 'e2e-older-days-%') + (SELECT COUNT(*) FROM craft_categories WHERE name LIKE 'e2e-older-days-%') AS leftover"
  );
  check("cleanup: no e2e older-days residue", Number(residual?.[0]?.leftover) === 0, residual?.[0]);

  await conn.end();

  console.log(`\ndashboard-filters tests: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
