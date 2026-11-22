/**
 * Automated backend tests: dashboard overview endpoint (P4 Phase 1).
 * Runs against the REAL server (http://localhost:4000) and REAL database.
 * No mocks.
 *
 * Covers:
 *  - 401 without a token
 *  - successful access for both admin and user dashboard roles
 *  - users total counts all dashboard accounts (both roles), aggregate only
 *  - orders total matches the unfiltered orders endpoint
 *  - sum of all six status counts equals orders total; all six keys present
 *  - trend has exactly 14 unique ascending dates; sum matches direct DB count
 *  - clients / providers / public services counts match direct DB counts
 *  - pending approvals exclude blocked providers
 *  - stale pending orders use the approved 7-day rule
 *  - awaiting client confirmation counted accurately
 *  - recent records capped at 5 and sorted by timestamp (using deterministic
 *    e2e fixtures created by this suite, never developer-local records)
 *  - no unnecessary sensitive fields in the response
 *
 * Run: npm test (expects the dev server on :4000)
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

const ALL_STATUSES = [
  "pending",
  "accepted",
  "rejected",
  "awaiting_client_confirmation",
  "completed",
  "cancelled",
];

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

function isNonIncreasingDates(items, field) {
  for (let i = 1; i < items.length; i += 1) {
    const prev = new Date(items[i - 1][field]).getTime();
    const cur = new Date(items[i][field]).getTime();
    if (cur > prev) return false;
  }
  return true;
}

(async () => {
  const conn = await db();

  // ---- setup: admin login + isolated user-role account -----------------------
  const [ls, lj] = await api("POST", "/api/dashboard/auth/login", null, {
    email: "admin@example.com",
    password: "Admin12345!x",
  });
  check("setup: admin login", ls === 200 && !!lj.token, lj);
  const admin = lj.token;

  const stamp = Date.now();
  const uniq = `${stamp}-${Math.random().toString(36).slice(2, 8)}`;
  const userEmail = `e2e-overview-${stamp}@x.com`;
  const [uc] = await api("POST", "/api/dashboard/auth/users", admin, {
    email: userEmail,
    password: "E2e-Overview!1x",
    role: "user",
  });
  check("setup: e2e user-role account created", uc === 201, uc);

  const [uls, ulj] = await api("POST", "/api/dashboard/auth/login", null, {
    email: userEmail,
    password: "E2e-Overview!1x",
  });
  check("setup: e2e user-role login", uls === 200 && !!ulj.token, ulj);
  const user = ulj.token;

  // ---- deterministic recent fixtures ---------------------------------------
  // Created via the same APIs a user would use, so the associations are real.
  const [ccS, ccJ] = await api("POST", "/api/dashboard/catalog/craft-categories", admin, {
    name: `e2e-overview-craft-${uniq}`,
  });
  check("setup: e2e craft created", ccS === 201 && !!ccJ?.item?.id, { cc: ccS, ccJ });
  const craftId = ccJ?.item?.id;

  const [clS, clJ] = await api("POST", "/api/dashboard/clients", admin, {
    name: `e2e-overview-client-${uniq}`,
    phone: `0798${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
    password: "E2e-Overview!1x",
  });
  check("setup: e2e client created", clS === 201 && !!clJ?.client?.id, clJ);
  const clientId = clJ?.client?.id;

  const [pvS, pvJ] = await api("POST", "/api/dashboard/providers", admin, {
    name: `e2e-overview-provider-${uniq}`,
    phone: `0797${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
    password: "E2e-Overview!1x",
    craftCategoryId: craftId,
  });
  check("setup: e2e provider created", pvS === 201 && !!pvJ?.item?.id, { pv: pvS, pvJ });
  const providerId = pvJ?.item?.id;

  const [rqS, rqJ] = await api("POST", "/api/dashboard/requests", admin, {
    clientId,
    providerId,
    note: `e2e-overview-${uniq}`,
  });
  check(
    "setup: e2e order created with associated client/provider",
    rqS === 201 &&
      rqJ?.item?.id &&
      rqJ?.item?.clientId === clientId &&
      rqJ?.item?.providerId === providerId,
    rqJ
  );
  const orderId = rqJ?.item?.id;

  // ---- 1) authentication ----------------------------------------------------
  const [u1, u1j] = await api("GET", "/api/dashboard/overview", null);
  check("401 without token", u1 === 401, { u1, u1j });

  // ---- 2) authorization: both roles can read ---------------------------------
  const [a1, a1j] = await api("GET", "/api/dashboard/overview", admin);
  check("admin can read overview (200)", a1 === 200, a1j);

  const [r1, r1j] = await api("GET", "/api/dashboard/overview", user);
  check("user-role can read overview (200)", r1 === 200, r1j);

  const overview = a1j;

  // ---- 3) users: aggregate only, counts both roles ---------------------------
  const [[{ c: adminsDbCount }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM admins"
  );
  check(
    "users.total matches direct DB count (both roles)",
    overview.users && overview.users.total === Number(adminsDbCount),
    { overview: overview.users, db: adminsDbCount }
  );
  check(
    "users has no individual account records",
    !overview.users.items && !overview.users.recent && !overview.users.list
  );

  // ---- 4) orders total vs unfiltered orders endpoint ------------------------
  const [rs, rj] = await api("GET", "/api/dashboard/requests?limit=1&offset=0", admin);
  check("unfiltered orders endpoint reachable", rs === 200, rs);
  check(
    "orders.total matches unfiltered orders endpoint",
    overview.orders.total === Number(rj.total),
    { overview: overview.orders.total, endpoint: rj.total }
  );

  // ---- 5) per-status: all six keys present, sum = total ---------------------
  const perStatus = overview.orders.perStatus;
  check("perStatus has all six status keys", ALL_STATUSES.every((s) => Object.prototype.hasOwnProperty.call(perStatus, s)), perStatus);
  const sumStatus = ALL_STATUSES.reduce((s, k) => s + Number(perStatus[k] || 0), 0);
  check(
    "sum of six status counts equals orders.total",
    sumStatus === overview.orders.total,
    { sumStatus, total: overview.orders.total }
  );

  // ---- 6) trend: 14 unique ascending dates, sum matches DB -------------------
  const trend = overview.orders.createdLast14Days;
  check("trend has exactly 14 entries", Array.isArray(trend) && trend.length === 14, trend && trend.length);
  const dates = trend.map((e) => e.date);
  check(
    "trend dates are unique",
    new Set(dates).size === 14,
    dates
  );
  const sorted = dates.slice().sort();
  check("trend dates are ascending", dates.every((d, i) => d === sorted[i]), dates);
  const trendSum = trend.reduce((s, e) => s + Number(e.count), 0);
  // The API's Sequelize session runs in UTC; use UTC_DATE() so this raw
  // mysql2 check uses the same calendar window even near local midnight.
  const [[{ c: dbTrendCount }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM service_requests WHERE createdAt >= DATE_SUB(UTC_DATE(), INTERVAL 13 DAY) AND createdAt < DATE_ADD(UTC_DATE(), INTERVAL 1 DAY)"
  );
  check(
    "trend sum matches direct DB count for same window",
    trendSum === Number(dbTrendCount),
    { trendSum, db: dbTrendCount }
  );
  check(
    "trend date strings are YYYY-MM-DD",
    dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );

  // ---- 7) clients -----------------------------------------------------------
  const [[{ c: clientsDbCount }]] = await conn.query("SELECT COUNT(*) AS c FROM clients");
  check(
    "clients.total matches direct DB count",
    overview.clients.total === Number(clientsDbCount),
    { overview: overview.clients.total, db: clientsDbCount }
  );
  check(
    "clients.recent capped at 5 and sorted by timestamp",
    Array.isArray(overview.clients.recent) &&
      overview.clients.recent.length <= 5 &&
      isNonIncreasingDates(overview.clients.recent, "createdAt")
  );

  // ---- 8) providers ---------------------------------------------------------
  const [[{ c: providersDbCount }]] = await conn.query("SELECT COUNT(*) AS c FROM providers");
  check(
    "providers.total matches direct DB count",
    overview.providers.total === Number(providersDbCount),
    { overview: overview.providers.total, db: providersDbCount }
  );
  const pSum = Object.values(overview.providers.perStatus).reduce((s, n) => s + Number(n), 0);
  check(
    "providers perStatus sum equals providers.total",
    pSum === overview.providers.total,
    { pSum, total: overview.providers.total }
  );
  const [[{ c: blockedDbCount }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM providers WHERE isBlocked = 1"
  );
  check(
    "providers.blocked matches direct DB count",
    overview.providers.blocked === Number(blockedDbCount),
    { overview: overview.providers.blocked, db: blockedDbCount }
  );
  const [[{ c: pendingApprovalsDb }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM providers WHERE status = 'pending' AND isBlocked = 0"
  );
  check(
    "providers.pendingApprovals excludes blocked providers",
    overview.providers.pendingApprovals === Number(pendingApprovalsDb),
    { overview: overview.providers.pendingApprovals, db: pendingApprovalsDb }
  );
  check(
    "providers.recent capped at 5 and sorted by timestamp",
    Array.isArray(overview.providers.recent) &&
      overview.providers.recent.length <= 5 &&
      isNonIncreasingDates(overview.providers.recent, "createdAt")
  );

  // ---- 9) services ----------------------------------------------------------
  const [[{ c: servicesDbCount }]] = await conn.query("SELECT COUNT(*) AS c FROM public_services");
  check(
    "services.total matches direct DB count",
    overview.services.total === Number(servicesDbCount),
    { overview: overview.services.total, db: servicesDbCount }
  );

  // ---- 10) attention --------------------------------------------------------
  check(
    "attention.pendingProviderApprovals matches providers.pendingApprovals",
    overview.attention.pendingProviderApprovals === overview.providers.pendingApprovals
  );
  check(
    "attention.pendingOrdersOlderThanDays is 7",
    overview.attention.pendingOrdersOlderThanDays === 7
  );
  const [[{ c: staleDbCount }]] = await conn.query(
    "SELECT COUNT(*) AS c FROM service_requests WHERE status = 'pending' AND createdAt < DATE_SUB(NOW(), INTERVAL 7 DAY)"
  );
  check(
    "attention.pendingOrdersOldCount uses 7-day rule",
    overview.attention.pendingOrdersOldCount === Number(staleDbCount),
    { overview: overview.attention.pendingOrdersOldCount, db: staleDbCount }
  );
  check(
    "attention.awaitingClientConfirmation matches perStatus",
    overview.attention.awaitingClientConfirmation === overview.orders.perStatus.awaiting_client_confirmation
  );

  // ---- 11) orders.recent: capped and sorted ---------------------------------
  check(
    "orders.recent capped at 5 and sorted by timestamp",
    Array.isArray(overview.orders.recent) &&
      overview.orders.recent.length <= 5 &&
      isNonIncreasingDates(overview.orders.recent, "createdAt")
  );

  // ---- 12) recent list field allow-list / PII -------------------------------
  // Assert against the fixtures created by this suite. If they are missing from
  // `recent`, the presence checks below fail instead of silently inspecting an
  // unrelated record from a developer's local database.
  const recentOrders = overview.orders?.recent || [];
  const recentClients = overview.clients?.recent || [];
  const recentProviders = overview.providers?.recent || [];

  const e2eRecentOrder = recentOrders.find((x) => x.id === orderId);
  check(
    "orders.recent contains the e2e order fixture",
    !!e2eRecentOrder,
    { orderId, recentIds: recentOrders.map((x) => x.id) }
  );
  const recentOrder = e2eRecentOrder || recentOrders[0] || {};
  check(
    "order recent has only allowed fields",
    Object.keys(recentOrder).sort().join(",") === "client,createdAt,id,provider,status",
    Object.keys(recentOrder)
  );
  check(
    "e2e order recent has the fixture client/provider ids",
    recentOrder.client?.id === clientId && recentOrder.provider?.id === providerId,
    { client: recentOrder.client, provider: recentOrder.provider, clientId, providerId }
  );
  if (recentOrder.client) {
    check(
      "order recent client has only id+name",
      Object.keys(recentOrder.client).sort().join(",") === "id,name",
      Object.keys(recentOrder.client)
    );
  }
  if (recentOrder.provider) {
    check(
      "order recent provider has only id+name",
      Object.keys(recentOrder.provider).sort().join(",") === "id,name",
      Object.keys(recentOrder.provider)
    );
  }

  const e2eRecentClient = recentClients.find((x) => x.id === clientId);
  check(
    "clients.recent contains the e2e client fixture",
    !!e2eRecentClient,
    { clientId, recentIds: recentClients.map((x) => x.id) }
  );
  const recentClient = e2eRecentClient || recentClients[0] || {};
  check(
    "client recent has only id+name+createdAt",
    Object.keys(recentClient).sort().join(",") === "createdAt,id,name",
    Object.keys(recentClient)
  );

  const e2eRecentProvider = recentProviders.find((x) => x.id === providerId);
  check(
    "providers.recent contains the e2e provider fixture",
    !!e2eRecentProvider,
    { providerId, recentIds: recentProviders.map((x) => x.id) }
  );
  const recentProvider = e2eRecentProvider || recentProviders[0] || {};
  check(
    "provider recent has only id+name+status+createdAt",
    Object.keys(recentProvider).sort().join(",") === "createdAt,id,name,status",
    Object.keys(recentProvider)
  );

  const raw = JSON.stringify(overview);
  check(
    "response contains no sensitive field names",
    !/phone|password|passwordHash|address|lat|lng|secondaryPhone|avatarUrl/i.test(raw)
  );

  // ---- 13) generatedAt present ---------------------------------------------
  check("generatedAt is present", typeof overview.generatedAt === "string" && overview.generatedAt.length > 0);

  // ---- cleanup (FK-safe: order -> provider -> client -> craft -> user) ------
  if (orderId) {
    const [dr] = await api("DELETE", `/api/dashboard/requests/${orderId}`, admin);
    check("cleanup: e2e order deleted", dr === 200 || dr === 204, dr);
  }
  if (providerId) {
    const [dp] = await api("DELETE", `/api/dashboard/providers/${providerId}`, admin);
    check("cleanup: e2e provider deleted", dp === 200 || dp === 204, dp);
  }
  if (clientId) {
    const [dc] = await api("DELETE", `/api/dashboard/clients/${clientId}`, admin);
    check("cleanup: e2e client deleted", dc === 200 || dc === 204, dc);
  }
  if (craftId) {
    const [dk] = await api("DELETE", `/api/dashboard/catalog/craft-categories/${craftId}`, admin);
    check("cleanup: e2e craft deleted", dk === 200 || dk === 204, dk);
  }

  const [ul, ulbody] = await api("GET", `/api/dashboard/auth/users?q=${encodeURIComponent(userEmail)}`, admin);
  const uid = ul === 200 ? (ulbody?.items || []).find((u) => u.email === userEmail)?.id : null;
  if (uid) {
    const [du] = await api("DELETE", `/api/dashboard/auth/users/${uid}`, admin);
    check("cleanup: e2e user deleted", du === 200 || du === 204, du);
  } else {
    console.log("WARN cleanup: e2e user id not found (manual check advised)");
  }

  await conn.end();

  console.log(`\noverview tests: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
