/**
 * Client credential security tests.
 *
 * Proves the final Client-credential design:
 *  - Clients have NO operational login/session route (404).
 *  - A Client created through the Dashboard stores NULL in `passwordHash`
 *    (explicit "no credential"), not "" and not a bcrypt hash.
 *  - A password supplied in the create payload is ignored (no credential is
 *    ever accepted or stored for a Client).
 *  - No API response leaks a password/hash field.
 *  - An empty password cannot authenticate through any available login route.
 *  - bcrypt cannot validate an empty/NULL stored hash.
 *
 * Runs against the REAL server and REAL (isolated test) database. Fixtures are
 * created and removed inside this suite. Exactly ONE admin login is used so
 * the chain stays inside the shared auth rate limiter.
 */
const path = require("path");

const B = process.env.TEST_BASE_URL || "http://localhost:4000";
const backendRoot = path.resolve(__dirname, "..");

require(path.join(backendRoot, "node_modules/dotenv")).config({
  path: path.join(backendRoot, ".env"),
});

const mysql = require(path.join(backendRoot, "node_modules/mysql2/promise"));
const bcrypt = require(path.join(backendRoot, "node_modules/bcryptjs"));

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

(async () => {
  const conn = await db();
  let admin = null;
  const created = [];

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
    const uniq = `${stamp}-${Math.random().toString(36).slice(2, 7)}`;
    const label = (suffix) => `e2e-nocred-${suffix}-${uniq}`;
    const phone = (prefix) => `${prefix}${String(stamp).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;

    // --------------------------------- create with NO password in the payload
    const [createStatus, createJson] = await api("POST", "/api/dashboard/clients", admin, {
      name: label("plain"),
      phone: phone("0791"),
      area: "Nasr City",
    });
    const newClient = createJson?.client || {};
    check("create: client created without a password field", createStatus === 201 && !!newClient.id, createJson);
    check(
      "create: response leaks no password/hash field",
      !("password" in newClient) && !("passwordHash" in newClient),
      Object.keys(newClient)
    );
    if (newClient.id) created.push(newClient.id);

    // ----------------------------- create WITH a password payload (ignored)
    const [forcedStatus, forcedJson] = await api("POST", "/api/dashboard/clients", admin, {
      name: label("forced"),
      phone: phone("0792"),
      password: "ClientDefault!123",
      passwordHash: "$2a$10$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    });
    const forcedClient = forcedJson?.client || {};
    check("create: client with supplied password still created", forcedStatus === 201 && !!forcedClient.id, forcedJson);
    if (forcedClient.id) created.push(forcedClient.id);

    // ------------------------------------------ persisted credential state
    if (created.length) {
      const placeholders = created.map(() => "?").join(",");
      const [rows] = await conn.query(
        `SELECT id, passwordHash FROM clients WHERE id IN (${placeholders})`,
        created
      );
      const byId = new Map(rows.map((r) => [Number(r.id), r.passwordHash]));
      const plainHash = byId.get(Number(newClient.id));
      const forcedHash = byId.get(Number(forcedClient.id));

      check("db: new client stores NULL (no credential), not empty string", plainHash === null, {
        value: plainHash,
      });
      check("db: supplied password/hash payload is ignored (still NULL)", forcedHash === null, {
        value: forcedHash,
      });
      check(
        "db: no bcrypt-shaped hash is stored for either client",
        ![plainHash, forcedHash].some((h) => typeof h === "string" && h.length === 60),
        { plainHash, forcedHash }
      );
    }

    // ---------------------------------------- no client login route exists
    const [clientLoginStatus] = await api("POST", "/api/client/auth/login", null, {
      phone: phone("0793"),
      password: "",
    });
    check("auth: no Client login route is mounted (404)", clientLoginStatus === 404, {
      status: clientLoginStatus,
    });

    // ------------------------------- empty password cannot authenticate
    const [emptyStatus, emptyJson] = await api("POST", "/api/dashboard/auth/login", null, {
      email: "admin@example.com",
      password: "",
    });
    check("auth: empty password is rejected before password comparison", emptyStatus === 400, {
      status: emptyStatus,
      body: emptyJson,
    });

    const emptyVsEmpty = await bcrypt.compare("", "");
    check("bcrypt: empty password cannot match an empty stored hash", emptyVsEmpty === false, {
      emptyVsEmpty,
    });

    let emptyVsNullRejected = false;
    try {
      const result = await bcrypt.compare("", null);
      emptyVsNullRejected = result !== true;
    } catch (_) {
      emptyVsNullRejected = true;
    }
    check("bcrypt: empty password cannot match a NULL stored hash", emptyVsNullRejected);
  } finally {
    for (const id of created) {
      try {
        await api("DELETE", `/api/dashboard/clients/${id}`, admin);
      } catch (_) {
        // best-effort cleanup
      }
    }
    await conn.end();
  }

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
})().catch((e) => {
  console.error("CLIENT_CREDENTIAL_TEST_ERROR", e.message || e);
  process.exit(1);
});
