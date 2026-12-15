# SMC DTR System — Free Hosting Deployment Guide

| Part | Service | Branch |
| --- | --- | --- |
| Frontend (Angular) | Cloudflare Pages (free) | `live` = production, `test` = preview |
| Backend (Node/Express) | Render (free web service) | `live` |
| Database (PostgreSQL) | Neon (free) | — already set up |

Deploy the **backend first** (you need its URL for the frontend), then the
frontend. Both services deploy automatically from GitHub whenever you push
to the branch they watch.

## 1. Backend on Render

1. Sign up / sign in at render.com with your GitHub account.
2. **New + → Blueprint**, connect the `DTR-System` repository, and Apply.
   Render reads `render.yaml` in the repo root: service name
   `smc-dtr-backend`, root directory `backend`, branch `live`,
   build `npm install && npm run build`, start `node dist/src/server.js`.
3. When prompted (or later in the service's **Environment** tab), enter:
   - `DATABASE_URL` — your Neon connection string (same as in your local
     `backend/.env`)
   - `JWT_SECRET` — same value as your local `.env`
   - `QR_ENCRYPTION_KEY` — same value as your local `.env`
     (must match, or already-printed QR codes will stop working)
4. Deploy. When it is live, open `https://smc-dtr-backend.onrender.com/api/health`
   — it should answer `{"ok":true,...}`.
   If Render gave the service a different name/URL, note the real URL —
   you will put it in `frontend/src/environments/environment.production.ts`
   (step 2.4).
5. Database migrations run automatically when the backend starts.
6. `NODE_ENV=production` is set by `render.yaml` (or type it manually for a
   hand-made Web Service: key `NODE_ENV`, value `production`). With it, the
   backend refuses to start if `DATABASE_URL`, `JWT_SECRET`, or
   `QR_ENCRYPTION_KEY` is missing, instead of running with a known dev
   secret. Sign-in is also rate-limited online: 10 failed attempts for the
   same account from the same connection pauses sign-in for 15 minutes.

**Free-tier warning:** a free Render service sleeps after about 15 minutes
without traffic. The first request after sleeping takes roughly 30–60
seconds to wake up. For the guard terminal that means the first scan of
the morning (or after a long quiet period) will be slow — open the site
once before duty starts to wake it. If that becomes a problem, the paid
Render tier removes sleeping.

## 2. Frontend on Cloudflare Pages

1. Sign up / sign in at dash.cloudflare.com.
2. **Workers & Pages → Create → Pages → Connect to Git**, choose the
   `DTR-System` repository.
3. Build settings:
   - Production branch: `live`
   - Root directory: `frontend`
   - Build command: `npm run build`
   - Build output directory: `dist/smc-dtr/browser`
4. The online API URL lives in
   `frontend/src/environments/environment.production.ts`
   (`apiBaseUrl: 'https://smc-dtr-backend.onrender.com'`). The production
   build uses it for every API call; local development keeps using the
   dev proxy (`environment.ts`, empty base URL). If your Render URL is
   different, edit that one line, commit, and push.
5. **Save and Deploy.** Cloudflare gives you a `*.pages.dev` URL — that is
   the online system. The `test` branch automatically gets its own
   preview URL on every push.

## 3. Day-to-day workflow

```bash
git checkout test
# ...make changes, test locally...
git add . && git commit -m "what changed" && git push   # test preview updates
git checkout live
git merge test
git push                                                # production updates
git checkout test
```

Pushing to `live` redeploys both the Render backend and the Cloudflare
frontend automatically. Pushing to `test` updates only the Cloudflare
preview (it still talks to the same live backend and database — be
careful: testing against the preview touches real data).

## 4. Secrets — never commit them

`backend/.env` is blocked by `.gitignore` and must never reach GitHub.
The same three values live in Render's Environment settings instead.
If a secret ever does get committed and pushed, rotate it immediately:
new `JWT_SECRET` (logs everyone out), new Neon password, and a new
`QR_ENCRYPTION_KEY` only if no QR codes have been printed yet
(rotating it invalidates printed QRs).
