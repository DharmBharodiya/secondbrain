# Dependency audit

## Refresh: 2026-12-06

Ran `npm audit`, `npm audit fix` without `--force`, then `npm audit` in both folders.

| Repository | Before | After | Resolution |
| --- | --- | --- | --- |
| Backend | 0 | 0 | No dependency changes |
| Frontend | 1 critical, 1 low | 0 | Compatible transitive updates: cross-spawn 7.0.6 → 7.1.2; minimatch 11.0.9 → 11.0.10 |

Both findings were development dependencies of ESLint/typescript-eslint. No overrides or major upgrades were needed. Frontend lint, tests and build passed with the patched parent tools. Final task verification also runs the complete CI sequence in both folders.

Recorded 2026-11-20. Node is pinned to `>=22 <23` in both packages and `22` in `.nvmrc`. Both application lockfiles are committed; the frontend lockfile is committed in its nested repository and mirrored in the outer repository. The nested repository is retained.

Ran `npm audit` in backend and frontend, followed only by `npm audit fix` (no `--force`). No direct dependency crossed a major version.

| Repository | Before | After |
| --- | --- | --- |
| Backend | 4 high, 2 critical | 0 |
| Frontend | 1 low, 9 moderate, 9 high | 0 |

## Remaining advisories

| Package | Severity | Runtime or development | Required fix |
| --- | --- | --- | --- |
| None reported in either lockfile | — | Neither runtime nor development findings remain | None |

An audit is a registry advisory snapshot, not a guarantee of security. Direct version changes were Mongoose 9.3.1 → 9.12.3, Multer 2.1.1 → 2.5.0, Zod 4.3.6 → 4.6.7, React Router 7.13.2 → 7.18.6, typescript-eslint 8.57.2 → 8.73.0, and Vite 8.0.8 → 8.3.8; transitive resolutions are recorded in the lockfiles.

## Source-backed dependency cleanup

| Package | Decision and search evidence |
| --- | --- |
| `body-parser` | Removed. `rg -n 'body-parser|bodyParser' backend/src` found only an unused import in `routes.ts`; the app uses `express.json`. Removed that import. Express may still depend on body-parser transitively. |
| `multer-storage-cloudinary` | Removed. No source imports or references in `backend/src`; uploads use `multer.memoryStorage()` and Cloudinary's `upload_stream`. |
| `@fortawesome/react-fontawesome` | Removed. No matches for `fortawesome` or `FontAwesomeIcon` in `frontend/src`; icons use lucide-react. |
| `clsx`, `tailwind-merge` | Retained. `frontend/src/lib/utils.ts` imports both and calls `twMerge(clsx(inputs))`. |

Backend `typescript` and the direct `@types/bcrypt`, `@types/cors`, `@types/express`, and `@types/jsonwebtoken` packages were moved into devDependencies. The other direct `@types` packages were already development dependencies.

## Generated configuration check

Vite 8.3.8's `resolveConfig({}, 'build')` initially selected `frontend/vite.config.js`. Comparing it with `resolveConfig({configFile: 'vite.config.ts'}, 'build')` showed identical plugin names and aliases. After deleting the generated `.js` and `.d.ts`, the default resolver selected `frontend/vite.config.ts`, and the frontend build passed. The config TypeScript project now uses `noEmit` so those files do not return. Build output and TypeScript build metadata remain local and gitignored; the previously tracked frontend `tsconfig.node.tsbuildinfo` was untracked.
