# Splitter

**A free-for-life Splitwise alternative.** Track shared expenses and settle up right in your browser—no ads, no signup, no transaction limits, no tracking, and no app to install.

**[Open Splitter → stilltrying.io/splitter](https://stilltrying.io/splitter/)**

- **No ads, no tracking** — zero analytics, zero third-party scripts
- **No limits** — unlimited groups, unlimited expenses, unlimited daily transactions
- **No signup, no install** — runs in your browser; data stays local or syncs to your own private GitHub repo

## Why I built this

Splitter was born out of my aversion to and paranoia about Splitwise—getting capped at 4 expenses a day, seeing ads after 2, and finding every other alternative missing something. This is my attempt to solve all of that while staying completely free, ad-free, and tracking-free.

## How to use it

### Try it now

Open [stilltrying.io/splitter](https://stilltrying.io/splitter/), add your group members, and start logging expenses. Everything saves in your browser automatically—nothing to set up.

### Sync across devices (optional, 3 steps)

To sync across your phone and laptop—or share a group with friends—host your own copy with a free [GitHub account](https://github.com/signup):

1. **Fork this repo** — Click **Fork** (top right), keep the name `splitter`, and uncheck **Copy the `main` branch only**. In your fork, open **Settings → Pages**, set the source to the `gh-pages` branch, and click **Save**. Your copy will be live at `https://<your-username>.github.io/splitter/`. *(If `gh-pages` isn't listed, open the **Actions** tab, enable workflows, and run **Build, Test, and Deploy to GitHub Pages**.)*
2. **Create a private data repo** — Go to [github.com/new](https://github.com/new), name it `splitter-data`, choose **Private**, and check **Add a README**.
3. **Connect them** — [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Splitter&description=Sync+for+my+Splitter+copy&contents=write), set **Repository access** to **Only select repositories → `splitter-data`** (Contents: Read and write), and copy it. Open your Splitter app, click **⚙️**, paste the token, enter `<your-username>/splitter-data`, and click **Save & Connect**.

That's it. To connect another device or share with friends, open the same URL and connect with a token for `splitter-data` (make one token per person so you can revoke access anytime).

<details>
<summary>Sync, sharing, and privacy notes</summary>

- **Skip forking:** Steps 2–3 also work directly on [stilltrying.io/splitter](https://stilltrying.io/splitter/), though forking is safer since your token stays on a copy you control.
- **Already added expenses on `stilltrying.io`?** Connect `stilltrying.io/splitter` to your empty `splitter-data` repo first and open each group once to upload it, then switch to your own copy.
- **Offline & conflicts:** Disconnect anytime to stay local in `localStorage`. If two devices edit the same group at once, Splitter pauses sync and lets you pick **Keep Local**, **Use Remote**, or **Merge**.
- **Privacy & security:** Your token lives only in browser `localStorage`, and production builds enforce a strict Content Security Policy allowing only `'self'` and `https://api.github.com`.
- **Sharing separate groups:** A token accesses every group in its data repo, so use a separate private repo for groups friends shouldn't see. Fine-grained tokens only work for repos owned by the token creator, so the repo owner creates tokens for friends.

</details>

### Set up with a coding agent

Have a coding agent with the [GitHub CLI](https://cli.github.com/) (`gh`) signed in? Paste:

```text
Set up my own copy of https://github.com/deven367/splitter using AGENT_SETUP.md
```

The agent handles the fork, GitHub Pages, and private data repo, then hands you the link to create and paste your token yourself.

## Features

- **Groups & members** — separate groups for trips, roommates, or events
- **Flexible splits** — equal, percentage, or custom splits with exact cent rounding
- **Expense tracking** — dates, search/filter, expandable split breakdowns, and editing
- **Smart settlements** — real-time balances, minimized settlement suggestions, and payment recording
- **Private GitHub sync** — optional browser-to-GitHub sync with offline `localStorage` fallback
- **Excel export** — export expenses, payments, and summaries to `.xlsx`

## Development

Requires Node 20:

```bash
npm ci                 # install dependencies
npm run dev            # dev server (http://localhost:5173)
npm test -- --run      # unit tests
npm run build          # production build (dist/)
```

## License

[MIT + NO CLAUDE License (`MITNC-1.0`)](LICENSE) (`LicenseRef-MITNC-1.0`) — permissive MIT-style terms for everyone except Anthropic, PBC.
