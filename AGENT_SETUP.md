# Agent Setup

Instructions for a coding agent (with `gh` CLI signed in) to set up a user's own hosted, synced copy of Splitter.

## Rules

1. Run `gh api user --jq .login` and confirm the GitHub username with the user before creating any repositories.
2. Never ask for, read, store, or print the user's fine-grained token—they create and paste it in the browser themselves.
3. Do not touch an existing `<user>/splitter` repository unless its parent is `deven367/splitter`; if it's an unrelated repo, stop and ask.

## Setup

Let `ME` be the confirmed GitHub username (`ME=$(gh api user --jq .login)`):

1. **Fork the app** (must stay named `splitter` because the app serves from `/splitter/`):
   ```bash
   gh repo fork deven367/splitter --clone=false
   ```
   *(Skip if `$ME/splitter` is already a fork of `deven367/splitter`.)*

2. **Publish with GitHub Pages** using the fork's `gh-pages` branch:
   ```bash
   gh api -X POST "repos/$ME/splitter/pages" -f "source[branch]=gh-pages" -f "source[path]=/"
   ```
   - `409` means Pages is already enabled—verify its source is `gh-pages` (`/`).
   - If the fork has no `gh-pages` branch, run `gh workflow run deploy.yml -R "$ME/splitter" --ref main` (ask the user to enable Actions on the fork if disabled), wait for it to finish, then enable Pages.

3. **Create the private data repo** (initialized with `main`):
   ```bash
   gh repo create "$ME/splitter-data" --private --add-readme
   ```
   *(If it already exists, verify `isPrivate` is `true` and continue.)*

4. **Confirm the live URL:**
   ```bash
   gh api "repos/$ME/splitter/pages" --jq .html_url
   ```
   Wait until it returns HTTP `200` (following redirects).

## Hand back to the user

Send the user their live URL, data repo (`<user>/splitter-data`), and these two steps:

1. Open [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Splitter&description=Sync+for+my+Splitter+copy&contents=write), choose **Only select repositories → `splitter-data`** (**Contents: Read and write**), generate it, and copy it.
2. Open their Splitter URL → **⚙️** → paste the token, enter `<user>/splitter-data` (branch `main`), and click **Save & Connect**.

## Updating later

```bash
gh repo sync "$ME/splitter"
gh workflow run deploy.yml -R "$ME/splitter" --ref main
```

*(If `gh repo sync` fails on `workflow` scope, have the user run `gh auth refresh -s workflow`. If Actions are disabled on the fork, have them enable workflows under the fork's **Actions** tab.)*
