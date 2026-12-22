# Splitter

**Free-for-life Splitwise alternative!** Track shared expenses and settle up, right in your browser.

**[Open Splitter at stilltrying.io/splitter](https://stilltrying.io/splitter/)**

- **No ads.** The app shows no ads and loads no ad scripts.
- **No transaction limits.** Add as many expenses and payments a day as you need.
- **No signup required.** Splitter has no accounts. Open the page and start adding expenses. Only the optional sync needs a GitHub account.
- **Unlimited groups.** Create one for every trip, household, or event.
- **Unlimited expenses.** The app puts no cap on how many a group holds. The only ceiling is storage space.
- **No app install required.** There is nothing to download from an app store.
- **Use directly in the browser.** Your data stays in your browser's built-in storage (`localStorage`), or syncs to your own private GitHub repository if you turn sync on.

Splitter does not track you either. It loads no analytics or third-party scripts. Apart from its own files, the only server it talks to is `api.github.com`, and only if you turn on sync. The live app's Content Security Policy (a browser security rule) blocks every other host.

It can stay free because there are no servers to run. Everything runs on your device: Splitter is a static web page with no backend (a client-only React 18 + Vite app). The code is source-available under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), so you can always host your own copy.

## How to use it

### Try it now

Open [stilltrying.io/splitter](https://stilltrying.io/splitter/), add the people in your group, and start adding expenses. There is nothing to set up. Everything is saved in the browser you are using.

### Keep your own copy, synced across devices

One browser is enough to try Splitter. To see the same expenses on your phone and your laptop, or to share a group with friends, set up your own copy. It takes three steps and a free [GitHub account](https://github.com/signup). You will end up with two GitHub repositories (online project folders): a public one holding your copy of the app, and a private one holding your expenses.

> **Already added expenses at stilltrying.io?** They are saved in that browser and will not move to your own copy by themselves. When you reach step 3, connect the stilltrying.io page first and open each of your groups there once, so it uploads them. Then connect your own copy.

1. **Fork it.** Forking makes your own copy of the app at your own web address.
   - Click **Fork** at the top of [this repository](https://github.com/deven367/splitter), keep the name `splitter`, and create the fork.
   - In your fork, open the **Actions** tab and enable workflows, which lets GitHub build your copy of the site. Pick **Build, Test, and Deploy to GitHub Pages** from the list on the left, click **Run workflow**, and wait for the green checkmark.
   - Open **Settings → Pages** in your fork (the fork's own Settings tab, not your account settings). Set the source to **Deploy from a branch**, choose the `gh-pages` branch that the previous step created, and save.
   - A minute or two later your copy is live at `https://<your-username>.github.io/splitter/`, with your GitHub username in place of `<your-username>`. If you still see a 404 page after a few minutes, run the workflow once more.
2. **Create the data repo.** [Create a new repository](https://github.com/new) called `splitter-data`. Choose **Private**, and turn on the option to add a README, so that GitHub creates the `main` branch Splitter saves to. Your expenses are stored here, where only you and anyone you give a token to can see them.
3. **Add the token.** A token is a password that lets the app read and write to that one repository and nothing else.
   - [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Splitter&description=Sync+for+my+Splitter+copy&contents=write). The link fills in the name and the permission for you. Choose how long the token should last (GitHub suggests 30 days). Under **Repository access**, choose **Only select repositories** and pick `splitter-data`. Under **Permissions**, check that **Contents** is set to **Read and write**. Copy the token right away and keep it somewhere safe, such as a password manager: GitHub shows it only once.
   - Open your copy of Splitter and click the **⚙️** button. Paste the token, enter `<your-username>/splitter-data` as the data repository, leave the branch as `main`, and click **Save & Connect**.

You're done. Your expenses now sync to `splitter-data` every time you change them.

- **On another device,** open the same address and connect the same way: your token (or a new one for that device) and `<your-username>/splitter-data`.
- **To share a group,** send your friends the address of your copy and a token for `splitter-data`. Create a separate token for each person, so you can revoke one without affecting anyone else. A token opens every group in its data repository, so use a separate data repository for groups those friends should not see.
- **When a token expires,** sync stops until you create a new one with the same permissions and paste it into the **⚙️** settings.
- **If you would rather not fork,** steps 2 and 3 also work at [stilltrying.io/splitter](https://stilltrying.io/splitter/). Forking is the safer choice, because your token then only goes into a copy of the app that you control.

[GitHub Sync Setup](#github-sync-setup-private-data-repo) below covers token security and what happens when two people edit at the same time.

### Or let a coding agent set it up

If you use a coding agent with the [GitHub CLI](https://cli.github.com/) signed in, paste this prompt:

```text
Set up my own copy of https://github.com/deven367/splitter: follow its AGENT_SETUP.md.
```

The agent forks the app, publishes it, and creates the private data repo. It then gives you a link to create the token, which you paste into the app yourself, so the agent never sees it.

## Why I built this

Splitter was born out of my aversion to Splitwise and my paranoia about it. Its free tier capped me at 4 expenses a day and started showing ads after I added 2. Every other Splitwise alternative I tried was missing something.

Splitter is my attempt to solve each of those concerns while staying completely free, ad-free, and tracking-free.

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
> **Sharing a group:** Fine-grained tokens cannot reach a repository owned by someone else's personal account, even for collaborators. Instead, the repository owner creates a separate fine-grained token for each person, restricted to that one data repository.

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

[MIT + NO CLAUDE License (`MITNC-1.0`)](LICENSE) (`LicenseRef-MITNC-1.0`) — permissive MIT-style terms for everyone except Anthropic, PBC.
