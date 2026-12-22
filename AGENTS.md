# AGENTS.md

Guide for coding agents. People should start with [README.md](README.md).

## Routing

- **User asked to set up Splitter sync** → follow [Setting up sync for a user](#setting-up-sync-for-a-user) and stop (no clone or edits).
- **Working on the codebase** → skip to [Development](#development).

## Setting up sync for a user

Requires `gh` CLI signed in as the user.

- Confirm `ME=$(gh api user --jq .login)` with the user before creating anything.
- Never ask for, read, store, or print the user's fine-grained token — they create and paste it in the browser themselves.

1. Create the private data repo (README initializes its default branch):
   ```bash
   gh repo create "$ME/splitter-data" --private --add-readme
   ```
2. Verify it is private, non-empty, and get its actual default branch (`defaultBranchRef.name`):
   ```bash
   gh repo view "$ME/splitter-data" --json isPrivate,isEmpty,defaultBranchRef
   ```
   Stop and ask if `isPrivate` is `false` or `isEmpty` is `true`.
3. Hand back `<ME>/splitter-data`, `<branch>`, and two steps:
   - Open [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Splitter&description=Sync+for+my+Splitter+copy&contents=write), pick **Only select repositories → `splitter-data`** (**Contents: Read and write**), generate and copy it.
   - Open [stilltrying.io/splitter](https://stilltrying.io/splitter/) → **⚙️** → paste the token, enter `<ME>/splitter-data` and `<branch>`, click **Save & Connect**.

**Optional self-hosting (only if requested):** check `$ME/splitter` (if missing, `gh repo fork deven367/splitter --clone=false`; if already forked from `deven367/splitter`, continue; if unrelated, stop and ask). Ensure `gh-pages` exists (fallback: `gh workflow run deploy.yml -R "$ME/splitter" --ref main` after enabling Actions), publish via `gh api -X POST "repos/$ME/splitter/pages" -f "source[branch]=gh-pages" -f "source[path]=/"` (on `409`, verify `.source` is `gh-pages`/`/`), confirm `.html_url` returns HTTP `200` (`curl -sL`), and use that URL instead of `stilltrying.io/splitter`.

---

## Development

Client-only React 18 + Vite expense-sharing app (`src/`). No server/DB. GitHub Pages deploys `dist/` under `/splitter/`. Synced user data (`groups.json`, `data.json`, `data_*.json`) lives in a separate private repo, never here.

### Commands (Node 20)

```bash
npm ci                 # clean install (package-lock.json)
npm run dev            # Vite dev server
npm test -- --run      # Vitest suite (src/**/*.test.js)
npm run build          # production build (required before finishing)
npm run preview        # serve dist/ locally
```

No linter/formatter; match surrounding style. `legacy/` and `xlsx.min.js` are reference-only (`node legacy/tests.js` does not test `src/`; `src/` lazy-imports `xlsx`).

### Map

```text
src/App.jsx                   state, active group, modals, mutation callbacks
src/components/               presentational/form components (PascalCase default exports)
src/hooks/useAppState.js      active-group loader (GitHub or localStorage)
src/hooks/useGitHubSync.js    createSyncEngine + hook: Contents API, per-group SHAs, conflicts
src/utils/calculations.js     integer-cent balances, settlements, splits/rounding, totals
src/utils/expenseDisplay.js   YYYY-MM-DD calendar dates, filtering, display helpers
src/utils/validation.js       validators, snapshot merge, atomic splitter_v2_<group> codec
src/utils/helpers.js          group validation, data_<name>.json collisions, UTF-8/base64
src/styles/App.css            global CSS (900px / 500px breakpoints)
.github/workflows/deploy.yml  Node 20 test/build + main-only gh-pages deploy
```

### Invariants & Conventions

- **Atomic snapshots:** Compute complete `newMembers`/`newExpenses` once and pass those exact arrays to React setters and `githubSync.queueSync` — never read React state right after a setter.
- **Offline & sync:** `queueSync` writes atomic `splitter_v2_<group>` (`dirty`, `revision`, `baseSha`) to `localStorage`; preserve per-`(repo, branch)` scoping, per-group SHAs, and conflict-pause handling.
- **Secrets:** Keep `github_token`, `github_repo`, `github_branch` in `localStorage` only; never commit tokens, `.env`, or real `groups.json`/`data*.json`; never use real tokens in tests.
- **Data contracts:** Members are strings and keys in `splits`. Expense: `{ id, description, amount, paidBy, splitBetween, splits, splitType, date }`. Payment adds `type: 'payment'` (`splitBetween: [payee]`, `splits[payee] === amount`), affects balances/settlements, excluded from spending totals.
- **Math & groups:** Positive finite amounts; payers/split members exist in `members`; `splits` sum to `amount` within $0.01 (cent remainder to first selected member); $0.01 balance/settlement tolerance (`calculateBalances` zero-sum); `default` → `data.json`, non-deletable.
- **Style & verification:** ES modules, JS/JSX (no TS/router/state lib/CSS framework); named exports for hooks/utils; confirm destructive actions; never render raw HTML; preserve `base: '/splitter/'` in `vite.config.js`; update `README.md` on setup/UX changes; run `npm test -- --run`, `npm run build`, and check `<900px`/`<500px` UI layouts.
