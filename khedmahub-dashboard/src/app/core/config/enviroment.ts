// enviroment.ts — dev environment. The API is reached via the dev-server proxy
// (proxy.conf.json: /api -> http://localhost:4000) so the app talks to its own
// origin in development, exactly like the production deployment (enviroment.prod.ts).
export const environment = {
  production: false,
  apiUrl: '/api',
};
