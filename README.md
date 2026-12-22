# Splitter

**A free-for-life Splitwise alternative.** Track shared expenses and settle up right in your browser—no ads, no signup, no transaction limits, no tracking, and no app to install.

**[Open Splitter → stilltrying.io/splitter](https://stilltrying.io/splitter/)**

- **No ads, no tracking** — Splitter itself loads zero analytics and zero third-party scripts
- **No app-imposed limits** — unlimited groups, expenses, and daily transactions (bounded only by browser or GitHub storage)
- **No signup, no install** — runs in your browser; data stays local or syncs to your own private GitHub repo

## Why I built this

Splitter was born out of my aversion to and paranoia about Splitwise—getting capped at 4 expenses a day, seeing ads after 2, and finding every other alternative missing something. This is my attempt to solve all of that while staying completely free, ad-free, and tracking-free.

## How to use it

### Try it now

Open [stilltrying.io/splitter](https://stilltrying.io/splitter/), add your group members, and start logging expenses. Everything saves in your browser automatically—nothing to set up.

### Sync across your devices (optional, 2 steps)

Want the same expenses on your phone and laptop? Use a free [GitHub account](https://github.com/signup) as private storage—no forking or hosting needed:

1. **Create a private data repo** — Go to [github.com/new](https://github.com/new), name it `splitter-data`, choose **Private**, and check **Add a README**.
2. **Connect it in Splitter** — [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Splitter&description=Sync+for+my+Splitter+copy&contents=write), set **Repository access** to **Only select repositories → `splitter-data`** (**Contents: Read and write**), and copy it. Open [stilltrying.io/splitter](https://stilltrying.io/splitter/), click **⚙️**, paste the token, enter `<your-username>/splitter-data` (and your repo's default branch, usually `main`), and click **Save & Connect**.

When connecting a new data repo, your active group uploads automatically—open any other local groups once before switching devices. On another device, open [stilltrying.io/splitter](https://stilltrying.io/splitter/) and connect to the same repo.

<details>
<summary>Sync, privacy, and self-hosting notes</summary>

- **Offline & conflicts:** Disconnect anytime to stay local in `localStorage`. If two devices edit the same group at once, Splitter pauses sync and lets you pick **Keep Local**, **Use Remote**, or **Merge**.
- **Privacy & shared origin:** Splitter's own page enforces a strict Content Security Policy allowing only `'self'` and `https://api.github.com`. However, `localStorage` is shared across the `stilltrying.io` origin (and other pages on `stilltrying.io` load site analytics), so always scope your token strictly to `splitter-data`—or self-host on a dedicated origin for full isolation.
- **Sharing with friends:** Don't share personal GitHub tokens (they authenticate as you). For multi-person sync, store `splitter-data` in a shared GitHub organization repo so each member can connect with their own fine-grained token (or export to `.xlsx` to share snapshots).
- **Want to self-host instead?** Fork this repo (keep the name `splitter`, uncheck **Copy the `main` branch only**), enable **Settings → Pages** on the `gh-pages` branch, and use your own `https://<your-username>.github.io/splitter/` URL instead of `stilltrying.io/splitter`.

</details>

### Set up with a coding agent

Have a coding agent with the [GitHub CLI](https://cli.github.com/) (`gh`) signed in? Paste:

```text
Set up Splitter sync for me using https://github.com/deven367/splitter/blob/main/AGENT_SETUP.md
```

The agent creates your private `splitter-data` repo and hands you the pre-filled link to create and paste your token yourself.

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
