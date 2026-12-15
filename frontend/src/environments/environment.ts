// Development environment (local `npm start`).
// apiBaseUrl is empty: API calls stay relative (/api/...) and the dev
// server proxy (proxy.conf.json) forwards them to the local backend.
export const environment = {
  production: false,
  apiBaseUrl: '',
};
