# 002: Vercel frontend and Render backend

Status: records the repository's deployment configuration. Recorded 2026-12-18.

## Context and decision

The frontend produces static Vite assets; the backend is a Node/Express HTTP listener that awaits MongoDB before accepting requests. Configure Vercel with `frontend/` as its project root and Render with `backend/` as its root directory and the free web-service plan. MongoDB Atlas, Cloudinary and Gemini are accessed by the backend.

This fits the existing build and server entry points. A Vercel serverless API adapter is not configured. The Render Blueprint builds with `npm ci && npm run build`, starts with `npm start`, and probes `/readyz`. Vercel rewrites SPA paths to `index.html`.

## Consequences

The frontend needs a public `VITE_API_URL` at build time. Backend credentials remain on Render; the browser origin must be allowed by `CORS_ORIGINS`. Rebuilding the frontend is required after its API URL changes. In-memory rate limits are per process and reset on restart; this is not a distributed quota store. Configuration records the intended topology, not a live availability check.

Evidence: [Render Blueprint](../../render.yaml), [Vercel configuration](../../frontend/vercel.json), [server entry](../../backend/src/server.ts), [compiled-entry smoke test](../../backend/test/compiledServer.test.ts), [release notes](../RELEASE.md), [rate-limit limitations](../AUTH_SECURITY.md).
