# Set up Splitter with a coding agent

This file is written for a coding agent such as Claude Code or Codex. Follow it to give the person you are working for their own synced copy of [Splitter](README.md). People setting it up by hand should use the [guide in the README](README.md#how-to-use-it) instead.

## Before you start

- You need the [GitHub CLI](https://cli.github.com/) signed in as that person. Check with `gh auth status`.
- Tell the person what you are about to create in their account: a public fork named `splitter` and a private repository named `splitter-data`.
- The access token is theirs alone, and GitHub only issues it in the browser. Do not ask for it, and never read, store, or print it.

## Run these commands

Each step is safe to run again if it has already been done.

```bash
ME=$(gh api user --jq .login)

# 1. Fork the app, including its published gh-pages branch.
#    The fork must be named "splitter": the app is built to be served from /splitter/.
gh repo fork deven367/splitter --clone=false
gh repo view "$ME/splitter" --json parent --jq .parent.nameWithOwner   # must print deven367/splitter

# 2. Wait for the fork to appear, then publish its gh-pages branch with GitHub Pages.
for i in $(seq 20); do gh api "repos/$ME/splitter/branches/gh-pages" --silent && break; sleep 3; done
gh api -X POST "repos/$ME/splitter/pages" -f "source[branch]=gh-pages" -f "source[path]=/"

# 3. Create the private data repository. The README gives it the main branch Splitter saves to.
gh repo create "$ME/splitter-data" --private --add-readme

# 4. Get the address of the new copy and wait until it answers.
URL=$(gh api "repos/$ME/splitter/pages" --jq .html_url)
for i in $(seq 30); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$URL")" = 200 ] && break; sleep 10; done
echo "$URL"
```

## If a step fails

- **The fork already exists:** carry on. If the check in step 1 prints anything other than `deven367/splitter`, the person already has an unrelated repository named `splitter`. Stop and ask them what to do.
- **The fork has no `gh-pages` branch** (it was forked earlier with only `main`): build it with `gh workflow run deploy.yml -R "$ME/splitter" --ref main`, wait for the run to finish, then repeat step 2. If GitHub refuses because workflows are disabled on the fork, ask the person to open `https://github.com/<their-username>/splitter/actions`, enable workflows there, and try again.
- **Pages returns 409:** GitHub Pages is already on. Check that `gh api "repos/$ME/splitter/pages" --jq .source` shows the `gh-pages` branch and the `/` path.
- **`splitter-data` already exists:** carry on, after checking that `gh repo view "$ME/splitter-data" --json isPrivate --jq .isPrivate` prints `true`.

## Hand over to the person

Give the person these two steps, with their real address and username filled in.

1. **Create the token.** Open this link:

   ```text
   https://github.com/settings/personal-access-tokens/new?name=Splitter&description=Sync+for+my+Splitter+copy&contents=write
   ```

   It fills in the name and the **Contents** permission (**Read and write**). Under **Repository access**, choose **Only select repositories** and pick `splitter-data`. Generate the token, copy it, and keep it somewhere safe: GitHub shows it only once.
2. **Connect the app.** Open the address from step 4, click the **⚙️** button, paste the token, enter `<their-username>/splitter-data` as the data repository, leave the branch as `main`, and click **Save & Connect**.

If they already added expenses at stilltrying.io/splitter, point them to the note about that in the [README](README.md#keep-your-own-copy-synced-across-devices) before they connect.

## Updating the copy later

```bash
gh repo sync "$ME/splitter"                               # bring in upstream changes
gh workflow run deploy.yml -R "$ME/splitter" --ref main   # rebuild and publish
```

If GitHub refuses the second command because workflows are disabled on the fork, ask the person to enable them at `https://github.com/<their-username>/splitter/actions`.
