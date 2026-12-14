# GeM Bid Check

Indian GeM (Government e-Marketplace) Tender PDF Eligibility Extractor.

## Security Note

- **Never put `GEMINI_API_KEY` in `frontend/.env` or any `VITE_*` variable** — Vite embeds `VITE_*` variables into client-side JavaScript bundles.
- Always store `GEMINI_API_KEY` on the Cloudflare Worker using:
  ```powershell
  cd worker
  npx wrangler secret put GEMINI_API_KEY
  ```
- For local Worker development only, place `GEMINI_API_KEY` in `worker/.dev.vars` (git-ignored).

## Structure

- `frontend/` — React, Vite, TypeScript, Tailwind CSS utility UI
- `worker/` — Cloudflare Worker (TypeScript) exposing `POST /api/analyze`

## Local Development

### 1. Start the Cloudflare Worker

```powershell
cd worker
npm install
Copy-Item .dev.vars.example .dev.vars
# Edit worker/.dev.vars and set GEMINI_API_KEY=your_actual_key
npm run dev
```

The Worker runs on `http://127.0.0.1:8787` and handles `POST /api/analyze`.

### 2. Start the Frontend

```powershell
cd frontend
npm install
npm run dev
```

Vite runs on `http://localhost:5173` and proxies `/api/*` requests to `http://127.0.0.1:8787`.

## Production Deployment

1. Deploy the Cloudflare Worker:
   ```powershell
   cd worker
   npx wrangler secret put GEMINI_API_KEY
   npm run deploy
   ```
2. Build the frontend (set `VITE_API_BASE_URL` to your Worker URL if hosted on a different origin):
   ```powershell
   cd frontend
   npm run build
   ```
