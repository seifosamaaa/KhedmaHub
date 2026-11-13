// enviroment.prod.ts — used ONLY by the production build via `fileReplacements`
// (angular.json swaps enviroment.ts for this file). The API is expected to be
// served on the same origin as the dashboard (behind a reverse proxy), so the
// URL stays relative and no host is hardcoded.
export const environment = {
  production: true,
  apiUrl: '/api',
};
