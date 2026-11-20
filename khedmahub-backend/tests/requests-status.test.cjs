/**
 * Automated backend tests: requests stats + six-status alignment (P1).
 * Runs against the REAL server (http://localhost:4000) and REAL database,
 * using isolated e2e- records with cleanup. No mocks.
 *
 * Covers:
 *  - /requests/stats counts ALL six statuses (totalRequests = full table count,
 *    never only pending/accepted/rejected)
 *  - totalRequests stays consistent with the unfiltered /requests list
 *  - status filter accepts all six statuses (200) and rejects invalid ones (400)
 *  - setStatus transition rules are preserved:
 *      pending -> accepted|rejected, decided requests cannot revert to pending,
 *      and statuses without dashboard transitions are not settable (400)
 *
 * Run: npm test   (expects the dev server on :4000)
 *
 * NOTE: only the auth login endpoints share the 30-requests/10-min limiter;
 * this suite performs exactly 1 admin login, so it can run together with the
 * other suites in the same window.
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

const ALL_STATUSES = [
  "pending",
  "accepted",
  "rejected",
  "awaiting_client_confirmation",
  "completed",
  "cancelled",
];

const mysql = require(path.join(__dirname, "..", "node_modules/mysql2/promise"));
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
  const d = await db();
  // ---- setup: admin login + isolated e2e craft/client/provider/request -----
  const [ls, lj] = await api("POST", "/api/dashboard/auth/login", null, {
    email: "admin@example.com",
    password: "Admin12345!x",
  });
  check("setup: admin login", ls === 200 && !!lj.token, lj);
  const admin = lj.token;

  const stamp = Date.now();
  const uniq = `${stamp}-${Math.random().toString(36).slice(2, 8)}`;

  // isolated craft category (existing categories may vary across environments)
  const [ccS, ccJ] = await api("POST", "/api/dashboard/catalog/craft-categories", admin, {
    name: `e2e-status-craft-${uniq}`,
  });
  check("setup: e2e craft created", ccS === 201 && !!ccJ?.item?.id, { cc: ccS, ccJ });
  const craftId = ccJ?.item?.id;

  const [clS, clJ] = await api("POST", "/api/dashboard/clients", admin, {
    name: `e2e-status-client-${uniq}`,
    phone: `0798${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
    password: "E2e-Status!1x",
  });
  check("setup: e2e client created", clS === 201 && !!clJ?.client?.id, clJ);
  const clientId = clJ?.client?.id;

  const [pvS, pvJ] = await api("POST", "/api/dashboard/providers", admin, {
    name: `e2e-status-prov-${uniq}`,
    phone: `0797${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
    password: "E2e-Status!1x",
    craftCategoryId: craftId,
  });
  check("setup: e2e provider created", pvS === 201 && !!pvJ?.item?.id, { pv: pvS, pvJ });
  const providerId = pvJ?.item?.id;

  const [rqS, rqJ] = await api("POST", "/api/dashboard/requests", admin, {
    clientId,
    providerId,
    note: `e2e-status-${uniq}`,
  });
  check("setup: e2e request created (pending)", rqS === 201 && rqJ?.item?.status === "pending", rqJ);
  const requestId = rqJ?.item?.id;

  // The remaining five statuses are not dashboard-settable, so the fixtures are
  // inserted directly with valid model defaults (price=0, priceOfferStatus=none).
  const requestIdsByStatus = { pending: requestId };
  for (const s of ALL_STATUSES.filter((status) => status !== "pending")) {
    const [ins] = await d.query(
      "INSERT INTO service_requests (clientId, providerId, note, status, price, priceOfferStatus, createdAt, updatedAt) VALUES (?, ?, ?, ?, 0, 'none', NOW(), NOW())",
      [clientId, providerId, `e2e-status-${uniq}-${s}`, s]
    );
    check(`setup: e2e request created (${s})`, ins.affectedRows === 1, ins);
    requestIdsByStatus[s] = ins.insertId;
  }

  // ---- stats: all six statuses, DB-driven total ----------------------------
  const [stS, stJ] = await api("GET", "/api/dashboard/requests/stats", admin);
  check("stats: 200", stS === 200, stJ);
  const per = stJ?.perStatus || {};
  check(
    "stats: perStatus contains all six statuses",
    ALL_STATUSES.every((s) => s in per),
    Object.keys(per)
  );
  const sum = ALL_STATUSES.reduce((a, s) => a + (Number(per[s]) || 0), 0);
  check(
    "stats: totalRequests equals sum of all six perStatus values",
    stJ?.totalRequests === sum,
    { totalRequests: stJ?.totalRequests, sum }
  );

  // unfiltered list must contain exactly totalRequests rows (full table)
  const [liS, liJ] = await api("GET", "/api/dashboard/requests", admin);
  check("list: 200", liS === 200, liJ);
  check(
    "stats: totalRequests equals unfiltered list length",
    liJ?.items?.length === stJ?.totalRequests,
    { list: liJ?.items?.length, stats: stJ?.totalRequests }
  );

  // ---- status filter: every valid status is accepted ------------------------
  for (const s of ALL_STATUSES) {
    const [fs, fj] = await api("GET", `/api/dashboard/requests?status=${s}`, admin);
    const items = fj?.items || [];
    const expectedId = requestIdsByStatus[s];
    check(
      `filter: status=${s} -> 200 and only that status`,
      fs === 200 &&
        items.length > 0 &&
        items.some((it) => it.id === expectedId) &&
        items.every((it) => it.status === s),
      { status: fs, count: items.length, expectedId }
    );
  }

  const [invFs, invFj] = await api("GET", "/api/dashboard/requests?status=not_a_status", admin);
  check("filter: invalid status -> 400", invFs === 400, invFj);

  // e2e request must appear in the pending filter
  const [pfS, pfJ] = await api("GET", "/api/dashboard/requests?status=pending", admin);
  check(
    "filter: pending contains the e2e request",
    pfS === 200 && (pfJ?.items || []).some((it) => it.id === requestId),
    { requestId }
  );

  // ---- setStatus: transition rules preserved --------------------------------
  // invalid / non-settable statuses are rejected (no invented transitions)
  for (const s of ["completed", "cancelled", "awaiting_client_confirmation"]) {
    const [ss] = await api("PATCH", `/api/dashboard/requests/${requestId}/status`, admin, { status: s });
    check(`setStatus: ${s} -> 400 (not a dashboard-settable status)`, ss === 400, s);
  }
  const [bogus] = await api("PATCH", `/api/dashboard/requests/${requestId}/status`, admin, { status: "nope" });
  check("setStatus: bogus status -> 400", bogus === 400, bogus);

  // pending -> accepted -> rejected (allowed), rejected -> pending (409)
  const [aS, aJ] = await api("PATCH", `/api/dashboard/requests/${requestId}/status`, admin, { status: "accepted" });
  check("transition: pending -> accepted -> 200", aS === 200 && aJ?.item?.status === "accepted", aJ);
  const [rjS, rjJ] = await api("PATCH", `/api/dashboard/requests/${requestId}/status`, admin, { status: "rejected" });
  check("transition: accepted -> rejected -> 200", rjS === 200 && rjJ?.item?.status === "rejected", rjJ);
  const [backS] = await api("PATCH", `/api/dashboard/requests/${requestId}/status`, admin, { status: "pending" });
  check("transition: rejected -> pending -> 409 (no silent revert)", backS === 409, backS);
  const [rjaS] = await api("PATCH", `/api/dashboard/requests/${requestId}/status`, admin, { status: "accepted" });
  check("transition: rejected -> accepted -> 200 (decision switch allowed)", rjaS === 200, rjaS);

  // stats reflect the change (DB-driven)
  const [st2S, st2J] = await api("GET", "/api/dashboard/requests/stats", admin);
  check(
    "stats: after transition totalRequests still equals full list length",
    st2S === 200 && st2J?.totalRequests === (await api("GET", "/api/dashboard/requests", admin))[1]?.items?.length,
    st2J
  );

  // ---- cleanup (FK-safe: requests -> provider -> client -> craft) -----------
  const fixtureIds = ALL_STATUSES.map((s) => requestIdsByStatus[s]).filter(Boolean);
  if (fixtureIds.length) {
    const placeholders = fixtureIds.map(() => "?").join(",");
    const [del] = await d.query(`DELETE FROM service_requests WHERE id IN (${placeholders})`, fixtureIds);
    check(`cleanup: ${fixtureIds.length} e2e requests deleted`, del.affectedRows === fixtureIds.length, del.affectedRows);
  }
  await api("DELETE", `/api/dashboard/providers/${providerId}`, admin);
  await api("DELETE", `/api/dashboard/clients/${clientId}`, admin);
  await api("DELETE", `/api/dashboard/catalog/craft-categories/${craftId}`, admin);
  const [residual] = await d.query(
    "SELECT (SELECT COUNT(*) FROM service_requests WHERE note LIKE 'e2e-status-%') + (SELECT COUNT(*) FROM providers WHERE name LIKE 'e2e-status-%') + (SELECT COUNT(*) FROM clients WHERE name LIKE 'e2e-status-%') + (SELECT COUNT(*) FROM craft_categories WHERE name LIKE 'e2e-status-%') AS leftover"
  );
  check("cleanup: no e2e residue", Number(residual?.[0]?.leftover) === 0, residual?.[0]);
  await d.end();

  console.log(`\nrequests-status: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
