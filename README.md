# Splitter

**Free-for-life Splitwise alternative!** Track shared expenses and settle up, right in your browser.

**[Open Splitter at stilltrying.io/splitter](https://stilltrying.io/splitter/)**

- **No ads.** The app loads no ad scripts.
- **No transaction limits.** Add as many expenses and payments a day as you need.
- **No signup required.** There are no accounts. Open the page and start adding expenses.
- **Unlimited groups.** Create one for every trip, household, or event.
- **Unlimited expenses.** The app puts no cap on how many a group holds.
- **No app install required.** There is nothing to download from an app store.
- **Use directly in the browser.** Your data stays in your browser's `localStorage`, or syncs to your own private GitHub repository if you turn sync on.

Splitter does not track you either. It loads no analytics, and once the page has loaded, the only server it contacts is `api.github.com`, for the optional sync. The production build's Content Security Policy blocks every other host.

It can stay free because there is nothing to pay for. Splitter is a client-only React 18 + Vite app, served as a static page with no backend, and the code is MIT-licensed, so you can always host your own copy.

## Why I built this

Splitter was born out of my aversion to Splitwise, and my paranoia about it. Its free tier capped me at 4 expenses a day and started showing ads after I had added 2. Every other Splitwise alternative I tried was missing something.

This is my attempt to solve each of those concerns, and to stay completely free, ad-free, and tracking-free.

## Features

- **Members & Groups**: Manage separate expense groups (trips, roommates, events) with collision-safe naming
- **Flexible Splits**: Equal, percentage, and custom splits with deterministic cent rounding
- **Expense Tracking**: Date picker, search/filter, expandable split breakdowns, and editing
- **Balances & Smart Settlements**: Real-time balances, minimized settlement suggestions, and payment recording (excluded from spending totals)
- **Private GitHub Sync**: Optional browser-to-GitHub sync backed by your own private data repository, with offline `localStorage` fallback
- **Excel Export**: Export expenses, separate payments, and summaries to `.xlsx`

## Getting Started

Requires Node 20.

```bash
npm ci                 # install dependencies
npm run dev            # start Vite dev server (http://localhost:5173)
npm test -- --run      # run Vitest unit tests
npm run build          # production build (dist/)
npm run preview        # preview production build locally
```

## GitHub Sync Setup (Private Data Repo)

Keep this application repository public for free GitHub Pages hosting while storing synchronized transaction data (`groups.json`, `data.json`, `data_*.json`) in a **separate private GitHub repository** (e.g., `username/splitter-data`). Separating data keeps transactions private and prevents expense edits from triggering Pages deployments.

1. Create a **private** GitHub repository (e.g., `username/splitter-data`) initialized with a `main` branch.
2. Create a **fine-grained personal access token** scoped **only** to that private data repository with **Contents: Read and write** permission (no other permissions required).
3. Open Splitter, click **⚙️ Settings**, and enter:
   - **GitHub Token**: your fine-grained PAT
   - **Data Repository**: `username/splitter-data`
   - **Branch**: `main`
4. Click **Save & Connect**. Splitter validates repository access and branch existence before saving credentials, warns if the target repository is public, and lets you disconnect at any time from Settings.

> **Offline mode & conflict handling:** Skip Settings (or click **Disconnect**) to store data purely in your browser's `localStorage`. Unsynced local edits persist across reloads; if two devices edit the same group concurrently, Splitter pauses sync and prompts you to **Keep Local**, **Use Remote**, or **Merge**.
>
> **Token & origin security:** Your PAT is stored in browser `localStorage` and sent only to `https://api.github.com` (production builds inject a strict Content Security Policy limiting scripts and network calls to `'self'` and `https://api.github.com`). Because `localStorage` is scoped per origin, hosting Splitter on a shared domain exposes `localStorage` to other apps on the same origin—prefer a fine-grained PAT scoped strictly to your private data repo, and deploy on a dedicated subdomain if other untrusted apps share your domain.
>
> **Sharing a group:** Add group members as collaborators on the private data repository so each person can use their own scoped token, or share a fine-grained token restricted exclusively to that data repository.

## Project Structure

```text
src/
├── components/
│   ├── Header.jsx
│   ├── MembersList.jsx
│   ├── ExpenseForm.jsx
│   ├── ExpensesList.jsx
│   ├── BalancesTab.jsx
│   ├── SettlementsTab.jsx
│   ├── SettingsModal.jsx
│   ├── GroupModal.jsx
│   ├── PaymentModal.jsx
│   ├── EditExpenseModal.jsx
│   └── SyncIndicator.jsx
├── hooks/
│   ├── useGitHubSync.js
│   └── useAppState.js
├── utils/
│   ├── calculations.js
│   ├── calculations.test.js
│   ├── expenseDisplay.js
│   ├── expenseDisplay.test.js
│   ├── helpers.js
│   └── helpers.test.js
├── styles/
│   └── App.css
├── App.jsx
└── main.jsx
```

The original pre-React vanilla JS implementation is preserved for reference under `legacy/`.

## License

MIT
