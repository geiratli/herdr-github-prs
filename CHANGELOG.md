# Changelog

## v0.4.0 - 2026-12-24

- **Jira tickets on the board:** connect Jira in ⚙ and two columns lead the board, **To do** and **In progress**: your
  tickets that aren't done, and the ones you created that nobody is assigned to. A ticket leaves once a listed PR names
  its key in the title or branch, as the PR's card takes over.
- **Read a ticket on the board:** click it (or Enter) to see its description, sub-tasks and latest comments over the board.
  `←` `→` go through the other tickets, `b` opens it in Jira.
- **Read a PR on the board:** a click or Enter shows its description, with the action menu beside it. `←` `→` go through the
  other PRs.
- **Fixed:** Esc goes one step back (an open ticket, a menu, the search) instead of closing the whole card.
- **Ship a ticket:** from there, pick an agent and a repo. It gets a fresh branch and worktree and starts
  there: it shows you its plan and waits for your OK, does the work, opens a draft PR, and has a fresh agent review it and
  fixes what holds. You merge. ⚙ sets whether it waits for your OK, and which agent reviews.
- **Ship a ticket with sub-tasks, across repos:** a lead agent plans it, waits for your OK, starts one agent per repo in its own
  worktree, has each PR reviewed, checks that the repos agree, and tells you the order to merge in. Or ship one sub-task.
- **The agent's status** shows on the ticket's card, then on its PR's card, when the worktree was made by this mod.
- A story is one card with its sub-tasks counted, and stays until every unfinished sub-task has a PR.
- It signs in through your browser to Atlassian's MCP server, for read access only. Off until you connect it.

## v0.3.0 - 2026-12-24

- **Board view, now the default:** the card opens as a kanban board with a column per stage: **To review**, **Needs a
  reviewer**, **In review**, **To address** and **Ready to merge**, then **Drafts**, **Also involving me** and
  **To clean up** when they hold something. The count of a column that waits on you is tinted, as on the chip.
- **Board or list:** two icons at the top of the card switch between them, and the card remembers your choice.
- On the board, ↑/↓ move within a column and ←/→ between columns. Enter opens the PR's actions beside its card.

## v0.2.3 - 2026-12-18

- **Arrows scroll to the row:** moving the selection with the arrow keys now scrolls the list to the selected row.
  Before, it only scrolled to the row's section, so in a long **My PRs** the selection went off the bottom.
- **Add a reviewer from the row menu:** Enter on a row, then **Add a reviewer** (or `a`), opens the reviewers panel
  with its login field open, ready to type.
- The card always opens on the list: a reviewers panel or row menu left open no longer comes back on the next open.

## v0.2.2 - 2026-12-11

- **Needs you, at a glance:** on the chip, `review`, `your move` and `to fix` sit on a tinted badge while above
  zero, in the colour and look of Herdr's own **Needs you** on an agent. Zero counts, `other` and `to clean` stay
  plain. `review` takes that colour too, in place of brown. At 340 px the branch icon still shows beside two
  badges, `↓N` and `to clean`.

## v0.2.1 - 2026-12-11

- **Opens on the PR you're working on:** the card selects the PR checked out in the space you open it from (same
  `origin` repo and branch; a fork's `pr-<n>` worktree too) and scrolls to it. No such PR: the top PR, as before.

## v0.2.0 - 2026-12-11

- **Releases:** from now on every PR raises `VERSION` and adds its own section here; CI publishes the GitHub
  release when it merges, and installed cards offer the update.
- **Open the PR from its icon:** click a row's open or draft icon to open the PR on GitHub.
- **Resolve conflicts:** on your PRs with conflicts, drafts too, the next step reads `Resolve conflicts` and comes
  first. Click it, or `r` in the row's menu, to open the checkout with Claude Code on Sonnet (else your first coding
  agent). Its task: merge the base in, resolve, test, commit and push without asking, never rebase. It stops on uncommitted changes, and an
  agent already in the checkout is shown instead of a second one. GitHub Actions do not run on a PR with conflicts,
  so it comes before `Fix CI`.
- **Update branch:** an approved PR behind its base shows the green step `Update branch` in place of `Merge`. Any
  other PR GitHub lets you update, yours or not, shows a quiet `↻ behind`. Both, and `u` in the menu, run
  `gh pr update-branch` (a merge, never `--rebase`). A toast says how it went, and the rows reload 5 s later.
- The details query also reads `mergeStateStatus`, `viewerCanUpdateBranch` and `mergeable` (no extra GraphQL points).
- Row menu: the `Update branch` and `Resolve with Claude Sonnet` rows show their icon, and a long name is cut short
  instead of running past the menu's edge.
- README preview redrawn with the current card: turn groups, reviewers, threads, base and the fix buttons.

- **Where each PR merges:** the row shows its base (`→ release 12-11`), dim when it is the repo's usual one, and
  `on #41` when it is stacked on another listed PR.
- **Open review threads:** a chip at the right of the row counts unresolved threads by who wrote last: a person
  (your turn, red), only bots (grey), or you (outlined, waiting on them).
- **Reviewers at a glance:** avatars with a verdict badge (✓ approved, ✕ changes asked, a ring while waiting), `+N`
  past two, and a dashed `+ Reviewer` when there is none.
- **Reviews asked of you** show the author, the size, a `risk` label and the age, to tell a quick review from a long one.
- **Whose turn:** My PRs is grouped into Your move, Waiting on others and Drafts (folded), and each row ends with
  its next step: `Address changes`, `Fix CI`, `Answer bob`, `Merge`, `Add a reviewer`, `Waiting on carol`.
- The chip counts **your move** in place of `mine` and `to fix`.
- **N to answer:** a quick filter for your PRs where a person wrote last on an open thread.
- **Change the reviewers:** click a row's avatars (or Shift+Enter) for their own panel. Ask again (↻), take a request
  back (×), or add someone (type a login or `org/slug`, with suggestions). Each change waits 5 s with an Undo before
  it goes to GitHub, and a refusal puts the row back and says why. This is the mod's first write to GitHub (see
  "What this mod does").
- **Open the comment:** click the threads chip to open, on GitHub, the comment that waits for your answer.
- **Search by people:** the search also matches the author, the reviewers, and who wrote last on an open thread.
- The details come from one extra GraphQL query by PR id (10 points for 18 PRs), so the four searches stay as fast as
  before. With no details, the card looks as it did.

- **Worktree cleanup UX:** keyboard navigation (`↑`/`↓` and `Enter`) now reaches rows under **Worktrees to clean up**,
  and opening the remove-worktree dialog closes the PR card first so the card doesn't cover it. Enter removes only a
  selected row you can see: on a card opened by hover, the first Enter just shows the selection.
- **Ready-to-merge & approved indicators:** PRs under **My PRs** show a green **ready to merge** pill when approved,
  non-draft, and CI is passing (or absent), or **approved** otherwise, plus a clickable **N ready** quick-filter pill
  in the **My PRs** header.
- **Type to search** the card: it takes the keyboard when it opens, so typing narrows the PRs by title, repo, number
  or branch, in a box at the top. ↑/↓ and Enter work on the matches.
- **Quick filters:** a section's count shows only that section, and **N to fix** only your PRs to fix. Esc empties the
  search, then the quick filter, then closes.
- Each PR row shows GitHub's **open** or **draft** pull-request icon, in place of the "draft" pill.
- **Repo & branch picker** (GitHub Desktop style): the branch icon on the chip, **Open repository branch…** in the
  palette, or `github-prs.branches` in `keys.json`. Pick a repo from your git folders, then a branch (local and
  origin's, with ahead/behind); it opens as a space nested under the repo, in its own worktree when it isn't the
  repo folder's branch. Opening fetches origin but never pulls.
- **↓N on the chip** when the shown space is behind its upstream: click it to fetch and fast-forward, unless
  that would lose uncommitted changes or local-only commits.
- The card offers **Update to vX** when a newer GitHub release exists (checked at start and every 6 hours).
  One click downloads it, checks it loads, and replaces the mod's files. Releases must bump `VERSION` in `main.js`.

## v0.1.0 - 2026-11-11

First public version.

- Top-bar chip with review / mine / to fix / other / to clean counts, and a hover card listing the PRs
  (600 px wide, the title on one line and the repo, number and status pills below; the tooltip has the full title).
- Click a PR to open it in a browser, a terminal or an agent, in a git worktree made for its branch;
  an agent already running in that checkout is focused instead of duplicated.
- Choose the GitHub account (token only in the helper's own process), per-account git folders,
  org/repo include and exclude filters, sorting (attention, recent, by repo) and the refresh interval.
- Account avatars, cached once under `~/.config/herdr-app/data/github-prs/avatars/`.
- Worktrees of merged or closed PRs are offered for cleanup.

Tested on macOS with Herdr 0.1.14. Fork PRs are untested.
