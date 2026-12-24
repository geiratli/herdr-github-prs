# herdr-github-prs

A [Herdr](https://herdr.dev) **desktop app** mod: a top-bar chip with counts of the GitHub PRs that need your
attention, and a hover card listing them. Click a PR to open it in a browser, a terminal or a coding agent,
in a git worktree made for its branch.

![The card as a board: Jira tickets first, then a column per PR stage](preview-board.png)

The list view, with the chip and the click menu:

![The PR chip, hover card and click menu](preview.png)

- **Chip:** `review` (asked of you), `your move` (your PRs that wait on you; before the reviewers load: `mine`
  and `to fix`), `other` (assigned, mentioned, commented, reviewed), and `to clean` (worktrees of merged or closed PRs).
  A count that waits on you (`review`, `your move`, `to fix`) sits on a tinted badge while above zero, in the colour
  and look of Herdr's own **Needs you** on an agent.
- **Board or list:** the card opens as a board with a column per stage; two icons at its top switch to the list and back
  (below).
- **Jira tickets** (optional): your tickets with no PR yet lead the board, and **Ship** starts an agent on one in a fresh
  branch and worktree (below).
- **Rows:** each PR shows where it merges (`→ release 12-11`, dim when it is the repo's usual base; `on #41` when
  it is stacked on another listed PR), its open review threads, and its reviewers with their verdicts (below).
- **Click menu:** open in browser, a terminal in the checkout, or an agent. If that agent is already running in
  the checkout, Herdr switches to it instead of starting another.
- **Reviewers:** click a row's avatars (or Shift+Enter on a selected row) for their own panel: ask for a review, ask
  again or take a request back (below).
- **Worktrees:** a PR without a local checkout gets one under `~/.herdr/worktrees/<repo>/<branch>` (forks use
  `pr-<n>`) and its own Herdr space. Finished PRs are offered for cleanup.
- **Accounts:** read PRs as any logged-in `gh` account, with per-account git folders and org/repo filters.

## Repo & branch picker

GitHub Desktop-style: click the branch icon on the chip (or run **Open repository branch…** from the palette, or bind
`github-prs.branches` in `keys.json`).

1. **Pick a repository**: every git repo up to three levels inside your git folders (⚙ → Git folders; with none set,
   `~/Documents/GitHub`), with its current branch. Type to filter.
2. **Pick a branch**: local branches and `origin`'s, newest commit first, with ahead/behind. It runs
   `git fetch --prune origin` as it opens (the **Fetch origin** button runs it again). Esc goes back.
3. **Enter opens it as a space** nested under the repo in the Spaces sidebar:
   - the branch the repo folder is on opens the repo's own space;
   - a branch that already has a worktree opens that worktree's space;
   - any other branch gets a worktree under `~/.herdr/worktrees/<repo>/<branch>` (or ⚙ → Worktree folder). A branch only
     on origin gets a local branch tracking it.
   The repo's own space is opened too (in the background) if it isn't, so the branch nests under it.
4. **Then it fetches origin**, so the branch's ahead/behind is current. It never pulls on its own (an agent may be
   working in that checkout): when the branch is behind, the chip shows **↓N** (below).

### Pull the shown space

When the space you're looking at is behind its upstream, the chip shows **↓N** next to the branch icon (the same
count as the Spaces sidebar). Click it to `git fetch origin` and fast-forward the checkout. It won't pull over
uncommitted changes or local commits that aren't on origin; a notification says why. Repos without an `origin`
remote are never fetched (the picker says "No origin remote").

## Requirements

- Herdr desktop app (tested with 0.1.14). Needs Herdr's shipped `workspace-chrome` mod (for its branch, folder and search icons).
- [`gh`](https://cli.github.com) logged in (2.40+ for the account picker; one with `gh pr update-branch` for
  **Update branch**), and `git`.
- **Ship** needs the agent to have Jira tools of its own (Atlassian's MCP server, say), and `hc`, which comes with Herdr.
- **Resolve conflicts** needs a Herdr whose `space.new` and `tab.new` take an agent's first message (`task`); 0.1.21 does.
- macOS is the only platform tested. The helpers are POSIX `sh`; opening a URL uses `open`.

## Install

Short version below; [RECIPE.md](RECIPE.md) has the same steps plus first-run setup.

Tell your agent: *"Read ~/.config/herdr-app/AGENTS.md, then add the mod at https://github.com/geiratli/herdr-github-prs"*,
or by hand:

```sh
git clone https://github.com/geiratli/herdr-github-prs
cp -R herdr-github-prs/mods/github-prs ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/github-prs
```

Then add a block to a layout in `~/.config/herdr-app/layouts/`:

```json
{ "content": { "mod": "github-prs", "props": { "anchor": "top" } }, "size": { "px": 340 } }
```

Put it in a top row (next to the tabs). `anchor: "top"` makes the card open downward; leave it out for a bottom
status row, where the card opens upward. The chip is about 330 px wide with all five counts.

## Keyboard

Bind a key in `~/.config/herdr-app/keys.json` (the key is yours to pick; `cmd-shift-g` is a free one):

```json
"global": { "cmd-shift-g": "github-prs.toggle" }
```

The key opens the card with the first row selected: a worktree to clean up when there is one, else the first PR.
↑/↓ move. Enter on a PR opens its actions (↑/↓ and Enter again, or the letter or number shown), and Enter on a
worktree removes it. Shift+Enter on a PR opens its reviewers. Esc goes back, then closes.

Type to search: the card takes the keyboard when it opens, by hover too, so you can type at once. Typing narrows the
list to the PRs whose title, repo, number or branch match, and selects the first. Every word must match, in any order.
People match too, once the reviewers load: who opened the PR, who reviews it, and who wrote last on an open thread.
A key or a click keeps a card opened by hover open until Esc or a click outside. A card opened by hover shows no
selection, so there the first Enter on a worktree row only shows it, and the second removes.

Quick filters: click a section's count to show only that section, **N to answer** to show only your PRs where a
person wrote last on an open thread, **N to fix** to show only your PRs to fix, or **N ready** to show only your
approved, ready-to-merge PRs. They work together with the search. Click the pill again
to show all. Esc empties the search, then the quick filter, then closes the card.

On the board, ↑/↓ move within a column and ←/→ to the next column with cards; Enter opens a PR's actions beside its card,
and Esc closes them. The board has no quick filters: its columns do that job.

### Read a PR on the board

![A PR open over the board: its description, with the action menu beside it](preview-pr.png)

A click or Enter on a PR opens its description over the board, with the action menu beside it. `↑` `↓` and Enter use the
menu, `Space` and `Page Up`/`Page Down` scroll the text, `←` `→` go to the other PRs, and `Esc` goes back to the board. The
description is fetched when you open the PR. Images are left out, with a note where they were. The list view shows the menu
alone.

## The board

| Column | What is in it |
|---|---|
| **To do**, **In progress** | Jira tickets with no PR yet, once you connect Jira (below) |
| **To review** | reviews asked of you |
| **Needs a reviewer** | your PRs with nobody left to wait on: nobody asked yet, or everyone asked has only commented |
| **In review** | your PRs waiting on a reviewer, or on CI once approved |
| **To address** | your PRs with conflicts, changes asked, failing CI or an open thread to answer |
| **Ready to merge** | your approved PRs with green CI, and approved ones that only need `Update branch` |
| **Drafts**, **Also involving me**, **To clean up** | shown only when they hold something |

A tinted count is a column that waits on you, as on the chip (green: ready to merge). Before the reviewers load, the
columns go by review status and CI alone. An empty column is narrow, and a narrow window scrolls the board sideways.
The **Sort** setting orders the cards within a column. The card remembers whether you last used the board or the list.

### Jira tickets

⚙ → **Connect Jira…** opens your browser to sign in to Atlassian. From then on the board also shows the Jira tickets that
aren't done and are assigned to you, or that you created and nobody is assigned to (those wait in **To do**, marked
`Unassigned`). A click or Enter opens a ticket over the board.

![A ticket open over the board: its description, with Ship and Open in Jira below](preview-ticket.png)

- **Read it there:** the description, the sub-tasks (click one to read it) and the five latest comments. Images are left out,
  with a note where they were. The text is fetched when you open the ticket.
- **Keys:** `↑` `↓` scroll (`Space` and `Page Up`/`Page Down` further), `←` `→` go to the other tickets, `Enter` ships it, `b`
  opens it in Jira, `Esc` goes back.

- **A ticket leaves when its PR arrives:** a listed PR that has the ticket's key in its title or branch (`[ACME-12] …`,
  `acme-12-fix-login`) takes over.
- **Sub-tasks** are counted on their story's card (`3 sub-tasks · 1 in PR · 1 done`). The story leaves once every
  unfinished sub-task has a PR. A sub-task gets its own card only when its story isn't yours. Epics are left out.
- **In progress** goes by Jira's status category, or by a sub-task that has started. The card shows the ticket's own status.
- The list view has no tickets.

### Ship a ticket

<img src="preview-ship.png" width="480" alt="Shipping a ticket: all its sub-tasks with a lead agent, or only one">

Press **Ship it with…** on an open ticket (or Enter), pick an agent, then the repo (the one the ticket's title names comes first; type to filter). The mod
fetches origin, makes a new branch (`ACME-12-fix-login`) from its default branch in a new worktree, opens it as a space and
starts the agent there with this task:

1. Read the ticket with its own Jira tools and the code, and **show you a plan. It waits for your OK** (⚙ can turn that off).
2. Move the ticket to in progress, do the work with tests, push, and open a **draft PR** with the ticket's key in its title.
3. Have a **fresh agent review it** (the same kind, or the one you choose in ⚙), check each finding, fix the ones that hold,
   and have it look again, two rounds at most.
4. Report what was found, fixed and not tested. You review and merge; it is told never to merge.

The card shows how the agent is doing (`Agent working`, `Agent needs you`, `Agent finished`, `Agent waiting`), first on the
ticket and then on its PR. A shipped ticket's button, and Enter, go to its agent. An existing branch is never reused: Ship stops and says so. The steps are instructions to the agent, not limits the mod can enforce; what
it may run is up to the agent's own permission settings.

#### A ticket with sub-tasks

Ship one sub-task as above, or all that are left with a **lead agent**, also when they belong in different repos. The lead
starts in a folder of its own (`~/.herdr/worktrees/stories/<ticket>`) that holds only its `plan.md`, and is told to:

1. Read the ticket, the sub-tasks and the code, and plan: which repo each sub-task belongs in, what comes first, and what the
   repos must agree on. It **shows you the plan and waits for your OK** (the same setting in ⚙).
2. Make a worktree per repo and start an agent in each, three at most at the same time. Sub-tasks in the same repo are done
   in turn, in one draft PR.
3. Have a fresh agent review each PR, pass on the findings that hold, and check that the repos agree with each other.
4. Report the PRs, the order to merge them in, and what nobody could test.

You talk to the lead; the agents it starts show under it in Herdr's sidebar, where you answer any permission they ask for.
The ticket's card stays in **In progress** with the lead's status until you close the lead's space, even once every PR is up.
If a lead is interrupted, close its space and ship the ticket again: it reads `plan.md` and goes on. It uses the repos in your
git folders (⚙). Several agents at once use up a plan's limits faster.

## What a row tells you

A card on the board shows the same, stacked. It leaves out the next step where the column already says it.


- **The PR icon** (open or draft): click it to open the PR on GitHub. A click anywhere else on the row opens its menu.
- **Base:** `→ <branch>` after the number. The base most of your listed PRs in that repo use is dim; any other stands out.
  A weekly `release-branch-YYYY-MM-DD` reads as `release MM-DD`. A base that is another listed PR's branch reads
  `on #<n>`: the PR is stacked on #n and merges after it.
- **Behind its base:** a quiet `↻ behind` after the base when GitHub can bring the branch up to date. Click it, and
  GitHub merges the base into the branch (its own **Update branch** button). It shows on anyone's PR you can push to,
  never on one with conflicts.
- **Conflicts with its base:** on your own PRs, drafts included, the next step reads `Resolve conflicts` and comes
  first. Click it, and the PR's checkout opens with Claude Code on Sonnet (without Claude Code, your first coding
  agent) and this task: merge the base in, resolve each conflict so both sides' changes stay, run the tests, then
  commit and push without asking. Never a rebase or a force-push. It stops first if the checkout has uncommitted changes. If an agent already works in that checkout, the
  card shows it and starts no second one. Someone else's PR never gets this button.
- **Open threads** (the chip at the right): review threads not yet resolved, by who wrote last. Red with a speech
  bubble: a person did, so it is your turn. Grey with a robot: only bots did. Outlined: you did, so you wait on them.
  Top-level comments don't count: they can't be resolved, and nearly all are bot reports. Click the chip to open
  the comment that waits on GitHub: a person's first, then a bot's, then your own.
- **Reviewers:** up to two avatars, then `+N`. The badge is the verdict: ✓ on green approved, ✕ on red changes asked,
  a ring still waiting, grey commented or dismissed. Hover for every name, click to change them. A dashed
  `+ Reviewer` means no one yet.
  Bots never get an avatar: their threads show in the chip instead.
- **Whose turn:** in the list, with the default sort, My PRs comes in three groups. **Your move**, in this order:
  conflicts with the base, changes asked, CI failing, a person to answer, ready to merge (`Update branch` first
  when it is approved and behind), no reviewer to wait on, bot threads. **Waiting on others**: a
  reviewer, or CI on an approved PR. **Drafts**, folded: click the heading to open them. A search or a quick filter
  always shows drafts. Each row ends with its next step (`Answer bob`, `Merge`, `Waiting on carol`) where the status
  pills were.
- **A review asked of you** also shows its author, its size (`+1,102 −18`), a `risk …` label if it has one, and how
  long it has been open.

### Change the reviewers

Click a row's avatars or its dashed `+ Reviewer`, or press Shift+Enter on a selected row. The reviewers open in their
own panel beside the card, where the click menu opens (top bar: left of the card; bottom bar: right of it; board: beside its card). The click
menu itself keeps browser, terminal, the row's fix when it has one (`r` Resolve conflicts, `u` Update branch),
**Add a reviewer** (`a`: the reviewer panel with its login field open), and agents.

- **↻ Ask again** someone whose review is in (approved, changes asked, commented): GitHub asks them to look again.
- **× Remove** a request still open. A review already given stays: GitHub can't take it back.
- **Add reviewer…** opens a field. Type a login, or a team as `org/slug`. Suggestions come first from people who
  review in that repo, then from everyone who can be asked there. ↑↓ pick one, Enter asks, Esc closes the field.
- Each change waits **5 seconds** with an **Undo** before it goes to GitHub, since GitHub emails the reviewer at once.
  The row and the chip show it straight away. If GitHub refuses (say, the login can't review there), the row goes
  back and a notice says why.
- Keys: ↑↓ to a reviewer, Enter asks again (or undoes), Backspace removes, Esc or the arrow toward the card goes back.
  In the field every key types.

These come from one query by PR id after the list loads. If it fails, the rows look as they did before and the
footer says why.

## Settings (⚙ in the card)

- **GitHub account:** follow gh's active account (default) or pick a login. Nothing is switched globally.
- **Sort:** needs attention first, grouped by whose turn (default), recent activity, or grouped by repo.
- **Refresh:** 1, 3 (default), 5, 10 or 30 minutes.
- **Filter:** only show, or never show, listed orgs or repos (`acme, acme/widgets`).
- **Jira:** connect or disconnect your tickets on the board.
- **Git folders:** where your repos live, per account, searched three levels deep. Folders of open spaces are
  always searched too.

## What this mod does

Community mod managers flag mods that run programs, so, plainly:

- It runs `gh`, `git` and `sh` helper scripts (`helpers/`), and `curl` once per login for the avatar (yours, and
  each reviewer's).
- **Updates:** at start and every 6 hours it asks GitHub for this repo's latest release (`gh api`). If it's newer,
  the card shows **Update to vX**. Nothing changes until you click it: then `helpers/update.sh` downloads that
  release with `curl`, runs `herdr-app check` on it, and copies it over `mods/github-prs/` (your edits there are
  overwritten). Herdr reloads the mod.
- Per refresh it makes one GraphQL call to GitHub (four searches) through your own `gh` login, then one more for
  the listed PRs' reviewers, threads, bases and merge state by id (up to 50 PRs a call; 18 PRs cost 10 of GitHub's 5,000 points
  an hour), plus
  `gh auth status`, and one `gh pr view` per worktree it created whose PR is no longer listed. The first time the
  add-reviewer field opens for a repo, one more call lists who can review there.
- **Jira, only once you connect it:** `helpers/jira.py` (needs `python3`) signs in through your browser and reads your
  tickets from Atlassian's MCP server, `mcp.atlassian.com`, at every refresh, and a ticket's text when you open it. It asks for read access only and can't
  change a ticket. The sign-in is the board's own, not your agent's, and is kept in the macOS Keychain under
  `herdr-github-prs-jira`. **Disconnect** deletes it from there; to also end it at Atlassian, remove the app under your
  account's connected apps. No AI model is involved.
- **Tokens:** the mod never reads, stores, logs or shows a token. With a chosen account, `helpers/gh.sh` puts
  `GH_TOKEN="$(gh auth token --user <login>)"` in the environment of that one `gh` process only. It never runs
  `gh auth switch`.
- **Writes to GitHub:** only when you change a PR's reviewers in the click menu, and only after its 5-second Undo:
  `gh api -X POST` (ask, ask again) or `-X DELETE` (take back) on `repos/<repo>/pulls/<n>/requested_reviewers`,
  through your own `gh` login.
- **Updates a branch** only when you click `Update branch` or `↻ behind`: `gh pr update-branch <n>`, a merge of the
  base that GitHub makes on the PR's branch, never `--rebase`. Nothing else in the mod writes to GitHub.
- **Resolve conflicts** starts a coding agent in the PR's checkout with a task that tells it to push its merge
  without asking. The push is the agent's, through your git login; the mod itself pushes nothing.
- **Ship** makes a branch and worktree, and starts a coding agent told to push, open a draft PR, change the ticket's status
  and assignee, and start a reviewing agent. A lead agent also makes worktrees and starts the agents that work in them. All of that goes through the agent's own logins. The ticket's text is written by
  others and the agent reads it, so keep the wait for your OK on where people you don't trust can write tickets.
- **Writes:** git worktrees under `~/.herdr/worktrees`, Herdr spaces and tabs, and avatar images under
  `~/.config/herdr-app/data/github-prs/avatars/`. It force-removes a worktree only when a checkout it started
  seconds earlier fails. Cleanup of finished PRs never uses `--force`.
- **State:** preferences in Herdr shared state: `github-prs.prefs`, `.request`, `.worktrees`, `.active`, `.menu-beat`,
  and `.menu-reviewers` (the reviewers of the PR whose reviewer popup is open).
- Herdr does not review mods. Read the code before installing; it is a few hundred lines.

## Known limits

Local machine only (not remote spaces), `.git` scan depth 3, at most 100 PRs per group, macOS first, github.com only.

**Reviewer changes are tested against a stand-in GitHub only.** The calls match GitHub's documented "request
reviewers" API, but asking, asking again and taking back have not been run on a real PR with real reviewers. A team
can be asked and taken back, not asked again. Suggestions list at most 100 people per repo; a full login still works.

**Update branch and Resolve conflicts are tested against a stand-in GitHub only.** Neither has run on a real PR
yet. `↻ behind` reads GitHub's `viewerCanUpdateBranch`, because GitHub reads many behind PRs as `BLOCKED`, not
`BEHIND`.

**Fork PRs are untested.** The code names their local branch `pr-<number>` and checks them out with
`gh pr checkout -b`, but this has never been run against a real fork PR. Reports welcome.

## Development

`lib/*.test.js` are plain assert scripts for the pure code (`model`, `repo`, `search`, `focus`, `reviewers`, `board`, `jira`). `herdr-app check mods/github-prs`
validates the mod; edits load live and errors land in `<name>.error`.

Versions: every PR is a release. It raises `VERSION` in `main.js` (major, minor or patch: your call) and adds a
`## vX.Y.Z - YYYY-MM-DD` section at the top of [CHANGELOG.md](CHANGELOG.md). CI fails until `VERSION` is above
`main`'s and matches that section. After the merge, CI publishes the GitHub release `vX.Y.Z` with that section as its
notes, and installed cards offer **Update to vX.Y.Z**. Two open PRs can't share a number: the second to merge takes the next.

## Licence

MIT, see [LICENSE](LICENSE). Icon attributions in [NOTICE.md](NOTICE.md).
