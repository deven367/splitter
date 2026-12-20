# AGENTS.md

## Scope

Client-only expense-sharing app built with React 18 and Vite (`src/`). No server or database. GitHub Pages deploys `dist/` under `/splitter/`. Synchronized user data lives in a separate private GitHub repository (`groups.json`, `data.json`, `data_*.json`), never in this public repo.

## Commands

Use Node 20 (matching `.github/workflows/deploy.yml`) and `npm` with `package-lock.json`:

```bash
npm ci                 # clean install
npm run dev            # Vite dev server
npm test -- --run      # run Vitest suite (src/**/*.test.js)
npm run build          # production build (required before finishing code changes)
npm run preview        # serve production build locally
node legacy/tests.js   # legacy standalone sanity suite (does not test src/)
```

No linter or formatter is configured; match surrounding file style.

## Repository Map

- `src/App.jsx`: top-level composition, active group, modal state, and mutation callbacks.
- `src/components/`: presentational/form components receiving state and callbacks via props.
- `src/hooks/useAppState.js`: loads/clears active-group `members` and `expenses` (GitHub or `localStorage`).
- `src/hooks/useGitHubSync.js`: GitHub Contents API client, group metadata, per-file SHAs, and 3s debounced sync queue.
- `src/utils/calculations.js`: balances, settlements, split construction/rounding, spending totals.
- `src/utils/expenseDisplay.js`: expense filtering, date formatting, and display helpers.
- `src/utils/helpers.js`: group validation, filename mapping, reserved names, UTF-8/base64, sanitization.
- `src/utils/*.test.js`: Vitest unit tests importing `src/` modules.
- `src/styles/App.css`: single global stylesheet (`900px` and `500px` responsive breakpoints).
- `legacy/` and `xlsx.min.js`: preserved pre-React reference artifacts; do not edit unless explicitly requested (`src/` imports the `xlsx` npm package).
- `.github/workflows/deploy.yml`: Node 20 CI build and `gh-pages` deployment.
- `IMPROVEMENTS.md`: remaining backlog and completion rules; read before non-trivial refactors and update in the same commit.

## Architecture & State Invariants

`App` composes `useGitHubSync(currentGroup)` and `useAppState(currentGroup, githubSync)`:

- Compute the complete `newMembers` and/or `newExpenses` snapshot once, then pass those exact arrays to both React setters and `githubSync.queueSync`. Never read React state immediately after a setter.
- Keep offline/local-only mode working: `queueSync` writes `splitter_<group>_members` and `splitter_<group>_expenses` to `localStorage` immediately even without GitHub configured.
- Keep per-group SHA tracking (`shasByFilenameRef`) and per-group pending sync snapshots intact so rapid group switches or concurrent writes cannot cross-contaminate or drop edits.
- Store credentials only in browser `localStorage` (`github_token`, `github_repo`, `github_branch`). Never commit tokens, `.env`, or real `groups.json` / `data*.json` files.

## Domain Contracts

Members are strings and also keys in each expense's `splits` object; renaming or removing a member impacts `paidBy`, `splitBetween`, `splits`, balances, settlements, and persisted data.

Normal expense shape:

```js
{
  id: Date.now(),
  description: 'Dinner',
  amount: 42.50,
  paidBy: 'Alex',
  splitBetween: ['Alex', 'Sam'],
  splits: { Alex: 21.25, Sam: 21.25 },
  splitType: 'equal', // 'equal' | 'percentage' | 'custom' (optional on legacy records)
  date: new Date().toISOString()
}
```

Payments add `type: 'payment'`: payer is `paidBy`, payee is the sole member in `splitBetween`, and `splits[payee] === amount`. Payments affect balances/settlements but are excluded from spending totals.

Monetary & group invariants:

- Amounts are positive finite numbers; every payer and split member exists in `members`.
- `splits` sum to `amount` within $0.01; equal/percentage splits round to cents with any remainder assigned deterministically to the first selected member.
- Balance and settlement math uses a $0.01 tolerance; `calculateBalances` must remain zero-sum.
- Group validation and `data_<name>.json` collision checks stay centralized in `src/utils/helpers.js`. `default` maps to `data.json` and cannot be deleted.

## Conventions & Verification

- ES modules, JavaScript/JSX (not TypeScript), function components + hooks, no router/state library/CSS framework.
- PascalCase default exports for components; named exports for hooks and utils.
- Confirm destructive actions; validate input before mutating; never render raw HTML; preserve `base: '/splitter/'` in `vite.config.js`.
- Update `README.md` when setup, commands, or user-visible behavior changes.
- Verify before finishing: `npm run build` for any production change; add/run `npm test -- --run` for logic/helper changes; check localStorage persistence + desktop/`<900px`/`<500px` layouts for UI/state changes; never use real GitHub tokens in tests.
