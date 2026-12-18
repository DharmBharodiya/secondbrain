# Dependency audit

## Refresh: 2026-12-17

Ran `npm audit --json`, then `npm audit fix` without `--force` in both folders. The failing baseline audit reported four affected backend packages (one moderate, three critical), rather than four independent vulnerabilities. The underlying driver has three advisories, detailed below. Frontend audit reported zero findings and its package/lockfile were unchanged.

### Initial affected packages and paths

| Package | Audit severity | Dependency path before fix | Runtime or development | Advisory relationship |
| --- | --- | --- | --- | --- |
| `mongodb` | Critical (aggregate) | `mongoose@9.12.3 > mongodb@7.8.0`; `mongodb-memory-server@11.3.0 > mongodb-memory-server-core@11.3.0 > mongodb@7.5.0` | Runtime 7.8.0: moderate OIDC advisory only; dev 7.5.0: all three advisories | Three driver advisories below |
| `mongodb-memory-server` | Critical | Direct devDependency, through core and its driver | Development only | Inherits driver findings; no separate advisory |
| `mongodb-memory-server-core` | Critical | `mongodb-memory-server > mongodb-memory-server-core > mongodb` | Development only | Inherits driver findings; no separate advisory |
| `mongoose` | Moderate | Direct runtime dependency, through `mongodb@7.8.0` | Runtime | Inherits OIDC advisory only; no separate advisory |

### Underlying advisories and source reachability

| Package / advisory ID | Title | Severity / patched version | Does our code reach the vulnerable functionality? |
| --- | --- | --- | --- |
| `mongodb`: [GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) | MongoDB Node.js driver SRV validation can redirect database traffic outside the expected domain | Critical; fixed in 7.8.0 | Runtime driver was already patched. The affected development driver uses local in-memory MongoDB, not SRV discovery. Runtime configuration permits SRV URIs, but no affected runtime version was installed. Exploitation requires a crafted DNS SRV response. |
| `mongodb`: [GHSA-77w5-j825-v4qm](https://github.com/advisories/GHSA-77w5-j825-v4qm) | MongoDB Node.js driver timeout can expose other users' database replies | High; fixed in 7.8.0 | Runtime driver was already patched. Neither source nor tests configure experimental `timeoutMS`, required to trigger the affected connection-pool behavior in the older test driver. |
| `mongodb`: [GHSA-c5cf-gf4q-92vj](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) | MongoDB Node.js Driver: OIDC ENVIRONMENT confusion bypasses ALLOWED_HOSTS and leaks human-callback bearer tokens | Moderate; fixed in 7.9.0 | Both original driver versions were affected, including runtime. Application and tests supply no OIDC human/machine callback or authentication options. This vulnerable callback path is not reached by current code. |

Source evidence: `backend/src/db.ts:5` calls `mongoose.connect(uri)` with no options; `backend/src/config/env.ts` accepts MongoDB/SRV URI formats. `backend/test/helpers.ts` imports `MongoMemoryServer`, creates a local test instance and passes its `getUri("archive_security_test")` result to the application. Search command: `rg -n -i 'oidc|human.?callback|authmechanism|allowed.?hosts|timeoutms|sockettimeout|clientoperationtimeout|MongoClient|mongodb-memory-server|mongoose.connect' backend/src backend/test`. Matches were only `mongoose.connect` and the memory-server import. No application source directly imports the MongoDB driver. These are static reachability findings, not an exploit test; local secrets and the real database were not inspected or used.

### Applied resolution

The non-forced fix updated Mongoose 9.12.3 → 9.13.6, selecting runtime driver 7.9.1, and memory-server/core 11.3.0 → 11.5.0. It resolved the runtime moderate finding but left three inherited critical package entries: core still requested `mongodb: ~7.5.0`. npm's remaining automatic recommendation was memory-server 12, a major upgrade.

Instead, `backend/package.json` narrowly overrides `mongodb-memory-server-core`'s driver to **7.9.1**, the same patched major as the runtime driver. No runtime dependency or unrelated tool is overridden. Both installed drivers are now 7.9.1; memory-server remains on major 11. Compatible transitive lockfile updates from the requested audit fix include saslprep, BSON, tar-stream and bare/buffer utility dependencies. No application code changed and no major upgrade was applied.

| Repository | Before | After non-forced fix | Final |
| --- | --- | --- | --- |
| Backend | 1 moderate, 3 critical | 3 critical (test dependency chain) | 0 |
| Frontend | 0 | 0 | 0 |

Full local CI verification on Node 22.13.1:

| Folder | Commands and results |
| --- | --- |
| Backend | `npm ci`, `npm run typecheck`, `npm test` (126 passing tests, 15 files), `npm run build`: all passed. `npm ls mongodb mongoose mongodb-memory-server mongodb-memory-server-core --all` confirms both drivers are 7.9.1 with no invalid dependencies. |
| Frontend | `npm ci`, `npm run typecheck`, `npm run lint` (zero errors/warnings), `npm test` (127 passing tests, 17 files), `npm run build`: all passed. No frontend files changed, so no nested commit is needed. |
| Audits | Fresh `npm audit --json` in each folder: zero findings at every severity. No remaining advisory requires a major upgrade. |

Verification used `MONGOMS_DISABLE_POSTINSTALL=true` for clean installs, matching CI. The first backend test attempt could not download the newly selected MongoDB 8.2.11 binary under sandbox network restrictions (12 suites failed during setup, 22 tests passed). Retrying with permitted network access downloaded that test binary and all 126 tests passed with the default configuration. A frontend audit request was likewise retried successfully with registry access and a workspace-local npm cache. Frontend npm emitted a non-blocking EPERM cleanup warning for the optional WASM binding's `@emnapi/core` directory; installation exited successfully and every frontend check passed. No existing processes were stopped, no live server or real database was started, and `.env` was not changed. No verification remains skipped or blocked.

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
