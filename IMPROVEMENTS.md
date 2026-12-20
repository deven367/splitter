# Splitter Improvement Backlog

Active backlog for `src/` maintenance and structural work. Update the relevant item in the same commit that completes it; git history holds details for shipped work.

Last updated: 2026-12-20.

## Current Baseline

- `npm test -- --run` passes (Vitest suites under `src/utils/*.test.js`).
- `npm run build` passes (Vite production build for `/splitter/`).
- Synchronized group data (`groups.json`, `data.json`, `data_*.json`) is stored in a separate private GitHub repository and gitignored here.
- `legacy/` is reference-only (`node legacy/tests.js` does not test `src/`).

## Open Items

### [ ] IMP-012: Centralize atomic member and expense mutations (P2)

**Problem:** `src/App.jsx` repeats state derivation, React setters, and `queueSync` calls across inline callbacks, making stale-snapshot bugs easier to reintroduce.

**Change:** Expose narrow domain operations (`addExpense`, `updateExpense`, `deleteExpense`, `addMember`, `removeMember`) in `useAppState` or one small reducer/hook so every mutation atomically derives and persists one next snapshot. Do not add a state library.

**Acceptance:**
- Components do not coordinate persistence themselves.
- Each mutation has one single state + sync implementation with no parallel wrapper paths.

**Primary files:** `src/App.jsx`, `src/hooks/useAppState.js`.

### [ ] IMP-014: Validate and normalize persisted data at load boundaries (P2)

**Problem:** Local and GitHub JSON is trusted directly; malformed records or missing member references can crash rendering or poison balances with `NaN`.

**Change:** Add a lightweight validator/normalizer invoked by both local and GitHub loaders. Reject or explicitly migrate invalid shapes without silently fabricating financial data.

**Acceptance:**
- Invalid JSON or invalid record shapes surface a recoverable, visible error.
- Unknown payers/split members, non-finite amounts, invalid dates, and split-total mismatches are caught.
- Existing valid `data.json` / `data_*.json` shapes remain compatible.

**Primary files:** `src/hooks/useAppState.js`, `src/hooks/useGitHubSync.js`, `src/utils/`.

### [ ] IMP-015: Migrate monetary storage to integer cents (P3)

**Problem:** Floating-point arithmetic creates persisted rounding artifacts and complicates exact financial invariants.

**Change:** Design a versioned one-time migration from decimal amounts to integer cents across storage, calculations, settlements, and exports. Keep this isolated from unrelated changes.

**Acceptance:**
- Existing persisted data migrates once without altering represented values.
- All internal arithmetic is integer-based; UI and Excel export convert at boundaries.
- Synthetic migration fixtures cover real-data shapes without committing real user data.

**Primary files:** `src/utils/calculations.js`, forms, persistence loaders, export logic.

## Completed

| ID | Summary | Key Files |
| :--- | :--- | :--- |
| IMP-001 | Persist filtered expense snapshot on member removal | `src/App.jsx` |
| IMP-002 | Connect strictly with submitted GitHub settings | `src/App.jsx`, `src/components/SettingsModal.jsx`, `src/hooks/` |
| IMP-003 | Single-source, race-safe group switching | `src/App.jsx`, `src/hooks/useAppState.js` |
| IMP-004 | Drain sync queue using latest per-group snapshot + unmount cleanup | `src/hooks/useGitHubSync.js`, `src/hooks/useAppState.js` |
| IMP-005 | Scope GitHub file SHAs per filename/group | `src/hooks/useGitHubSync.js` |
| IMP-006 | Report explicit sync source (`strict` vs offline fallback) | `src/App.jsx`, `src/hooks/useAppState.js` |
| IMP-007 | UTF-8 safe base64 decode for GitHub JSON | `src/utils/helpers.js`, `src/hooks/useGitHubSync.js` |
| IMP-008 | Reject unsuccessful GitHub group deletion (404 idempotent) | `src/hooks/useGitHubSync.js`, `src/components/GroupModal.jsx` |
| IMP-009 | Persist `splitType` instead of inferring percentage splits | `src/utils/calculations.js`, `ExpenseForm.jsx`, `EditExpenseModal.jsx` |
| IMP-010 | Exclude payments from spending totals & separate Excel sheet | `src/utils/calculations.js`, `ExpensesList.jsx`, `src/App.jsx` |
| IMP-011 | Establish Vitest coverage against `src/` modules | `src/utils/*.test.js` |
| IMP-013 | Extract shared `buildSplits` and `roundCurrency` helpers | `src/utils/calculations.js`, `ExpenseForm.jsx`, `EditExpenseModal.jsx` |
| IMP-016 | Decouple synced user data into a separate private GitHub repo | `.gitignore`, `SettingsModal.jsx`, `README.md`, `AGENTS.md` |

## Completion Rules

1. Add or update Vitest coverage against `src/` modules when practical.
2. Run `npm test -- --run` and `npm run build` before finishing.
3. Smoke-test affected UI/state behavior locally.
4. Move completed items into the Completed table in the same commit.
