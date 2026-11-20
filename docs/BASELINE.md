# M0 baseline

Recorded on 2026-11-20 (America/New_York).

## Scope and workspace

- Absolute working directory: `C:\ADIT\SecondBrain-dev` (verified with `(Get-Location).Path`).
- No application code or environment configuration was edited. Pre-existing changes were committed as found.
- Read `AGENTS.md`, roadmap sections 11, 12 and Appendix B, and the technical knowledge base Executive Summary and section 14.
- The reference documents exist at the repository root as `ARCHIVE_PRODUCT_TRANSFORMATION_ROADMAP.md` and `ARCHIVE_COMPLETE_TECHNICAL_KNOWLEDGE_BASE.md`; the requested `docs/` copies do not exist. The root copies were used without moving or editing them.
- No commands accessed the original workspace. Original-copy integrity, Cloudinary isolation and development ports were not verified in this baseline task.

## Repository snapshots

Both repositories now use `dev/m1-security`. Each snapshot has the exact message `chore: snapshot pre-existing work before M1`.

| Repository | Initial branch | Initial HEAD | Snapshot commit |
| --- | --- | --- | --- |
| Outer | `main` | `02ccb074bc33fa0e2eb5d1c6c0347843b3a4265b` | `ca49a638cd4757670230bf8cc7f99d1861f1c5dd` |
| `frontend/` (nested) | `master` | `17cd1005c7e7407787d8dac5364e286a1ed4ae50` | `55026b9fb9b04e1cd39ab21b0f8cd650df25f50b` |

Initial `git status` showed these three modified files in both repositories (the outer repository also directly tracks frontend files):

- `frontend/src/components/Dashboard/TwitterEmbed.tsx`
- `frontend/src/pages/SignupPage.tsx`
- `frontend/src/services/AuthService.tsx`

The outer repository additionally had three untracked files, included in its snapshot:

- `AGENTS.md`
- `ARCHIVE_COMPLETE_TECHNICAL_KNOWLEDGE_BASE.md`
- `ARCHIVE_PRODUCT_TRANSFORMATION_ROADMAP.md`

Frontend snapshot: 3 files, 34 insertions and 17 deletions. Outer snapshot: 6 files, 2,455 insertions and 17 deletions. SHA-256 comparisons before and after the snapshots/checks confirmed all six pre-existing files remained byte-for-byte unchanged on disk. Both working trees were clean after the snapshots and baseline checks, before this report was added.

Only the named nonignored files were staged. `git check-ignore backend/.env` confirmed it is ignored, and `git ls-files -- backend/.env` returned no tracked entry. No `.env` file was committed. No push was performed.

## Database configuration check

`backend/.env` contains a `MONGODB_URI` entry. Its database name is `secondbrain`.

**FAIL:** the required database name is `archive_dev`. Development database isolation cannot be confirmed. The file was left unchanged. Only the database name was printed; no URI, credentials or other environment values were printed. No application server or database connection was started.

## Requested checks

Windows `.cmd` entry points were used for npm/npx.

| Directory | Command | Exit code | Result |
| --- | --- | --- | --- |
| `backend/` | `npx.cmd tsc --noEmit -p tsconfig.json` | 0 | Passed; no diagnostics. |
| `frontend/` | `npx.cmd tsc --noEmit -p tsconfig.app.json` | 1 | Failed with one TS2345 diagnostic. |
| `frontend/` | `npm.cmd run lint` | 1 | Failed: 24 problems (22 errors, 2 warnings). |

Frontend typecheck diagnostic:

```text
src/hooks/useContentQueries.ts(45,54): error TS2345: Argument of type 'LoginProps' is not assignable to parameter of type 'AuthServiceProps'.
  Property 'sharedQuote' is missing in type 'LoginProps' but required in type 'AuthServiceProps'.
```

Lint counts by rule:

| Rule | Errors | Warnings |
| --- | ---: | ---: |
| `@typescript-eslint/no-explicit-any` | 15 | 0 |
| `react-refresh/only-export-components` | 4 | 0 |
| `react-hooks/set-state-in-effect` | 3 | 0 |
| `react-hooks/exhaustive-deps` | 0 | 2 |
| **Total** | **22** | **2** |

These typecheck and lint failures match those recorded in the technical knowledge base section 14. No fixes were attempted.

## Execution issues and skipped work

- Initial Git inspection failed with dubious ownership. Retried with command-scoped `git -c safe.directory=<repository-path>`; global Git configuration was not changed. A later nested-repository inspection used the outer working directory by mistake and was rerun successfully from `frontend/`.
- Outer branch creation and staging initially failed because the sandbox could not write outer Git metadata. Approved elevated retries created the branch and committed the snapshot successfully.
- An initial document-extraction attempt failed because `python` was unavailable. PowerShell was used to read the requested sections.
- Reads at the requested `docs/` reference paths failed because those files are at the root; the root copies were subsequently read.
- Git warned that the two reference documents may be converted from LF to CRLF on a future checkout. The recorded on-disk hashes remained unchanged.
- Tests, emitted builds, frontend configuration typecheck, application smoke tests, provider checks, migrations, dependency installation and original-workspace manifest checks were not run; they are outside the requested baseline checks.

## Open questions

- The current database name differs from the required `archive_dev`. Configuration correction remains outstanding before starting services or performing database-dependent work; this task did not change it.
