/**
 * Backend integration test runner.
 *
 * Runs the full suite chain locally and in CI with the exact same `npm test`
 * command. The API server is started fresh for each integration suite and
 * stopped immediately afterwards, so the in-memory auth limiter
 * (30 requests / 10 minutes per IP) cannot leak between suites.
 *
 * No production rate-limit setting is changed or weakened. Pure unit suites
 * and suites that spawn their own isolated servers do not need the shared
 * server and are run directly.
 */
const http = require("http");
const net = require("net");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.TEST_PORT || 4000);
const BASE_URL = `http://127.0.0.1:${PORT}`;

// name, file, needsSharedServer
const SUITES = [
  ["startup-config", "tests/startup-config.test.cjs", false],
  ["order-number-migration", "tests/order-number-migration.test.cjs", false],
  ["overview", "tests/overview.test.cjs", true],
  ["dashboard-filters", "tests/dashboard-filters.test.cjs", true],
  ["search", "tests/search.test.cjs", true],
  ["requests-status", "tests/requests-status.test.cjs", true],
  ["orders-crud", "tests/orders-crud.test.cjs", true],
  ["auth-recovery", "tests/auth-recovery.test.cjs", true],
  ["auth-rate-limit", "tests/auth-rate-limit.test.cjs", false],
  ["dashboard-edit", "tests/dashboard-edit.test.cjs", true],
  ["client-credential", "tests/client-credential.test.cjs", true],
];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(500);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

function health() {
  return new Promise((resolve) => {
    const req = http.get(
      { host: "127.0.0.1", port: PORT, path: "/health", timeout: 1000 },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk.toString()));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      }
    );
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
  });
}

async function startSharedServer() {
  if (await isPortOpen(PORT)) {
    throw new Error(
      `TEST_PORT ${PORT} is already in use. Stop the other process or set TEST_PORT to a free port.`
    );
  }

  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      // Keep the documented CI environment. NODE_ENV=test would be a
      // test-only rate-limit branch; this runner needs none.
      NODE_ENV: process.env.NODE_ENV || "development",
      PORT: String(PORT),
      DB_SYNC_ALTER: process.env.DB_SYNC_ALTER || "false",
      TEST_BASE_URL: BASE_URL,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk.toString()));
  child.stderr.on("data", (chunk) => (output += chunk.toString()));

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `API server exited during startup (code ${child.exitCode}).\n${output}`
      );
    }
    const result = await health();
    if (result && result.status === 200) return { child, output: () => output };
    await delay(200);
  }

  child.kill("SIGKILL");
  throw new Error(`API server did not become healthy within 30s.\n${output}`);
}

async function stopSharedServer(server) {
  if (!server || server.child.exitCode !== null) return;
  const child = server.child;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
    }, 5000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

function runSuite(name, file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file], {
      cwd: ROOT,
      env: { ...process.env, TEST_BASE_URL: BASE_URL },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      const text = chunk.toString();
      stdout += text;
      process.stdout.write(text);
    });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      process.stderr.write(text);
    });
    child.on("error", (err) => {
      resolve({ name, file, code: 1, passed: 0, failed: 1, output: String(err) });
    });
    child.on("exit", (code, signal) => {
      const match = stdout.match(/(\d+)\s+passed,\s*(\d+)\s+failed/);
      resolve({
        name,
        file,
        code: code === null ? 1 : code,
        signal,
        passed: match ? Number(match[1]) : 0,
        failed: match ? Number(match[2]) : code === 0 ? 0 : 1,
        output: stderr,
      });
    });
  });
}

(async () => {
  const results = [];

  for (const [name, file, needsSharedServer] of SUITES) {
    console.log(`\n===== ${name} =====`);
    let server = null;
    try {
      if (needsSharedServer) server = await startSharedServer();
      const result = await runSuite(name, file);
      results.push(result);
      if (result.code !== 0) break;
    } catch (err) {
      console.error(err.message || String(err));
      results.push({ name, file, code: 1, passed: 0, failed: 1 });
      break;
    } finally {
      await stopSharedServer(server);
    }
  }

  const totalPassed = results.reduce((sum, r) => sum + (r.passed || 0), 0);
  const totalFailed = results.reduce((sum, r) => sum + (r.failed || 0), 0);

  console.log("\n===== backend suite summary =====");
  for (const r of results) {
    console.log(
      `${r.name}: ${r.passed} passed, ${r.failed} failed (exit ${r.code})`
    );
  }
  console.log(`TOTAL: ${totalPassed} passed, ${totalFailed} failed`);

  process.exit(totalFailed > 0 || results.length !== SUITES.length ? 1 : 0);
})().catch((err) => {
  console.error("RUNNER ERROR", err);
  process.exit(1);
});
