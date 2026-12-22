# Agent Setup

Instructions for a coding agent (with `gh` CLI signed in) to set up private GitHub sync for [Splitter](https://stilltrying.io/splitter/).

## Rules

1. Run `gh api user --jq .login` and confirm the GitHub username with the user before creating anything.
2. Never ask for, read, store, or print the user's fine-grained token—they create and paste it in the browser themselves.

## Setup

Let `ME` be the confirmed GitHub username (`ME=$(gh api user --jq .login)`):

1. **Create the private data repo** (initialized with a README so it has a default branch):
   ```bash
   gh repo create "$ME/splitter-data" --private --add-readme
   ```
2. **Verify the repo state and capture its actual default branch** (works whether the repo was just created or already existed):
   ```bash
   gh repo view "$ME/splitter-data" --json isPrivate,isEmpty,defaultBranchRef
   ```
   Confirm `isPrivate` is `true` and `isEmpty` is `false` (stop and ask if it's public or empty), and note `defaultBranchRef.name` (usually `main`).

## Hand back to the user

Send the user their repo (`<user>/splitter-data`), its default branch (`<branch>`), and these two steps:

1. Open [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Splitter&description=Sync+for+my+Splitter+copy&contents=write), choose **Only select repositories → `splitter-data`** (**Contents: Read and write**), generate it, and copy it.
2. Open [stilltrying.io/splitter](https://stilltrying.io/splitter/) → **⚙️** → paste the token, enter `<user>/splitter-data` and branch `<branch>`, and click **Save & Connect**.

## Optional: self-hosting your own copy

Only run this if the user explicitly asks to host their own copy on their own origin instead of using `stilltrying.io/splitter`:

1. Check `$ME/splitter` first:
   - If missing, fork: `gh repo fork deven367/splitter --clone=false`.
   - If it exists and its parent is `deven367/splitter`, skip forking.
   - If it exists with any other parent, stop and ask.
2. Ensure `gh-pages` exists on `$ME/splitter` (wait briefly for fork creation; if missing, run `gh workflow run deploy.yml -R "$ME/splitter" --ref main`, ask the user to enable Actions on the fork if disabled, and wait for it to finish), then enable GitHub Pages:
   ```bash
   gh api -X POST "repos/$ME/splitter/pages" -f "source[branch]=gh-pages" -f "source[path]=/"
   ```
   *(If `409`, Pages is already enabled—verify `gh api "repos/$ME/splitter/pages" --jq .source` points to `gh-pages` / `/`.)*
3. Confirm `gh api "repos/$ME/splitter/pages" --jq .html_url` returns HTTP `200` (following redirects) and give the user that URL in step 2 above instead of `stilltrying.io/splitter`.
