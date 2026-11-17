// scripts-qa/demo-e2e.cjs — end-to-end demo lifecycle against the running API
const BASE = "http://localhost:4000/api/dashboard";

async function j(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

(async () => {
  const out = {};
  require("dotenv").config();
  const demoEmail = process.env.DEMO_ADMIN_EMAIL;
  const demoPass = process.env.DEMO_ADMIN_PASSWORD;
  const ownerEmail = process.env.SEED_ADMIN_EMAIL;

  // 1. demo login
  const login = await j("POST", "/auth/login", { email: demoEmail, password: demoPass });
  out.demoLogin = { status: login.status, isDemo: login.json?.admin?.isDemo, hasSid: undefined };
  const demoToken = login.json?.token;
  if (demoToken) {
    out.demoLogin.payload = (() => { try { const p = JSON.parse(Buffer.from(demoToken.split(".")[1], "base64").toString()); return { sid: !!p.sid, exp: p.exp - Math.floor(Date.now()/1000) }; } catch { return null; } })();
  } else {
    console.log(JSON.stringify(out, null, 1));
    console.error("demo login failed — aborting");
    process.exit(1);
  }

  // 2. /me heartbeat + isDemo flag
  const me = await j("GET", "/auth/me", null, demoToken);
  out.me = { status: me.status, isDemo: me.json?.admin?.isDemo, role: me.json?.admin?.role };

  // 3. demo CRUD allowed (business data)
  const created = await j("POST", "/clients", { name: "Demo Lifecycle Client", phone: "01900000001", password: "Demo-Client-2026!", area: "Test Area", address: "Demo St 1" }, demoToken);
  out.demoCreateClient = { status: created.status, id: created.json?.client?.id ?? created.json?.id ?? null };

  // 4. demo CANNOT manage users (role user)
  const users = await j("GET", "/auth/users", null, demoToken);
  out.demoUsersBlocked = { status: users.status };

  // 5. demo cannot trigger password recovery
  const forgot = await j("POST", "/auth/forgot", { email: demoEmail });
  out.demoForgot = { status: forgot.status, hasDevOtp: forgot.json?.devOtp != null };

  // 6. second demo login -> 409 demo_busy
  const second = await j("POST", "/auth/login", { email: demoEmail, password: demoPass });
  out.secondDemoLogin = { status: second.status, code: second.json?.code };

  // 7. owner login unaffected
  const owner = await j("POST", "/auth/login", { email: ownerEmail, password: "wrong-password-on-purpose" });
  out.ownerWrongPassword = { status: owner.status }; // 401 expected; we do NOT know the owner password

  // 8. demo logout -> restore
  const logout = await j("POST", "/demo/logout", null, demoToken);
  out.demoLogout = { status: logout.status, ended: logout.json?.ended, restored: logout.json?.restored };

  // 9. after logout the demo token is dead
  const meAfter = await j("GET", "/auth/me", null, demoToken);
  out.meAfterLogout = { status: meAfter.status, code: meAfter.json?.code };

  // 10. slot free again -> demo login works
  const relogin = await j("POST", "/auth/login", { email: demoEmail, password: demoPass });
  out.reloginAfterLogout = { status: relogin.status };
  // clean logout again
  if (relogin.json?.token) {
    const l2 = await j("POST", "/demo/logout", null, relogin.json.token);
    out.secondLogout = { restored: l2.json?.restored };
  }

  // 11. baseline integrity: the "Demo Lifecycle Client" must be gone
  const sequelize = require("../src/models").sequelize;
  const { QueryTypes } = require("sequelize");
  const [row] = await sequelize.query(
    "SELECT COUNT(*) AS c FROM clients WHERE phone = '01900000001'", { type: QueryTypes.SELECT }
  );
  await sequelize.close();
  out.baselineIntegrity = { lifecycleClientRows: row.c, ok: row.c === 0 };

  console.log(JSON.stringify(out, null, 1));
})();
