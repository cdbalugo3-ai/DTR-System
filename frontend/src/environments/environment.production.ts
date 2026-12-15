// Production environment (online build on Cloudflare Pages).
// API calls go directly to the Render backend. If the Render service
// URL ever changes, update this one line, commit, and push.
export const environment = {
  production: true,
  apiBaseUrl: 'https://smc-dtr-backend.onrender.com',
};
