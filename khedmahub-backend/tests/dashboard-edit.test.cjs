/**
 * Automated backend tests: Dashboard Edit actions (clients, providers,
 * services, orders) plus rating/demo policy guards.
 *
 * Runs against the REAL server and REAL database, using isolated `e2e-edit-`
 * fixtures with cleanup. No mocks. Exactly ONE login is performed so the whole
 * `npm test` chain stays inside the shared auth rate limiter (30/10min).
 *
 * Covers:
 *  - successful client/provider/service/note edits with explicit allowlists
 *  - provider/service creation with strict validation and backend-owned fields
 *  - provider status + admin rating override without touching genuine ratings
 *  - dependency-aware provider/service deletion (409, never cascade)
 *  - invalid input, missing records, phone/category relationship constraints
 *  - unauthenticated writes rejection (existing admin auth model unchanged)
 *  - mass-assignment protection (ids, credentials, blocking, timestamps, ratings)
 *  - order status-transition protection (note route cannot change status;
 *    dedicated status route still enforces its own rules)
 *  - preservation of the existing craft-category/service-category Edit flows
 *  - provider_reviews are never created or altered by profile edits
 */
const path = require("path");

const B = process.env.TEST_BASE_URL || "http://localhost:4000";
const backendRoot = path.resolve(__dirname, "..");

require(path.join(backendRoot, "node_modules/dotenv")).config({
  path: path.join(backendRoot, ".env"),
});

const mysql = require(path.join(backendRoot, "node_modules/mysql2/promise"));

let pass = 0;
let fail = 0;

function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log("PASS", name);
  } else {
    fail++;
    console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : "");
  }
}

function db() {
  return mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "dakrory_backend",
  });
}

const api = async (method, p, token, body) => {
  const r = await fetch(B + p, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return [r.status, await r.json().catch(() => ({}))];
};

const sameTime = (a, b) => {
  if (a == null || b == null) return a == null && b == null;
  return new Date(a).getTime() === new Date(b).getTime();
};

(async () => {
  const conn = await db();
  let admin = null;
  const fixture = {
    craftA: null,
    craftB: null,
    serviceCategoryA: null,
    serviceCategoryB: null,
    clientA: null,
    clientB: null,
    providerA: null,
    providerB: null,
    createdProvider: null,
    createdProviderPhone: null,
    service: null,
    createdService: null,
    serviceDependencyTable: null,
    request: null,
  };

  try {
    // ---------------------------------------------------------------- login
    const [loginStatus, loginJson] = await api("POST", "/api/dashboard/auth/login", null, {
      email: "admin@example.com",
      password: "Admin12345!x",
    });
    check("setup: admin login", loginStatus === 200 && !!loginJson.token, loginJson);
    admin = loginJson.token;
    if (!admin) return;

    const stamp = Date.now();
    const uniq = `${stamp}-${Math.random().toString(36).slice(2, 8)}`;
    const name = (suffix) => `e2e-edit-${suffix}-${uniq}`;
    const phone = (prefix) => `${prefix}${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
    const password = "E2e-Edit!1x";

    // ------------------------------------------------------------ fixtures
    const [cAStatus, cAJson] = await api("POST", "/api/dashboard/catalog/craft-categories", admin, {
      name: name("craft-a"),
    });
    check("setup: craft category A created", cAStatus === 201 && !!cAJson?.item?.id, cAJson);
    fixture.craftA = cAJson?.item?.id;

    const [cBStatus, cBJson] = await api("POST", "/api/dashboard/catalog/craft-categories", admin, {
      name: name("craft-b"),
    });
    check("setup: craft category B created", cBStatus === 201 && !!cBJson?.item?.id, cBJson);
    fixture.craftB = cBJson?.item?.id;

    const [scAStatus, scAJson] = await api("POST", "/api/dashboard/catalog/service-categories", admin, {
      name: name("service-cat-a"),
    });
    check("setup: service category A created", scAStatus === 201 && !!scAJson?.item?.id, scAJson);
    fixture.serviceCategoryA = scAJson?.item?.id;

    const [scBStatus, scBJson] = await api("POST", "/api/dashboard/catalog/service-categories", admin, {
      name: name("service-cat-b"),
    });
    check("setup: service category B created", scBStatus === 201 && !!scBJson?.item?.id, scBJson);
    fixture.serviceCategoryB = scBJson?.item?.id;

    const [clAStatus, clAJson] = await api("POST", "/api/dashboard/clients", admin, {
      name: name("client-a"),
      phone: phone("0798"),
      password,
      area: "Nasr City",
      address: "1 Edit Street",
    });
    check("setup: client A created", clAStatus === 201 && !!clAJson?.client?.id, clAJson);
    fixture.clientA = clAJson?.client?.id;

    const [clBStatus, clBJson] = await api("POST", "/api/dashboard/clients", admin, {
      name: name("client-b"),
      phone: phone("0796"),
      password,
    });
    check("setup: client B created", clBStatus === 201 && !!clBJson?.client?.id, clBJson);
    fixture.clientB = clBJson?.client?.id;

    const [pvAStatus, pvAJson] = await api("POST", "/api/dashboard/providers", admin, {
      name: name("provider-a"),
      phone: phone("0797"),
      password,
      craftCategoryId: fixture.craftA,
    });
    check("setup: provider A created", pvAStatus === 201 && !!pvAJson?.item?.id, pvAJson);
    fixture.providerA = pvAJson?.item?.id;

    const [pvBStatus, pvBJson] = await api("POST", "/api/dashboard/providers", admin, {
      name: name("provider-b"),
      phone: phone("0795"),
      password,
      craftCategoryId: fixture.craftA,
    });
    check("setup: provider B created", pvBStatus === 201 && !!pvBJson?.item?.id, pvBJson);
    fixture.providerB = pvBJson?.item?.id;

    // ------------------------------------------- provider Create validation ---
    const [pcStatus, pcJson] = await api("POST", "/api/dashboard/providers", admin, {
      name: name("provider-created"),
      phone: phone("0799"),
      password,
      craftCategoryId: fixture.craftA,
      workFrom: "08:00",
      workTo: "16:00",
      // mass-assignment probes — the backend owns all of these
      id: 999999,
      passwordHash: "hacked",
      status: "active",
      isActive: true,
      isBlocked: true,
      adminRatingOverride: 4.9,
      ratingAvg: 5,
      ratingCount: 99,
      createdAt: "2000-01-01T00:00:00.000Z",
    });
    check("provider create: valid payload -> 201", pcStatus === 201 && !!pcJson?.item?.id, pcJson);
    fixture.createdProvider = pcJson?.item?.id;
    fixture.createdProviderPhone = pcJson?.item?.phone;
    const createdProvider = pcJson?.item || {};
    check(
      "provider create: ignores ids/credentials/status/blocking/ratings",
      Number(createdProvider.id) !== 999999 &&
        createdProvider.status === "pending" &&
        createdProvider.isActive === false &&
        createdProvider.isBlocked === false &&
        createdProvider.adminRatingOverride == null &&
        Number(createdProvider.ratingAvg) === 0 &&
        Number(createdProvider.ratingCount) === 0 &&
        !("password" in createdProvider) &&
        !("passwordHash" in createdProvider),
      createdProvider
    );

    const [[createdProviderRow]] = await conn.query(
      `SELECT status, isActive, isBlocked, adminRatingOverride, ratingAvg, ratingCount, passwordHash
         FROM providers WHERE id = ?`,
      [fixture.createdProvider]
    );
    check(
      "provider create: persisted backend-owned defaults",
      createdProviderRow?.status === "pending" &&
        !createdProviderRow?.isActive &&
        !createdProviderRow?.isBlocked &&
        createdProviderRow?.adminRatingOverride == null &&
        Number(createdProviderRow?.ratingAvg) === 0 &&
        Number(createdProviderRow?.ratingCount) === 0 &&
        !!createdProviderRow?.passwordHash &&
        createdProviderRow.passwordHash !== "hacked",
      createdProviderRow
    );

    const providerCreateInvalid = [
      ["missing password", { name: name("pc-no-password"), phone: phone("0791"), craftCategoryId: fixture.craftA }],
      ["weak password", { name: name("pc-weak"), phone: phone("0791"), password: "123", craftCategoryId: fixture.craftA }],
      [
        "bad work time",
        {
          name: name("pc-bad-time"),
          phone: phone("0791"),
          password,
          craftCategoryId: fixture.craftA,
          workFrom: "25:00",
        },
      ],
      [
        "out-of-range latitude",
        {
          name: name("pc-bad-lat"),
          phone: phone("0791"),
          password,
          craftCategoryId: fixture.craftA,
          lat: 999,
        },
      ],
    ];
    for (const [label, body] of providerCreateInvalid) {
      const [status] = await api("POST", "/api/dashboard/providers", admin, body);
      check(`provider create: ${label} -> 400`, status === 400, status);
    }
    const [pcCategoryMissingStatus] = await api("POST", "/api/dashboard/providers", admin, {
      name: name("pc-bad-category"),
      phone: phone("0791"),
      password,
      craftCategoryId: 999999999,
    });
    check("provider create: missing category -> 404", pcCategoryMissingStatus === 404, pcCategoryMissingStatus);
    const [pcConflictStatus] = await api("POST", "/api/dashboard/providers", admin, {
      name: name("pc-conflict"),
      phone: fixture.createdProviderPhone,
      password,
      craftCategoryId: fixture.craftA,
    });
    check("provider create: duplicate phone -> 409", pcConflictStatus === 409, pcConflictStatus);

    const [svStatus, svJson] = await api("POST", "/api/dashboard/catalog/public-services", admin, {
      categoryId: fixture.serviceCategoryA,
      name: name("service"),
      phone: phone("0794"),
      area: "Maadi",
      openFrom: "08:00",
      openTo: "16:00",
    });
    check("setup: public service created", svStatus === 201 && !!svJson?.item?.id, svJson);
    fixture.service = svJson?.item?.id;

    // -------------------------------------------- service Create validation ---
    const [scStatus, scJson] = await api("POST", "/api/dashboard/catalog/public-services", admin, {
      categoryId: fixture.serviceCategoryA,
      name: name("service-created"),
      phone: phone("0792"),
      area: "Nasr City",
      openFrom: "09:00",
      openTo: "17:00",
      // mass-assignment probes — ratings/ids are backend-owned
      id: 999999,
      ratingAvg: 5,
      ratingCount: 99,
      createdAt: "2000-01-01T00:00:00.000Z",
    });
    check("service create: valid payload -> 201", scStatus === 201 && !!scJson?.item?.id, scJson);
    fixture.createdService = scJson?.item?.id;
    const createdService = scJson?.item || {};
    check(
      "service create: ignores ids/ratings/timestamps",
      Number(createdService.id) !== 999999 &&
        Number(createdService.ratingAvg) === 0 &&
        Number(createdService.ratingCount) === 0,
      createdService
    );

    const serviceCreateInvalid = [
      ["missing name", { categoryId: fixture.serviceCategoryA }],
      ["empty name", { categoryId: fixture.serviceCategoryA, name: "   " }],
      ["bad time format", { categoryId: fixture.serviceCategoryA, name: name("sc-bad-time"), openFrom: "9:00" }],
      [
        "reversed hours",
        {
          categoryId: fixture.serviceCategoryA,
          name: name("sc-reversed"),
          openFrom: "22:00",
          openTo: "08:00",
        },
      ],
    ];
    for (const [label, body] of serviceCreateInvalid) {
      const [status] = await api("POST", "/api/dashboard/catalog/public-services", admin, body);
      check(`service create: ${label} -> 400`, status === 400, status);
    }
    const [scCategoryMissingStatus] = await api("POST", "/api/dashboard/catalog/public-services", admin, {
      categoryId: 999999999,
      name: name("sc-bad-category"),
    });
    check("service create: missing category -> 404", scCategoryMissingStatus === 404, scCategoryMissingStatus);

    const [rqStatus, rqJson] = await api("POST", "/api/dashboard/requests", admin, {
      clientId: fixture.clientA,
      providerId: fixture.providerA,
      note: name("request-original"),
    });
    check("setup: request created (pending)", rqStatus === 201 && rqJson?.item?.status === "pending", rqJson);
    fixture.request = rqJson?.item?.id;

    // Move to accepted so acceptedAt/timestamp guards have a non-null value.
    const [accStatus, accJson] = await api(
      "PATCH",
      `/api/dashboard/requests/${fixture.request}/status`,
      admin,
      { status: "accepted" }
    );
    check(
      "setup: request accepted via dedicated status route",
      accStatus === 200 && accJson?.item?.status === "accepted",
      accJson
    );

    // ------------------------------------------- unauthenticated edits (401)
    const protectedWrites = [
      ["client PATCH", "PATCH", `/api/dashboard/clients/${fixture.clientA}`, { name: "nope" }],
      ["provider PATCH", "PATCH", `/api/dashboard/providers/${fixture.providerA}`, { name: "nope" }],
      ["service PUT", "PUT", `/api/dashboard/catalog/public-services/${fixture.service}`, { name: "nope" }],
      ["order note PATCH", "PATCH", `/api/dashboard/requests/${fixture.request}/note`, { note: "nope" }],
      ["order status PATCH", "PATCH", `/api/dashboard/requests/${fixture.request}/status`, { status: "accepted" }],
      ["craft PUT", "PUT", `/api/dashboard/catalog/craft-categories/${fixture.craftA}`, { name: "nope" }],
      ["service category PUT", "PUT", `/api/dashboard/catalog/service-categories/${fixture.serviceCategoryA}`, { name: "nope" }],
    ];
    for (const [label, method, url, body] of protectedWrites) {
      const [status] = await api(method, url, null, body);
      check(`auth: ${label} without token -> 401`, status === 401, status);
    }
    const [badTokenStatus] = await api(
      "PATCH",
      `/api/dashboard/providers/${fixture.providerA}`,
      "not-a-real-token",
      { name: "nope" }
    );
    check("auth: provider PATCH with invalid token -> 401", badTokenStatus === 401, badTokenStatus);

    // -------------------------- existing category Edit flows are preserved ---
    const [craftUpdStatus, craftUpdJson] = await api(
      "PUT",
      `/api/dashboard/catalog/craft-categories/${fixture.craftA}`,
      admin,
      { name: name("craft-a-renamed") }
    );
    check(
      "regression: existing craft category PUT still updates",
      craftUpdStatus === 200 && craftUpdJson?.item?.name === name("craft-a-renamed"),
      craftUpdJson
    );

    const [scUpdStatus, scUpdJson] = await api(
      "PUT",
      `/api/dashboard/catalog/service-categories/${fixture.serviceCategoryA}`,
      admin,
      { name: name("service-cat-a-renamed") }
    );
    check(
      "regression: existing service category PUT still updates",
      scUpdStatus === 200 && scUpdJson?.item?.name === name("service-cat-a-renamed"),
      scUpdJson
    );

    // ------------------------------------------------- client Edit success ---
    const [[clientBefore]] = await conn.query(
      "SELECT passwordHash, ratingAvg, ratingCount, createdAt FROM clients WHERE id = ?",
      [fixture.clientA]
    );
    const clientNewPhone = phone("0793");
    const [clEditStatus, clEditJson] = await api(
      "PATCH",
      `/api/dashboard/clients/${fixture.clientA}`,
      admin,
      {
        name: name("client-a-edited"),
        phone: clientNewPhone,
        area: "Heliopolis",
        address: "2 Edit Street",
        lat: 30.1,
        lng: 31.2,
        // mass-assignment probes — all must be ignored
        id: 999999,
        password: "Hacked!1x",
        passwordHash: "hacked",
        ratingAvg: 5,
        ratingCount: 99,
        createdAt: "2000-01-01T00:00:00.000Z",
      }
    );
    check("client: successful edit -> 200", clEditStatus === 200, clEditJson);
    const editedClient = clEditJson?.client || {};
    check(
      "client: editable fields saved",
      editedClient.name === name("client-a-edited") &&
        editedClient.phone === clientNewPhone &&
        editedClient.area === "Heliopolis" &&
        editedClient.address === "2 Edit Street" &&
        Number(editedClient.lat) === 30.1 &&
        Number(editedClient.lng) === 31.2,
      editedClient
    );
    check(
      "client: no-fields response leaks no credentials",
      !("password" in editedClient) && !("passwordHash" in editedClient),
      Object.keys(editedClient)
    );
    check("client: immutable id not reassigned", Number(editedClient.id) === Number(fixture.clientA), editedClient.id);

    const [[clientAfter]] = await conn.query(
      "SELECT passwordHash, ratingAvg, ratingCount, createdAt FROM clients WHERE id = ?",
      [fixture.clientA]
    );
    check(
      "client: password/rating mass assignment ignored in DB",
      clientAfter.passwordHash === clientBefore.passwordHash &&
        Number(clientAfter.ratingAvg) === Number(clientBefore.ratingAvg) &&
        Number(clientAfter.ratingCount) === Number(clientBefore.ratingCount),
      { before: clientBefore, after: clientAfter }
    );
    check("client: createdAt not reassigned in DB", sameTime(clientAfter.createdAt, clientBefore.createdAt), {
      got: clientAfter.createdAt,
      expected: clientBefore.createdAt,
    });

    // -------------------------------------------- client Edit validation ----
    const clientInvalid = [
      ["empty name", { name: "   " }],
      ["empty phone", { phone: "" }],
      ["long area", { area: "x".repeat(121) }],
      ["lat out of range", { lat: 999 }],
      ["lng out of range", { lng: -999 }],
      ["no fields", {}],
    ];
    for (const [label, body] of clientInvalid) {
      const [status] = await api("PATCH", `/api/dashboard/clients/${fixture.clientA}`, admin, body);
      check(`client: ${label} -> 400`, status === 400, status);
    }
    const [clMissingStatus] = await api(
      "PATCH",
      "/api/dashboard/clients/999999999",
      admin,
      { name: name("missing") }
    );
    check("client: missing record -> 404", clMissingStatus === 404, clMissingStatus);
    const [clBadIdStatus] = await api("PATCH", "/api/dashboard/clients/abc", admin, { name: name("bad-id") });
    check("client: invalid id -> 400", clBadIdStatus === 400, clBadIdStatus);
    const [clConflictStatus, clConflictJson] = await api(
      "PATCH",
      `/api/dashboard/clients/${fixture.clientB}`,
      admin,
      { phone: clientNewPhone }
    );
    check("client: duplicate phone -> 409", clConflictStatus === 409, clConflictJson);

    // ----------------------------------------------- provider Edit success ---
    const [[providerBefore]] = await conn.query(
      `SELECT passwordHash, status, isActive, isBlocked, adminRatingOverride,
              ratingAvg, ratingCount, createdAt
         FROM providers WHERE id = ?`,
      [fixture.providerA]
    );
    const [[reviewsBefore]] = await conn.query(
      "SELECT COUNT(*) AS c FROM provider_reviews WHERE providerId = ?",
      [fixture.providerA]
    );
    const providerNewPhone = phone("0792");
    const [pvEditStatus, pvEditJson] = await api(
      "PATCH",
      `/api/dashboard/providers/${fixture.providerA}`,
      admin,
      {
        name: name("provider-a-edited"),
        phone: providerNewPhone,
        craftCategoryId: fixture.craftB,
        area: "Giza",
        address: "3 Edit Street",
        lat: 30.2,
        lng: 31.3,
        workFrom: "09:00",
        workTo: "17:00",
        // controlled admin fields
        status: "active",
        adminRatingOverride: 4.5,
        // mass-assignment probes — these must remain ignored
        id: 999999,
        password: "Hacked!1x",
        passwordHash: "hacked",
        isBlocked: true,
        ratingAvg: 5,
        ratingCount: 99,
        createdAt: "2000-01-01T00:00:00.000Z",
      }
    );
    check("provider: successful edit -> 200", pvEditStatus === 200, pvEditJson);
    const editedProvider = pvEditJson?.item || {};
    check(
      "provider: editable fields saved",
      editedProvider.name === name("provider-a-edited") &&
        editedProvider.phone === providerNewPhone &&
        Number(editedProvider.craftCategoryId) === Number(fixture.craftB) &&
        editedProvider.area === "Giza" &&
        editedProvider.address === "3 Edit Street" &&
        Number(editedProvider.lat) === 30.2 &&
        Number(editedProvider.lng) === 31.3 &&
        editedProvider.workFrom === "09:00" &&
        editedProvider.workTo === "17:00",
      editedProvider
    );
    check(
      "provider: status edit sets isActive but never exposes blocking/credentials",
      editedProvider.status === "active" &&
        editedProvider.isActive === true &&
        editedProvider.isBlocked === Boolean(providerBefore.isBlocked) &&
        !("password" in editedProvider) &&
        !("passwordHash" in editedProvider),
      {
        status: editedProvider.status,
        isActive: editedProvider.isActive,
        isBlocked: editedProvider.isBlocked,
      }
    );
    check(
      "provider: admin rating override saved without changing genuine ratings",
      Number(editedProvider.adminRatingOverride) === 4.5 &&
        Number(editedProvider.ratingAvg) === Number(providerBefore.ratingAvg) &&
        Number(editedProvider.ratingCount) === Number(providerBefore.ratingCount),
      { before: providerBefore, after: editedProvider }
    );
    check(
      "provider: immutable id not reassigned",
      Number(editedProvider.id) === Number(fixture.providerA),
      editedProvider.id
    );

    const [[providerAfter]] = await conn.query(
      `SELECT passwordHash, status, isActive, isBlocked, adminRatingOverride,
              ratingAvg, ratingCount, createdAt
         FROM providers WHERE id = ?`,
      [fixture.providerA]
    );
    check(
      "provider: createdAt not reassigned in DB",
      sameTime(providerAfter.createdAt, providerBefore.createdAt),
      { got: providerAfter.createdAt, expected: providerBefore.createdAt }
    );
    const [[reviewsAfter]] = await conn.query(
      "SELECT COUNT(*) AS c FROM provider_reviews WHERE providerId = ?",
      [fixture.providerA]
    );
    check(
      "rating policy: override does not alter credentials/blocking/genuine ratings",
      providerAfter.passwordHash === providerBefore.passwordHash &&
        providerAfter.status === "active" &&
        !!providerAfter.isActive &&
        Boolean(providerAfter.isBlocked) === Boolean(providerBefore.isBlocked) &&
        Number(providerAfter.adminRatingOverride) === 4.5 &&
        Number(providerAfter.ratingAvg) === Number(providerBefore.ratingAvg) &&
        Number(providerAfter.ratingCount) === Number(providerBefore.ratingCount),
      { before: providerBefore, after: providerAfter }
    );
    check(
      "rating policy: no provider_reviews fabricated or altered",
      Number(reviewsAfter.c) === Number(reviewsBefore.c) && Number(reviewsAfter.c) === 0,
      { before: reviewsBefore.c, after: reviewsAfter.c }
    );

    const [pvRejectStatus, pvRejectJson] = await api(
      "PATCH",
      `/api/dashboard/providers/${fixture.providerA}`,
      admin,
      { status: "rejected", adminRatingOverride: null }
    );
    check(
      "provider: status can return to rejected and clear the override",
      pvRejectStatus === 200 &&
        pvRejectJson?.item?.status === "rejected" &&
        pvRejectJson?.item?.isActive === false &&
        pvRejectJson?.item?.adminRatingOverride == null,
      pvRejectJson
    );

    // -------------------------------------------- provider Edit validation ---
    const providerInvalid = [
      ["empty name", { name: "   " }],
      ["long phone", { phone: "x".repeat(31) }],
      ["bad time format", { workFrom: "25:00" }],
      ["reversed work hours", { workFrom: "18:00", workTo: "09:00" }],
      ["lat out of range", { lat: 999 }],
      ["invalid status", { status: "blocked" }],
      ["invalid rating override", { adminRatingOverride: 6 }],
      ["non half-star rating override", { adminRatingOverride: 4.25 }],
      ["blocking alone is not editable", { isBlocked: true }],
      ["credentials alone are not editable", { password: "Hacked!1x" }],
      ["no fields", {}],
    ];
    for (const [label, body] of providerInvalid) {
      const [status] = await api("PATCH", `/api/dashboard/providers/${fixture.providerA}`, admin, body);
      check(`provider: ${label} -> 400`, status === 400, status);
    }
    const [craftMissingStatus, craftMissingJson] = await api(
      "PATCH",
      `/api/dashboard/providers/${fixture.providerA}`,
      admin,
      { craftCategoryId: 999999999 }
    );
    check("provider: missing craft category -> 404", craftMissingStatus === 404, craftMissingJson);
    const [pvMissingStatus] = await api(
      "PATCH",
      "/api/dashboard/providers/999999999",
      admin,
      { name: name("missing") }
    );
    check("provider: missing record -> 404", pvMissingStatus === 404, pvMissingStatus);
    const [pvBadIdStatus] = await api("PATCH", "/api/dashboard/providers/abc", admin, { name: name("bad-id") });
    check("provider: invalid id -> 400", pvBadIdStatus === 400, pvBadIdStatus);
    const [pvConflictStatus, pvConflictJson] = await api(
      "PATCH",
      `/api/dashboard/providers/${fixture.providerB}`,
      admin,
      { phone: providerNewPhone }
    );
    check("provider: duplicate phone -> 409", pvConflictStatus === 409, pvConflictJson);

    // relationship guard: provider B still owns craft A
    const [craftDeleteStatus, craftDeleteJson] = await api(
      "DELETE",
      `/api/dashboard/catalog/craft-categories/${fixture.craftA}`,
      admin
    );
    check(
      "relationship: craft category with providers cannot be deleted (409)",
      craftDeleteStatus === 409,
      craftDeleteJson
    );

    // -------------------------------------------- provider Delete dependency ---
    const [pvDepDeleteStatus, pvDepDeleteJson] = await api(
      "DELETE",
      `/api/dashboard/providers/${fixture.providerA}`,
      admin
    );
    check(
      "provider delete: request history blocks deletion (409)",
      pvDepDeleteStatus === 409,
      pvDepDeleteJson
    );
    const [[pvStillThere]] = await conn.query(
      "SELECT COUNT(*) AS n FROM providers WHERE id = ?",
      [fixture.providerA]
    );
    check("provider delete: blocked provider row is preserved", Number(pvStillThere.n) === 1, pvStillThere);

    // ------------------------------------------------- service Edit success ---
    const [[serviceBefore]] = await conn.query(
      "SELECT ratingAvg, ratingCount, createdAt FROM public_services WHERE id = ?",
      [fixture.service]
    );
    const [svEditStatus, svEditJson] = await api(
      "PUT",
      `/api/dashboard/catalog/public-services/${fixture.service}`,
      admin,
      {
        categoryId: fixture.serviceCategoryB,
        name: name("service-edited"),
        phone: phone("0791"),
        area: "Nasr City",
        address: "4 Edit Street",
        lat: 30.3,
        lng: 31.4,
        openFrom: "09:30",
        openTo: "18:30",
        menuUrl: "https://example.com/menu",
        // mass-assignment probes
        id: 999999,
        ratingAvg: 5,
        ratingCount: 99,
        createdAt: "2000-01-01T00:00:00.000Z",
      }
    );
    check("service: successful edit -> 200", svEditStatus === 200, svEditJson);
    const editedService = svEditJson?.item || {};
    check(
      "service: editable fields saved",
      Number(editedService.categoryId) === Number(fixture.serviceCategoryB) &&
        editedService.name === name("service-edited") &&
        editedService.area === "Nasr City" &&
        editedService.address === "4 Edit Street" &&
        Number(editedService.lat) === 30.3 &&
        Number(editedService.lng) === 31.4 &&
        editedService.openFrom === "09:30" &&
        editedService.openTo === "18:30" &&
        editedService.menuUrl === "https://example.com/menu",
      editedService
    );
    check(
      "service: immutable id not reassigned",
      Number(editedService.id) === Number(fixture.service),
      editedService.id
    );

    const [[serviceAfter]] = await conn.query(
      "SELECT ratingAvg, ratingCount, createdAt FROM public_services WHERE id = ?",
      [fixture.service]
    );
    check(
      "service: ratings/createdAt not assignable via edit",
      Number(serviceAfter.ratingAvg) === Number(serviceBefore.ratingAvg) &&
        Number(serviceAfter.ratingCount) === Number(serviceBefore.ratingCount) &&
        sameTime(serviceAfter.createdAt, serviceBefore.createdAt),
      { before: serviceBefore, after: serviceAfter }
    );

    // --------------------------------------------- service Edit validation ---
    const serviceInvalid = [
      ["empty name", { name: "   " }],
      ["bad time format", { openFrom: "9:00" }],
      ["reversed hours", { openFrom: "22:00", openTo: "08:00" }],
      ["lat out of range", { lat: 999 }],
      ["no fields", {}],
    ];
    for (const [label, body] of serviceInvalid) {
      const [status] = await api("PUT", `/api/dashboard/catalog/public-services/${fixture.service}`, admin, body);
      check(`service: ${label} -> 400`, status === 400, status);
    }
    const [svCategoryMissingStatus, svCategoryMissingJson] = await api(
      "PUT",
      `/api/dashboard/catalog/public-services/${fixture.service}`,
      admin,
      { categoryId: 999999999 }
    );
    check("service: missing category -> 404", svCategoryMissingStatus === 404, svCategoryMissingJson);
    const [svMissingStatus] = await api(
      "PUT",
      "/api/dashboard/catalog/public-services/999999999",
      admin,
      { name: name("missing") }
    );
    check("service: missing record -> 404", svMissingStatus === 404, svMissingStatus);
    const [svBadIdStatus] = await api("PUT", "/api/dashboard/catalog/public-services/abc", admin, { name: name("x") });
    check("service: invalid id -> 400", svBadIdStatus === 400, svBadIdStatus);

    // -------------------------------------------- service Delete dependency ---
    // A dedicated disposable table simulates a future table that points at a
    // public service. The guard must refuse deletion without removing anything.
    const depTable = `e2e_edit_service_deps_${uniq.replace(/[^a-zA-Z0-9_]/g, "_")}`;
    fixture.serviceDependencyTable = depTable;
    await conn.query(
      `CREATE TABLE \`${depTable}\` (
         \`id\` int(11) NOT NULL AUTO_INCREMENT,
         \`publicServiceId\` int(11) NOT NULL,
         PRIMARY KEY (\`id\`)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
    await conn.query(`INSERT INTO \`${depTable}\` (\`publicServiceId\`) VALUES (?)`, [fixture.service]);

    const [svDepDeleteStatus, svDepDeleteJson] = await api(
      "DELETE",
      `/api/dashboard/catalog/public-services/${fixture.service}`,
      admin
    );
    check(
      "service delete: dependent record blocks deletion (409)",
      svDepDeleteStatus === 409 && Number(svDepDeleteJson?.dependencyCount) >= 1,
      svDepDeleteJson
    );
    const [[svStillThere]] = await conn.query(
      "SELECT COUNT(*) AS n FROM public_services WHERE id = ?",
      [fixture.service]
    );
    check("service delete: blocked service row is preserved", Number(svStillThere.n) === 1, svStillThere);

    await conn.query(`DROP TABLE IF EXISTS \`${depTable}\``);
    fixture.serviceDependencyTable = null;

    // --------------------------------------- order note Edit + mass assignment
    const [[requestBefore]] = await conn.query(
      `SELECT id, clientId, providerId, note, status, price, priceOfferStatus,
              createdAt, acceptedAt, rejectedAt
         FROM service_requests WHERE id = ?`,
      [fixture.request]
    );
    const updatedNote = name("request-edited");
    const [noteStatus, noteJson] = await api(
      "PATCH",
      `/api/dashboard/requests/${fixture.request}/note`,
      admin,
      {
        note: updatedNote,
        // mass-assignment probes — all must be ignored
        id: 999999,
        status: "rejected",
        clientId: fixture.clientB,
        providerId: fixture.providerB,
        price: 999,
        priceOfferStatus: "accepted",
        createdAt: "2000-01-01T00:00:00.000Z",
        acceptedAt: null,
      }
    );
    check("order: note edit -> 200", noteStatus === 200, noteJson);
    check("order: note saved", noteJson?.item?.note === updatedNote, noteJson?.item?.note);

    const [[requestAfter]] = await conn.query(
      `SELECT id, clientId, providerId, note, status, price, priceOfferStatus,
              createdAt, acceptedAt, rejectedAt
         FROM service_requests WHERE id = ?`,
      [fixture.request]
    );
    check(
      "order: note-only edit preserves status/ownership/timestamps/price",
      Number(requestAfter.id) === Number(requestBefore.id) &&
        Number(requestAfter.clientId) === Number(requestBefore.clientId) &&
        Number(requestAfter.providerId) === Number(requestBefore.providerId) &&
        requestAfter.note === updatedNote &&
        requestAfter.status === requestBefore.status &&
        Number(requestAfter.price) === Number(requestBefore.price) &&
        requestAfter.priceOfferStatus === requestBefore.priceOfferStatus &&
        sameTime(requestAfter.createdAt, requestBefore.createdAt) &&
        sameTime(requestAfter.acceptedAt, requestBefore.acceptedAt) &&
        sameTime(requestAfter.rejectedAt, requestBefore.rejectedAt),
      { before: requestBefore, after: requestAfter }
    );

    const noteInvalid = [
      ["numeric note", { note: 123 }],
      ["note too long", { note: "x".repeat(2001) }],
      ["missing note field", { text: "ignored" }],
    ];
    for (const [label, body] of noteInvalid) {
      const [status] = await api("PATCH", `/api/dashboard/requests/${fixture.request}/note`, admin, body);
      check(`order: ${label} -> 400`, status === 400, status);
    }
    const [noteMissingStatus] = await api(
      "PATCH",
      "/api/dashboard/requests/999999999/note",
      admin,
      { note: name("missing") }
    );
    check("order: note edit missing record -> 404", noteMissingStatus === 404, noteMissingStatus);
    const [noteBadIdStatus] = await api("PATCH", "/api/dashboard/requests/abc/note", admin, { note: "x" });
    check("order: note edit invalid id -> 400", noteBadIdStatus === 400, noteBadIdStatus);

    // ---------------------------------- dedicated status route still guarded
    const [nonSettableStatus, nonSettableJson] = await api(
      "PATCH",
      `/api/dashboard/requests/${fixture.request}/status`,
      admin,
      { status: "completed" }
    );
    check(
      "status: non-settable status still rejected (400)",
      nonSettableStatus === 400,
      nonSettableJson
    );
    const [revertStatus, revertJson] = await api(
      "PATCH",
      `/api/dashboard/requests/${fixture.request}/status`,
      admin,
      { status: "pending" }
    );
    check("status: accepted -> pending still rejected (409)", revertStatus === 409, revertJson);
    const [switchStatus, switchJson] = await api(
      "PATCH",
      `/api/dashboard/requests/${fixture.request}/status`,
      admin,
      { status: "rejected" }
    );
    check(
      "status: dedicated accepted -> rejected route still works",
      switchStatus === 200 && switchJson?.item?.status === "rejected",
      switchJson
    );

    // ------------------- status route: mass-assignment protection ----------
    const [[beforeStatusPatch]] = await conn.query(
      `SELECT id, clientId, providerId, note, status, price, priceOfferStatus,
              createdAt, acceptedAt, rejectedAt
         FROM service_requests WHERE id = ?`,
      [fixture.request]
    );
    const [guardedStatus, guardedJson] = await api(
      "PATCH",
      `/api/dashboard/requests/${fixture.request}/status`,
      admin,
      {
        status: "accepted",
        // mass-assignment probes — only `status` (and its own timestamps) may change
        id: 999999,
        note: "hacked via status route",
        clientId: fixture.clientB,
        providerId: fixture.providerB,
        price: 999,
        priceOfferStatus: "accepted",
        createdAt: "2000-01-01T00:00:00.000Z",
      }
    );
    check("status: valid transition still works with extra fields -> 200", guardedStatus === 200, guardedJson);
    check(
      "status: response reflects the new status only",
      guardedJson?.item?.status === "accepted",
      guardedJson?.item?.status
    );

    const [[afterStatusPatch]] = await conn.query(
      `SELECT id, clientId, providerId, note, status, price, priceOfferStatus,
              createdAt, acceptedAt, rejectedAt
         FROM service_requests WHERE id = ?`,
      [fixture.request]
    );
    check(
      "status: status route cannot edit note/ownership/price/id/createdAt",
      Number(afterStatusPatch.id) === Number(beforeStatusPatch.id) &&
        Number(afterStatusPatch.clientId) === Number(beforeStatusPatch.clientId) &&
        Number(afterStatusPatch.providerId) === Number(beforeStatusPatch.providerId) &&
        afterStatusPatch.note === beforeStatusPatch.note &&
        Number(afterStatusPatch.price) === Number(beforeStatusPatch.price) &&
        afterStatusPatch.priceOfferStatus === beforeStatusPatch.priceOfferStatus &&
        sameTime(afterStatusPatch.createdAt, beforeStatusPatch.createdAt),
      { before: beforeStatusPatch, after: afterStatusPatch }
    );
    check(
      "status: decision timestamps are maintained by the status route",
      afterStatusPatch.status === "accepted" &&
        !!afterStatusPatch.acceptedAt &&
        afterStatusPatch.rejectedAt == null,
      { after: afterStatusPatch }
    );
  } finally {
    // ------------------------------------------------------------- cleanup
    if (fixture.request) {
      const [s] = await api("DELETE", `/api/dashboard/requests/${fixture.request}`, admin);
      check("cleanup: e2e request deleted", s === 200, s);
    }
    if (fixture.serviceDependencyTable) {
      await conn.query(`DROP TABLE IF EXISTS \`${fixture.serviceDependencyTable}\``);
      fixture.serviceDependencyTable = null;
    }
    for (const key of ["service", "createdService"]) {
      if (!fixture[key]) continue;
      const [s] = await api("DELETE", `/api/dashboard/catalog/public-services/${fixture[key]}`, admin);
      check(`cleanup: e2e ${key} deleted`, s === 200, s);
    }
    for (const [key, url] of [
      ["serviceCategoryA", "service-categories"],
      ["serviceCategoryB", "service-categories"],
    ]) {
      if (!fixture[key]) continue;
      const [s] = await api("DELETE", `/api/dashboard/catalog/${url}/${fixture[key]}`, admin);
      check(`cleanup: e2e ${key} deleted`, s === 200, s);
    }
    for (const key of ["providerA", "providerB", "createdProvider"]) {
      if (!fixture[key]) continue;
      const [s] = await api("DELETE", `/api/dashboard/providers/${fixture[key]}`, admin);
      check(`cleanup: e2e ${key} deleted`, s === 200, s);
    }
    for (const key of ["clientA", "clientB"]) {
      if (!fixture[key]) continue;
      const [s] = await api("DELETE", `/api/dashboard/clients/${fixture[key]}`, admin);
      check(`cleanup: e2e ${key} deleted`, s === 200, s);
    }
    for (const key of ["craftA", "craftB"]) {
      if (!fixture[key]) continue;
      const [s] = await api("DELETE", `/api/dashboard/catalog/craft-categories/${fixture[key]}`, admin);
      check(`cleanup: e2e ${key} deleted`, s === 200, s);
    }

    const [[residual]] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM service_requests WHERE note LIKE 'e2e-edit-%') +
         (SELECT COUNT(*) FROM providers WHERE name LIKE 'e2e-edit-%') +
         (SELECT COUNT(*) FROM clients WHERE name LIKE 'e2e-edit-%') +
         (SELECT COUNT(*) FROM public_services WHERE name LIKE 'e2e-edit-%') +
         (SELECT COUNT(*) FROM craft_categories WHERE name LIKE 'e2e-edit-%') +
         (SELECT COUNT(*) FROM service_categories WHERE name LIKE 'e2e-edit-%') AS leftover`
    );
    check("cleanup: no e2e residue", Number(residual?.leftover) === 0, residual);

    await conn.end();
    console.log(`\ndashboard-edit: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
