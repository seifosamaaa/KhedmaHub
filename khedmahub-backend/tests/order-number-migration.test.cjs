/**
 * Isolated tests for the orderNumber schema migration and startup compatibility.
 *
 * SAFETY: this suite creates and drops ONLY newly created disposable databases
 * with a unique `khedmahub_migtest_` prefix. It never connects to, reads from,
 * or writes to the configured application database (e.g. dakrory_backend) or
 * any pre-existing database. The configured DB_NAME is never used as a target.
 *
 * Covers:
 *  - missing column detection / helpful startup error when migration not applied
 *  - existing column + index handling and safe rerun (idempotency)
 *  - exact unique index name, backfill, and ids longer than six digits
 *  - duplicate detection with a clear, actionable failure
 *  - fresh database initialization via the documented CI process
 *  - existing database startup after migration
 *  - additive providers.adminRatingOverride migration on old and fresh schemas
 */
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const BACKEND_ROOT = path.resolve(__dirname, "..");
require(path.join(BACKEND_ROOT, "node_modules/dotenv")).config({
  path: path.join(BACKEND_ROOT, ".env"),
});
const mysql = require(path.join(BACKEND_ROOT, "node_modules/mysql2/promise"));

const PREFIX = `khedmahub_migtest_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const EXPECTED_INDEX = "service_requests_order_number_unique";
const ADMIN_OVERRIDE_COLUMN = "adminRatingOverride";
const createdDbs = [];
const servers = [];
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

/** Server-level connection settings. DB_NAME is intentionally NOT included. */
function serverConfig(database) {
  const cfg = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || "",
    multipleStatements: true,
  };
  if (database) cfg.database = database;
  return cfg;
}

async function createDb(name) {
  const conn = await mysql.createConnection(serverConfig());
  await conn.query("CREATE DATABASE `" + name + "` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
  await conn.end();
  createdDbs.push(name);
  return name;
}

async function dropDb(name) {
  const conn = await mysql.createConnection(serverConfig());
  await conn.query("DROP DATABASE IF EXISTS `" + name + "`");
  await conn.end();
}

function connectTo(name) {
  return mysql.createConnection(serverConfig(name));
}

/** Old schema: service_requests has no orderNumber; providers has no override. */
const OLD_SCHEMA_SQL = `
  CREATE TABLE \`service_requests\` (
    \`id\` int(11) NOT NULL AUTO_INCREMENT,
    \`clientId\` int(11) NOT NULL,
    \`providerId\` int(11) NOT NULL,
    \`note\` text DEFAULT NULL,
    \`status\` enum('pending','accepted','rejected','awaiting_client_confirmation','completed','cancelled') NOT NULL DEFAULT 'pending',
    \`acceptedAt\` datetime DEFAULT NULL,
    \`rejectedAt\` datetime DEFAULT NULL,
    \`createdAt\` datetime NOT NULL,
    \`updatedAt\` datetime NOT NULL,
    \`price\` int(11) NOT NULL DEFAULT 0,
    \`priceOfferStatus\` varchar(20) NOT NULL DEFAULT 'none',
    \`priceOfferAt\` datetime DEFAULT NULL,
    \`priceOfferRespondedAt\` datetime DEFAULT NULL,
    \`cancelledAt\` datetime DEFAULT NULL,
    \`providerCompletedAt\` datetime DEFAULT NULL,
    \`clientConfirmedAt\` datetime DEFAULT NULL,
    \`completedAt\` datetime DEFAULT NULL,
    PRIMARY KEY (\`id\`),
    KEY \`service_requests_status\` (\`status\`),
    KEY \`service_requests_client_id_status\` (\`clientId\`,\`status\`),
    KEY \`service_requests_provider_id_status\` (\`providerId\`,\`status\`),
    KEY \`service_requests_created_at\` (\`createdAt\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

   CREATE TABLE \`providers\` (
     \`id\` int(11) NOT NULL AUTO_INCREMENT,
     \`name\` varchar(120) NOT NULL,
     \`phone\` varchar(30) NOT NULL,
     \`passwordHash\` varchar(255) NOT NULL,
     \`craftCategoryId\` int(11) NOT NULL,
     \`area\` varchar(120) DEFAULT NULL,
     \`address\` varchar(255) DEFAULT NULL,
     \`lat\` decimal(10,7) DEFAULT NULL,
     \`lng\` decimal(10,7) DEFAULT NULL,
     \`workFrom\` varchar(10) DEFAULT NULL,
     \`workTo\` varchar(10) DEFAULT NULL,
     \`ratingAvg\` float NOT NULL DEFAULT 0,
     \`ratingCount\` int(11) NOT NULL DEFAULT 0,
     \`status\` enum('pending','active','rejected') NOT NULL DEFAULT 'pending',
     \`isActive\` tinyint(1) NOT NULL DEFAULT 0,
     \`isBlocked\` tinyint(1) NOT NULL DEFAULT 0,
     \`blockedAt\` datetime DEFAULT NULL,
     \`blockedReason\` varchar(255) DEFAULT NULL,
     \`createdAt\` datetime NOT NULL,
     \`updatedAt\` datetime NOT NULL,
     PRIMARY KEY (\`id\`)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

function runNode(args, envOverrides, timeoutMs = 180000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: BACKEND_ROOT,
      env: { ...process.env, ...envOverrides },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (err += d.toString()));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

function runMigrate(dbName) {
  return runNode([path.join(BACKEND_ROOT, "scripts", "migrate.cjs")], { DB_NAME: dbName });
}

function health(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/health", timeout: 1000 }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d.toString()));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
  });
}

async function startServer(dbName, port, extraEnv = {}) {
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env,
      DB_NAME: dbName,
      PORT: String(port),
      DB_SYNC_ALTER: "false",
      AUTO_SEED: "false",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  servers.push(child);
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  child.stderr.on("data", (d) => (err += d.toString()));

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      return { ok: false, exitCode: child.exitCode, out, err };
    }
    const h = await health(port);
    if (h && h.status === 200) {
      return { ok: true, out, err, health: h.body };
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill("SIGKILL");
  return { ok: false, timeout: true, out, err };
}

async function stopServers() {
  for (const child of servers) {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 200));
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  }
}

let nextPort = 41000;

async function indexInfo(conn, indexName) {
  const [[row]] = await conn.query(
    "SELECT COUNT(*) AS n FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' " +
      "AND INDEX_NAME = ? AND NON_UNIQUE = 0",
    [indexName]
  );
  return row.n;
}

async function legacyIndexCount(conn) {
  const [[row]] = await conn.query(
    "SELECT COUNT(DISTINCT INDEX_NAME) AS n FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' " +
      "AND INDEX_NAME IN ('service_requests_order_number', 'service_requests_orderNumber_unique')"
  );
  return row.n;
}

async function adminOverrideColumnCount(conn) {
  const [[row]] = await conn.query(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'providers' " +
      "AND COLUMN_NAME = ?",
    [ADMIN_OVERRIDE_COLUMN]
  );
  return row.n;
}

async function scenarioExistingUpgrade() {
  console.log("\n--- Scenario A: existing database upgrade ---");
  const db = PREFIX + "_existing";
  await createDb(db);
  const conn = await connectTo(db);
  await conn.query(OLD_SCHEMA_SQL);
  await conn.query(
    "INSERT INTO `service_requests` (`id`,`clientId`,`providerId`,`status`,`createdAt`,`updatedAt`) VALUES " +
      "(1,10,20,'pending',NOW(),NOW())," +
      "(2,10,20,'accepted',NOW(),NOW())," +
      "(98,11,21,'completed',NOW(),NOW())," +
      "(1234567,12,22,'pending',NOW(),NOW())"
  );
  await conn.end();

  const first = await runMigrate(db);
  check("A: migration succeeds on existing DB", first.code === 0, { code: first.code, out: first.out, err: first.err });

  const c = await connectTo(db);
  const [rows] = await c.query("SELECT `id`,`orderNumber` FROM `service_requests` ORDER BY `id`");
  const byId = Object.fromEntries(rows.map((r) => [r.id, r.orderNumber]));
  check("A: all 4 existing rows preserved", rows.length === 4, rows);
  check("A: id 1 backfilled as KH-000001", byId[1] === "KH-000001", byId[1]);
  check("A: id 98 backfilled as KH-000098", byId[98] === "KH-000098", byId[98]);
  check("A: id 1234567 backfilled without truncation", byId[1234567] === "KH-1234567", byId[1234567]);
  const allUnique = new Set(rows.map((r) => r.orderNumber)).size === rows.length;
  check("A: every backfilled orderNumber is unique", allUnique, rows);

  check("A: canonical unique index exists", (await indexInfo(c, EXPECTED_INDEX)) === 1);
  check("A: legacy unique indexes removed", (await legacyIndexCount(c)) === 0);
  check("A: adminRatingOverride column added", (await adminOverrideColumnCount(c)) === 1);

  const second = await runMigrate(db);
  check("A: second migration run is safe (rerun)", second.code === 0, { code: second.code, out: second.out, err: second.err });
  check("A: rerun reports already-applied migration", /already applied/.test(second.out), second.out);
  const [rowsAfter] = await c.query("SELECT `id`,`orderNumber` FROM `service_requests` ORDER BY `id`");
  check(
    "A: rerun leaves data unchanged",
    JSON.stringify(rowsAfter) === JSON.stringify(rows),
    { rowsAfter }
  );
  await c.end();

  const started = await startServer(db, nextPort++);
  check("A: backend starts successfully after migration", started.ok, started);
  check("A: health endpoint returns ok", started.ok && /"ok"\s*:\s*true/.test(started.health || ""), started.health);
}

async function scenarioFreshInit() {
  console.log("\n--- Scenario B: fresh database initialization (CI process) ---");
  const db = PREFIX + "_fresh";
  await createDb(db);

  const result = await runMigrate(db);
  check("B: db:migrate initializes fresh DB", result.code === 0, { code: result.code, out: result.out, err: result.err });

  const c = await connectTo(db);
  const [[tables]] = await c.query(
    "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()"
  );
  check("B: base tables created", tables.n > 5, tables.n);
  const [[col]] = await c.query(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' AND COLUMN_NAME = 'orderNumber'"
  );
  check("B: orderNumber column exists", col.n === 1, col.n);
  check("B: adminRatingOverride column exists", (await adminOverrideColumnCount(c)) === 1);
  check("B: canonical unique index exists exactly once", (await indexInfo(c, EXPECTED_INDEX)) === 1);
  check("B: no legacy unique indexes", (await legacyIndexCount(c)) === 0);
  await c.end();

  const started = await startServer(db, nextPort++);
  check("B: backend starts successfully on fresh DB", started.ok, started);
}

async function scenarioDuplicateDetection() {
  console.log("\n--- Scenario C: duplicate detection ---");
  const db = PREFIX + "_duplicates";
  await createDb(db);
  const conn = await connectTo(db);
  await conn.query(OLD_SCHEMA_SQL);
  await conn.query(
    "INSERT INTO `service_requests` (`id`,`clientId`,`providerId`,`status`,`createdAt`,`updatedAt`) VALUES " +
      "(1,10,20,'pending',NOW(),NOW()),(2,10,20,'pending',NOW(),NOW())"
  );
  await conn.query("ALTER TABLE `service_requests` ADD COLUMN `orderNumber` VARCHAR(32) NULL AFTER `id`");
  await conn.query("UPDATE `service_requests` SET `orderNumber` = 'KH-DUPLICATE'");
  await conn.end();

  const result = await runMigrate(db);
  check("C: migration fails on duplicates", result.code !== 0, { code: result.code, out: result.out, err: result.err });
  const combined = result.out + result.err;
  check("C: error mentions duplicates", /duplicate/i.test(combined), combined);
  check("C: error is actionable (db:migrate)", /db:migrate/.test(combined), combined);

  const c = await connectTo(db);
  check("C: unique index NOT created on failure", (await indexInfo(c, EXPECTED_INDEX)) === 0);
  await c.end();
}

async function scenarioMissingMigrationError() {
  console.log("\n--- Scenario D: helpful error when migration not applied ---");
  const db = PREFIX + "_unmigrated";
  await createDb(db);
  const conn = await connectTo(db);
  await conn.query(OLD_SCHEMA_SQL);
  await conn.end();

  const started = await startServer(db, nextPort++);
  check("D: server refuses to start without migration", !started.ok, started);
  const combined = started.out + started.err;
  check("D: error mentions missing orderNumber", /orderNumber/i.test(combined), combined);
  check("D: error points to npm run db:migrate", /npm run db:migrate/.test(combined), combined);
}

(async () => {
  try {
    await scenarioExistingUpgrade();
    await scenarioFreshInit();
    await scenarioDuplicateDetection();
    await scenarioMissingMigrationError();
  } catch (err) {
    fail++;
    console.log("FAIL", "unexpected test error", err && (err.stack || err.message));
  } finally {
    await stopServers();
    for (const db of createdDbs) {
      try {
        await dropDb(db);
        console.log("dropped disposable database:", db);
      } catch (e) {
        console.log("WARN: could not drop disposable database:", db, e.code || e.message);
      }
    }
  }

  console.log(`\n===== ${pass} passed, ${fail} failed =====`);
  process.exit(fail ? 1 : 0);
})();
