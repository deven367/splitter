# Splitter

**Free-for-life Splitwise alternative!** Track shared expenses and settle up, right in your browser.

**[Open Splitter at stilltrying.io/splitter](https://stilltrying.io/splitter/)**

- **No ads.** The app loads no ad scripts.
- **No transaction limits.** Add as many expenses and payments a day as you need.
- **No signup required.** Splitter has no accounts. Open the page and start adding expenses. Only the optional sync needs a GitHub account.
- **Unlimited groups.** Create one for every trip, household, or event.
- **Unlimited expenses.** The app puts no cap on how many a group holds. The only ceiling is storage space.
- **No app install required.** There is nothing to download from an app store.
- **Use directly in the browser.** Your data stays in your browser's `localStorage`, or syncs to your own private GitHub repository if you turn sync on.

Splitter does not track you either. It loads no analytics or third-party scripts. Apart from its own files, the only server it talks to is `api.github.com`, and only if you turn on sync. The production build's Content Security Policy blocks every other host.

It can stay free because there are no servers to run. Splitter is a client-only React 18 + Vite app, served as a static page with no backend, and the code is MIT-licensed, so you can always host your own copy.

## How to use it

### Try it now

Open [stilltrying.io/splitter](https://stilltrying.io/splitter/), add the people in your group, and start adding expenses. There is nothing to set up. Everything is saved in the browser you are using.

### Keep your own copy, synced across devices

One browser is enough to try Splitter. To see the same expenses on your phone and your laptop, or to share a group with friends, set up your own copy. It takes three steps and a free [GitHub account](https://github.com/signup).

1. **Fork it.** This gives you your own copy of the app at your own address.
   - Click **Fork** at the top of [this repository](https://github.com/deven367/splitter) and keep the name `splitter`.
   - In your fork, open the **Actions** tab and enable workflows. Pick **Build, Test, and Deploy to GitHub Pages** from the list on the left, click **Run workflow**, and wait for the green tick.
   - Open **Settings → Pages**, set the source to **Deploy from a branch**, choose the `gh-pages` branch, and save.
   - A minute or two later your copy is live at `https://<your-username>.github.io/splitter/`.
2. **Create the data repo.** [Create a new repository](https://github.com/new) called `splitter-data`. Choose **Private**, and add a README so the repository starts with a `main` branch. Your expenses are stored here, where only you can see them.
3. **Add the token.** A token is a password that lets the app read and write that one repository and nothing else.
   - [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new). Under **Repository access**, choose **Only select repositories** and pick `splitter-data`. Under **Permissions**, give **Contents** **Read and write** access. Copy the token: GitHub shows it only once.
   - Open your copy of Splitter and click the **⚙️** button. Paste the token, enter `<your-username>/splitter-data` as the data repository, leave the branch as `main`, and click **Save & Connect**.

You're done. Your expenses now sync to `splitter-data` every time you change them.

- **On another device,** open the same address and enter a token and the data repository the same way.
- **To share a group,** send your friends the address of your copy and a token for `splitter-data`. Create a separate token for each person, so you can revoke one without affecting the others.
- **When a token expires,** create a new one and paste it into the same place. GitHub asks you to pick an expiry date when you create it.
- **If you would rather not fork,** steps 2 and 3 also work in the hosted app at stilltrying.io/splitter. Forking is the safer choice, because your token then only goes into a copy of the app that you control.

[GitHub Sync Setup](#github-sync-setup-private-data-repo) below covers conflict handling and token security in more detail.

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

## Development

To run Splitter from source, you need Node 20.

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
