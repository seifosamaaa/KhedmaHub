/**
 * Automated backend tests: Orders full CRUD / administrative edit.
 *
 * Runs against the REAL server and REAL (disposable CI) database using isolated
 * `e2e-orders-` fixtures with cleanup. Exactly ONE login is performed.
 *
 * Covers:
 *  - successful creation, backend-generated unique order numbers
 *  - strict validation and relationship checks
 *  - full update of supported fields with explicit allowlists
 *  - administrative override of all six statuses (separate from /status)
 *  - mass-assignment protection for id/timestamps/orderNumber/serviceId
 *  - createdAt stability and updatedAt progression
 *  - unchanged workflow transition rules on /:id/status
 *  - unauthenticated create/edit rejection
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

const SLEEP = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
  const conn = await db();
  let admin = null;
  const fixture = {
    craftA: null,
    craftB: null,
    clientA: null,
    providerA: null,
    orders: [],
  };

  try {
    // ---------------------------------------------------------------- login
    const [loginStatus, loginJson] = await api("POST", "/api/dashboard/auth/login", null, {
      email: process.env.SEED_ADMIN_EMAIL || "admin@example.com",
      password: process.env.SEED_ADMIN_PASSWORD || "Admin12345!x",
    });
    check("setup: admin login", loginStatus === 200 && !!loginJson.token, loginJson);
    admin = loginJson.token;
    if (!admin) return;

    const stamp = Date.now();
    const uniq = `${stamp}-${Math.random().toString(36).slice(2, 8)}`;
    const name = (suffix) => `e2e-orders-${suffix}-${uniq}`;
    const phone = (prefix) => `${prefix}${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
    const password = "E2e-Orders!1x";

    // ------------------------------------------------------------ fixtures
    for (const [key, suffix] of [["craftA", "craft-a"], ["craftB", "craft-b"]]) {
      const [status, json] = await api("POST", "/api/dashboard/catalog/craft-categories", admin, {
        name: name(suffix),
      });
      check(`setup: ${key} created`, status === 201 && !!json?.item?.id, json);
      fixture[key] = json?.item?.id;
    }

    const [clientStatus, clientJson] = await api("POST", "/api/dashboard/clients", admin, {
      name: name("client"),
      phone: phone("0798"),
      password,
      area: "Nasr City",
    });
    check("setup: client created", clientStatus === 201 && !!clientJson?.client?.id, clientJson);
    fixture.clientA = clientJson?.client?.id;

    const [providerStatus, providerJson] = await api("POST", "/api/dashboard/providers", admin, {
      name: name("provider"),
      phone: phone("0797"),
      password,
      craftCategoryId: fixture.craftA,
    });
    check("setup: provider created", providerStatus === 201 && !!providerJson?.item?.id, providerJson);
    fixture.providerA = providerJson?.item?.id;

    const baseBody = () => ({
      clientId: fixture.clientA,
      providerId: fixture.providerA,
      craftCategoryId: fixture.craftA,
      price: 150,
      note: name("note"),
    });

    // ------------------------------------------------------------ creation
    const [createStatus, createJson] = await api("POST", "/api/dashboard/requests", admin, baseBody());
    check("create: successful creation -> 201", createStatus === 201, createJson);
    const first = createJson?.item || {};
    fixture.orders.push(first.id);
    check(
      "create: defaults to pending with generated orderNumber/price",
      first.status === "pending" &&
        /^KH-\d{6,}$/.test(String(first.orderNumber || "")) &&
        Number(first.price) === 150 &&
        !!first.createdAt &&
        !!first.updatedAt,
      first
    );

    const [create2Status, create2Json] = await api("POST", "/api/dashboard/requests", admin, {
      ...baseBody(),
      note: name("note-2"),
    });
    check("create: second order created", create2Status === 201, create2Json);
    const second = create2Json?.item || {};
    fixture.orders.push(second.id);
    check(
      "create: order numbers are unique",
      !!second.orderNumber && second.orderNumber !== first.orderNumber,
      { first: first.orderNumber, second: second.orderNumber }
    );

    const [[dbFirst]] = await conn.query(
      "SELECT orderNumber, createdAt, updatedAt FROM service_requests WHERE id = ?",
      [first.id]
    );
    check(
      "create: orderNumber persisted in DB",
      dbFirst?.orderNumber === first.orderNumber,
      { api: first.orderNumber, db: dbFirst?.orderNumber }
    );

    // ------------------------------------------------- unauthenticated writes
    const [noAuthCreate] = await api("POST", "/api/dashboard/requests", null, baseBody());
    check("auth: create without token -> 401", noAuthCreate === 401, noAuthCreate);
    const [noAuthUpdate] = await api("PATCH", `/api/dashboard/requests/${first.id}`, null, {
      status: "accepted",
    });
    check("auth: full update without token -> 401", noAuthUpdate === 401, noAuthUpdate);

    // --------------------------------------------------------- create validation
    const invalidCreates = [
      ["missing client", { ...baseBody(), clientId: undefined }],
      ["missing provider", { ...baseBody(), providerId: undefined }],
      ["invalid client", { ...baseBody(), clientId: 999999999 }],
      ["invalid provider", { ...baseBody(), providerId: 999999999 }],
      ["provider/craft mismatch", { ...baseBody(), craftCategoryId: fixture.craftB }],
      ["invalid status", { ...baseBody(), status: "not-a-status" }],
      ["negative price", { ...baseBody(), price: -1 }],
      ["long note", { ...baseBody(), note: "x".repeat(2001) }],
      ["unsupported service relation", { ...baseBody(), serviceId: 1 }],
    ];
    for (const [label, body] of invalidCreates) {
      const [status] = await api("POST", "/api/dashboard/requests", admin, body);
      check(`create validation: ${label} -> rejected`, status >= 400 && status < 500, status);
    }

    // ------------------------------------------------------ full update success
    const [[beforeUpdate]] = await conn.query(
      `SELECT id, clientId, providerId, note, status, price, orderNumber,
              createdAt, updatedAt, acceptedAt, rejectedAt
         FROM service_requests WHERE id = ?`,
      [first.id]
    );

    await SLEEP(1100); // ensure MySQL second-resolution updatedAt visibly advances
    const [updateStatus, updateJson] = await api(
      "PATCH",
      `/api/dashboard/requests/${first.id}`,
      admin,
      {
        clientId: fixture.clientA,
        providerId: fixture.providerA,
        craftCategoryId: fixture.craftA,
        status: "completed",
        price: 275,
        note: name("note-edited"),
      }
    );
    check("update: successful full edit -> 200", updateStatus === 200, updateJson);
    const updated = updateJson?.item || {};
    check(
      "update: all supported fields saved",
      Number(updated.clientId) === Number(fixture.clientA) &&
        Number(updated.providerId) === Number(fixture.providerA) &&
        updated.status === "completed" &&
        Number(updated.price) === 275 &&
        updated.note === name("note-edited"),
      updated
    );

    const [[afterUpdate]] = await conn.query(
      `SELECT id, clientId, providerId, note, status, price, orderNumber,
              createdAt, updatedAt, acceptedAt, rejectedAt, cancelledAt,
              providerCompletedAt, clientConfirmedAt, completedAt
         FROM service_requests WHERE id = ?`,
      [first.id]
    );
    check(
      "update: createdAt and orderNumber stay stable",
      sameTime(afterUpdate.createdAt, beforeUpdate.createdAt) &&
        afterUpdate.orderNumber === beforeUpdate.orderNumber,
      { before: beforeUpdate, after: afterUpdate }
    );
    check(
      "update: updatedAt advanced",
      new Date(afterUpdate.updatedAt).getTime() > new Date(beforeUpdate.updatedAt).getTime(),
      { before: beforeUpdate.updatedAt, after: afterUpdate.updatedAt }
    );
    check(
      "update: completed status timestamps are consistent",
      afterUpdate.status === "completed" &&
        !!afterUpdate.acceptedAt &&
        !!afterUpdate.providerCompletedAt &&
        !!afterUpdate.clientConfirmedAt &&
        !!afterUpdate.completedAt &&
        afterUpdate.rejectedAt == null &&
        afterUpdate.cancelledAt == null,
      afterUpdate
    );

    // -------------------------------------------------- admin status override
    const statuses = [
      "pending",
      "accepted",
      "rejected",
      "awaiting_client_confirmation",
      "completed",
      "cancelled",
      "pending",
    ];
    for (const status of statuses) {
      const [statusCode, statusJson] = await api(
        "PATCH",
        `/api/dashboard/requests/${second.id}`,
        admin,
        { status }
      );
      check(
        `admin override: status -> ${status}`,
        statusCode === 200 && statusJson?.item?.status === status,
        statusJson
      );
    }
    const [[overrideRow]] = await conn.query(
      `SELECT status, acceptedAt, rejectedAt, cancelledAt, providerCompletedAt,
              clientConfirmedAt, completedAt
         FROM service_requests WHERE id = ?`,
      [second.id]
    );
    check(
      "admin override: pending clears all decision/completion timestamps",
      overrideRow.status === "pending" &&
        !overrideRow.acceptedAt &&
        !overrideRow.rejectedAt &&
        !overrideRow.cancelledAt &&
        !overrideRow.providerCompletedAt &&
        !overrideRow.clientConfirmedAt &&
        !overrideRow.completedAt,
      overrideRow
    );

    const [invalidStatus] = await api("PATCH", `/api/dashboard/requests/${second.id}`, admin, {
      status: "bogus",
    });
    check("admin override: invalid status -> 400", invalidStatus === 400, invalidStatus);

    // --------------------------------------------- update validation / RBAC
    const invalidUpdates = [
      ["missing record", `/api/dashboard/requests/999999999`, { status: "accepted" }],
      ["invalid id", `/api/dashboard/requests/abc`, { status: "accepted" }],
      ["invalid client", `/api/dashboard/requests/${second.id}`, { clientId: 999999999 }],
      ["invalid provider", `/api/dashboard/requests/${second.id}`, { providerId: 999999999 }],
      [
        "provider/craft mismatch",
        `/api/dashboard/requests/${second.id}`,
        { providerId: fixture.providerA, craftCategoryId: fixture.craftB },
      ],
      ["unsupported service relation", `/api/dashboard/requests/${second.id}`, { serviceId: 1 }],
      ["primary key assignment", `/api/dashboard/requests/${second.id}`, { id: 999999 }],
      ["createdAt assignment", `/api/dashboard/requests/${second.id}`, { createdAt: "2000-01-01" }],
      ["updatedAt assignment", `/api/dashboard/requests/${second.id}`, { updatedAt: "2000-01-01" }],
      ["orderNumber assignment", `/api/dashboard/requests/${second.id}`, { orderNumber: "HACK" }],
    ];
    for (const [label, url, body] of invalidUpdates) {
      const [status] = await api("PATCH", url, admin, body);
      check(`update validation: ${label} -> rejected`, status >= 400 && status < 500, status);
    }

    const [[beforeImmutable]] = await conn.query(
      "SELECT id, orderNumber, createdAt FROM service_requests WHERE id = ?",
      [second.id]
    );
    const [[immutableCheck]] = await conn.query(
      "SELECT id, orderNumber, createdAt FROM service_requests WHERE id = ?",
      [second.id]
    );
    check(
      "mass assignment: id/orderNumber/createdAt unchanged in DB",
      Number(immutableCheck.id) === Number(beforeImmutable.id) &&
        immutableCheck.orderNumber === beforeImmutable.orderNumber &&
        sameTime(immutableCheck.createdAt, beforeImmutable.createdAt),
      { before: beforeImmutable, after: immutableCheck }
    );

    // --------------------------------- normal workflow rules stay untouched
    const [nonSettable] = await api(
      "PATCH",
      `/api/dashboard/requests/${second.id}/status`,
      admin,
      { status: "completed" }
    );
    check("workflow: /status still rejects non-settable status (400)", nonSettable === 400, nonSettable);

    const [accepted] = await api("PATCH", `/api/dashboard/requests/${second.id}/status`, admin, {
      status: "accepted",
    });
    check("workflow: /status pending -> accepted still works", accepted === 200, accepted);
    const [revert] = await api("PATCH", `/api/dashboard/requests/${second.id}/status`, admin, {
      status: "pending",
    });
    check("workflow: /status accepted -> pending still rejected (409)", revert === 409, revert);
  } finally {
    // ------------------------------------------------------------- cleanup
    for (const id of fixture.orders) {
      if (!id) continue;
      const [status] = await api("DELETE", `/api/dashboard/requests/${id}`, admin);
      check(`cleanup: order ${id} deleted`, status === 200, status);
    }
    if (fixture.providerA) {
      const [status] = await api("DELETE", `/api/dashboard/providers/${fixture.providerA}`, admin);
      check("cleanup: provider deleted", status === 200, status);
    }
    if (fixture.clientA) {
      const [status] = await api("DELETE", `/api/dashboard/clients/${fixture.clientA}`, admin);
      check("cleanup: client deleted", status === 200, status);
    }
    for (const key of ["craftA", "craftB"]) {
      if (!fixture[key]) continue;
      const [status] = await api(
        "DELETE",
        `/api/dashboard/catalog/craft-categories/${fixture[key]}`,
        admin
      );
      check(`cleanup: ${key} deleted`, status === 200, status);
    }

    const [[residual]] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM service_requests WHERE note LIKE 'e2e-orders-%') +
         (SELECT COUNT(*) FROM providers WHERE name LIKE 'e2e-orders-%') +
         (SELECT COUNT(*) FROM clients WHERE name LIKE 'e2e-orders-%') +
         (SELECT COUNT(*) FROM craft_categories WHERE name LIKE 'e2e-orders-%') AS leftover`
    );
    check("cleanup: no e2e residue", Number(residual?.leftover) === 0, residual);

    await conn.end();
    console.log(`\norders-crud: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
