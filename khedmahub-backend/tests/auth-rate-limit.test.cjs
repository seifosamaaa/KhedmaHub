/**
 * Dedicated regression test for the REAL authentication rate limiter.
 *
 * Starts its own short-lived API server on an isolated port using the normal
 * authentication limiter configuration (30 requests / 10 minutes per IP).
 * There is deliberately NO NODE_ENV=test branch and no relaxed limit here.
 *
 * Verifies:
 *  - login requests 1..30 are processed normally (401 for wrong credentials)
 *  - request 31 is rejected with HTTP 429 and the limiter's JSON message
 *  - the RateLimit-Limit header advertises the production ceiling of 30
 *
 * No database writes are performed by this suite.
 */
const http = require("http");
const net = require("net");
const path = require("path");
const { spawn } = require("child_process");

const BACKEND_ROOT = path.resolve(__dirname, "..");
require(path.join(BACKEND_ROOT, "node_modules/dotenv")).config({
  path: path.join(BACKEND_ROOT, ".env"),
});

const PORT = Number(
  process.env.RATE_LIMIT_TEST_PORT ||
    (process.env.TEST_PORT ? Number(process.env.TEST_PORT) + 1 : 41050)
);
const BASE = `http://127.0.0.1:${PORT}`;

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

function portOpen(port) {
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
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      }
    );
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function startServer() {
  if (!process.env.DB_NAME) throw new Error("DB_NAME must be set for the rate-limit test");
  if (await portOpen(PORT)) throw new Error(`Rate-limit test port ${PORT} is already in use`);

  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env,
      // Explicitly NOT "test": this suite must exercise the real limiter.
      NODE_ENV: "development",
      PORT: String(PORT),
      DB_SYNC_ALTER: "false",
      AUTO_SEED: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk.toString()));
  child.stderr.on("data", (chunk) => (output += chunk.toString()));

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited early:\n${output}`);
    if ((await health()) === 200) return { child, output: () => output };
    await delay(200);
  }
  child.kill("SIGKILL");
  throw new Error(`Server did not become healthy:\n${output}`);
}

async function stopServer(server) {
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

async function login() {
  const res = await fetch(`${BASE}/api/dashboard/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "admin@example.com",
      password: "definitely-wrong-password-for-rate-limit-test",
    }),
  });
  const body = await res.json().catch(() => ({}));
  return {
    status: res.status,
    body,
    // express-rate-limit draft-7 uses a combined `RateLimit` header; older
    // drafts use separate `RateLimit-Limit` headers. Accept either.
    limitHeader: res.headers.get("ratelimit-limit"),
    rateLimitHeader: res.headers.get("ratelimit"),
  };
}

(async () => {
  let server = null;
  try {
    server = await startServer();

    const statuses = [];
    let ceilingHeader = null;
    for (let i = 0; i < 30; i++) {
      const result = await login();
      statuses.push(result.status);
      if (!ceilingHeader) {
        ceilingHeader = result.rateLimitHeader || result.limitHeader;
      }
    }

    const blocked = await login();

    check(
      "first 30 auth requests are processed normally (401)",
      statuses.length === 30 && statuses.every((s) => s === 401),
      statuses
    );
    check(
      "real auth limiter advertises 30/10m ceiling",
      /(?:^|[,;]\s*)limit=30(?:[,;]|$)|^30\b/.test(ceilingHeader || ""),
      ceilingHeader
    );
    check(
      "31st auth request is rejected with 429",
      blocked.status === 429,
      { status: blocked.status, body: blocked.body }
    );
    check(
      "429 response uses the limiter message",
      blocked.body?.message === "Too many attempts, please try again later.",
      blocked.body
    );
  } catch (err) {
    fail++;
    console.error("RATE_LIMIT_SUITE_ERROR", err.message || err);
  } finally {
    await stopServer(server);
  }

  console.log(`\n===== ${pass} passed, ${fail} failed =====`);
  process.exit(fail ? 1 : 0);
})();
