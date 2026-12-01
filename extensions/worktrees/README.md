# Worktrees

Every git worktree of every repository you have, grouped by repository and one
keystroke away from VS Code, a terminal or its pull request. Useful when several
agents or branches are in flight at once, each in its own checkout.

```bash
./install.sh worktrees             # from the repository root
./install.sh worktrees iterm-run   # plus what Run Script needs
```

<img src="../../docs/worktrees.png" alt="Worktrees grouped by repository, one with a branch gone tag" width="640">

There is nothing to set up. It finds the folders under your home that hold git
repositories and offers them in a dropdown in the search bar; the one you pick is
remembered. Code outside your home folder goes under **Extra Roots** in the
preferences.

## Commands

**Worktrees** — open, create and remove worktrees. A red `branch gone` tag marks
one whose branch was deleted upstream, which is what a merged branch looks like.

| Action | Shortcut |
|--------|----------|
| Open in VS Code | ⏎ |
| Open in Terminal | ⌘⏎ |
| Open Claude Panes | ⌘⇧⏎ |
| Run Script… | |
| Review Changes | ⌘⇧R |
| Open Pull Request | ⌘O |
| Copy Path | ⌘⇧C |
| New Worktree | ⌘N — created next to the main checkout as `<repo>-<slug>` |
| Remove Worktree | ⌃X — asks first |

<img src="../../docs/worktrees-actions.png" alt="The actions for a worktree" width="640">

**Run Script** — the same list, but running one of the worktree's npm or shell
scripts is the main action.

<img src="../../docs/run-script.png" alt="The npm and shell scripts of a worktree" width="640">

Started with a `repo` and a `script` in its launch context, it skips the script
list: pick a worktree and that script runs.
[`worktree-run`](../../bin/README.md#worktree-run) builds the deeplink.

A repository can add its own actions to that worktree list, under ⌘K. Any
`scripts/*.sh` may declare them in a comment, one per line — the title, a
colon, then the arguments. The title cannot contain a colon, and the arguments
are split on spaces, with no quoting:

```bash
# @worktrees.action Start the Mock: mock
```

The action runs the script in the chosen worktree without opening a terminal,
and shows its last line of output.

When started with a script, the list also offers that script's own variants:
the same script with extra arguments, run in a terminal like the main action,
and declared the same way in the script itself. They sit right below it, so
the first one is ⌘↵:

```bash
# @worktrees.variant Run with Sign-in: --auth
```

**Pull Requests** — pick a repository to see its open pull requests, each tagged
`passing`, `failing` or `running` from its checks.

**Phone QR** — QR codes for opening a worktree's running dev server on a phone.
Only shown for worktrees or repositories that provide a `scripts/phone-qr.sh`.
The repository's copy is called with `--urls` and prints `IP=`, `CERT_URL=` and
`APP_URL=` lines. The worktree's own copy, called with bare `--urls`, reports
what that worktree runs elsewhere: each `EXTRA=<label> <url>` line becomes one
more QR code, `EXTRA_INFO=<label> <title>: <value>` adds a row under it and
`EXTRA_WARN=<label> <text>` a warning above it. With no dev server running,
those are all the view shows. The list tags each worktree with its running
extras, which means opening Phone QR runs every worktree's own script — code
from whatever branch is checked out there. Each run is stopped after 10 s.

## What the actions need

| Action | Needs | Without it |
|--------|-------|------------|
| Open Claude Panes | [`cl`](../../bin/README.md#cl) | hidden |
| Review Changes | a `git-review` script of your own — not included | hidden |
| Run Script | [`iterm-run`](../../bin/README.md#iterm-run) | says it is missing |
| Open in Terminal | [`iterm-run`](../../bin/README.md#iterm-run) | opens Terminal.app instead of iTerm |
| Open in VS Code | the `code` command | shows an error |
| Open Pull Request, Pull Requests | [`gh`](https://cli.github.com), logged in | shows an error |

## Developing

`npm run dev` hot-reloads into Raycast and shows errors there.

Raycast starts an extension with a minimal `PATH`, so `src/lib/exec.ts` sets one
that covers `/opt/homebrew/bin`, `/usr/local/bin` and `~/.local/bin` — without
it `git`, `gh` and `code` are not found. Phone QR writes its images to
`~/Library/Caches/worktrees-phone-qr/` and links them by absolute path, because
Raycast 2 does not expand `~` in markdown images.
