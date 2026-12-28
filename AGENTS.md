# Rules for agents working on Archive

## Workspace (non-negotiable)

- Work ONLY inside C:\ADIT\SecondBrain-dev. Never read-write, build, run git, or install in C:\ADIT\SecondBrain (the original). If your working directory is not SecondBrain-dev, stop and say so.
- Never push to `main`. Work on the branch named in the task. Never force-push.
- backend/.env points to a dev database (archive_dev). Never change it to another database. Never print secret values.

## Reference docs

- docs/ARCHIVE_PRODUCT_TRANSFORMATION_ROADMAP.md — the plan. Section 12 is the current milestone.
- docs/ARCHIVE_COMPLETE_TECHNICAL_KNOWLEDGE_BASE.md — audit of the code; finding IDs (S01, F01, O02...) come from here.

## How to work

- Do only the task asked. No drive-by refactors, renames, or reformatting of untouched files.
- Preserve existing behavior unless the task says to change it. Keep API URLs the same unless told otherwise.
- For bug fixes: write a failing test first, then fix, then show it passing.
- Small commits, one logical change each, message format: `area: what changed (finding ID)`.
- Preserve the pre-existing user edits in frontend/src/components/Dashboard/TwitterEmbed.tsx, frontend/src/pages/SignupPage.tsx, frontend/src/services/AuthService.tsx.
- This is a single Git repository. Commit frontend, backend and documentation changes in the outer repo; do not initialize a nested repo in frontend/.
- Ask before making calls to external paid or quota-limited APIs (Gemini, Cloudinary) beyond what the task explicitly allows.

## Environment notes (Windows)

- Use `npm.cmd` if PowerShell blocks `npm` scripts.
- If git refuses due to ownership, use `git -c safe.directory=<path> ...` for that command; do not change global git config.

## Every task ends with a report

1. Files changed 2. Commands run + results (typecheck, tests, lint, build) 3. Anything that failed or was skipped 4. Open questions. Do not claim something works unless a command or test showed it.
