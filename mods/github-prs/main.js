// GitHub PRs: what needs your attention, in the status bar; a hover card with every PR involving
// you. Click a PR to open it in a browser, a terminal or a coding agent, in the folder where its
// branch is checked out (a worktree is made when there's none). Worktrees of finished PRs are
// offered for cleanup. Data comes from helpers/prs.sh (your own `gh` login); no token is read here.
//
// The same mod is also the click menu: opened as a popup, `props().pr` is set and it draws that.
// And the repo → branch picker (GitHub Desktop style): opened as a dialog, `props().picker` is set (lib/picker.js).
import { View, div, svg, image } from "gpui-kit";
import { Avatar, AvatarFallback, AvatarImage, Popover, Input, InputState, ScrollHandle, TextView, h_flex, v_flex } from "gpui-base";
import { exec, theme, appHome, props, shared, setShared, openOverlay, closeOverlay, knownAgents, pickFolder, nextCommand, spaces, panes, notify, settings } from "herdr";
import { isNewer, parseList, summarize } from "./lib/model.js";
import { KEY_ACTIVE, KEY_PREFS, KEY_WORKTREES, currentLogin, finishedWorktrees, gh, openPr, prefs, removeWorktree, rootsOf, setRoots, updateBranch } from "./lib/actions.js";
import { STAGES, arrowKey, columnsOf } from "./lib/board.js";
import { ticketsOf } from "./lib/jira.js";
import { cleanBody } from "./lib/body.js";
import { Picker } from "./lib/picker.js";
import { fuzzy, spaceCwd } from "./lib/repo.js";
import { cleanKey, narrow, navigable, startKey, typed } from "./lib/search.js";
import { ago, chunks, detailsQuery, fixOf, parseDetails, replyOf, resolveAgent, resolveTask, withFocus } from "./lib/focus.js";
import { argvFor, canAskAgain, canRemove, enqueue, isLogin, parsePeople, peopleQuery, recentIn, slots, suggest, undo, withPending } from "./lib/reviewers.js";
import { KEY_BRANCH_REQ, agentIn, listRepos, openBranch, pullCheckout, shipPath, shipStory, shipTicket, showCheckout, ships, shownCheckout, tidyShips } from "./lib/branches.js";
import { AGENT, reposFor } from "./lib/ship.js";

const MOD = "github-prs";
const VERSION = "0.4.0";       // bump with each release tag; the card offers newer GitHub releases
const REPO = "geiratli/herdr-github-prs";
const avatarPath = (login) => `data/${MOD}/avatars/${login}.png`;
const KEY_REQ = `${MOD}.request`;  // the click menu asks the bar (which lives on) to do the work
const KEY_BEAT = `${MOD}.menu-beat`;
const KNOWN_AGENTS = "new-menu.agents"; // what Herdr's own new-tab menu last found, per machine ("" = this one)
const REPOS_SHOWN = 8; // in a ticket's ship menu; typing filters the rest
const TICKET_W = 620, SCROLL_STEP = 48; // px: an open ticket, and what ↑ and ↓ scroll it by
const WIDE_MIN = 600; // px: an open ticket or PR gets no narrower, and covers its own column instead
const PAGE_KEYS = { space: 8, pagedown: 8, pageup: -8 }; // in those steps
const EVERY_CHOICES = [1, 3, 5, 10, 30]; // minutes between fetches, as offered in settings
const COOLDOWN = 15 * 1000;    // ms, manual refresh
const PANEL_W = 600;
const MENU_W = 260;
const CARD_MARGIN = 54, CARD_TOP = 36; // estimates for opening the menu from the keyboard: the card's gap to the window's right edge, and its top
const LIST_TOP = 56;            // card top → list top: border 1 + padding 10 + header 24 + gaps/rule 21
const MENU_SHIFT = 24;          // measured, not derived: below a top bar the popup landed ~24px right of where cardLeft says
const CARD_INSET = 12;          // card padding (10) + border (1) + row margin (1): row left edge → card left edge
const menuHeight = (rows) => Math.min(491, 90 + rows * 31); // browser, terminal, a fix when the PR has one (fixOf), then the agents
const UPDATED_READ = 5000;     // ms after "Update branch" before the rows are read again. A guess, not measured: long enough for GitHub to see the new commit; the usual refresh catches anything later
const MAX_LIST_H = 640;        // px; the list scrolls past this (a mod can't read the window height)
const HEAD_H = 24, ROW_H = 46, SECTION_GAP = 21; // estimates that size the list to its rows
const BOARD_W = 1400, BOARD_H = 440; // px: the board at its widest, and its columns' least height, so the row menu fits inside the card
const COL_W = 150, COL_EMPTY = 116, COL_GAP = 8; // px: a column's least width (the board scrolls sideways past it), an empty column, the gap between
const COL_HEAD = 28, CARD_H = 128; // px: a column's heading with its gap; a card's height before it has been measured
const HERE_EVERY = 30 * 1000;   // ms between re-reads of the shown space's ahead/behind (the ↓N pull button); a space switch re-reads at once
const OPEN_DELAY = 350;        // ms, so passing over the bar doesn't flash the card
const CLOSE_DELAY = 300;       // ms, lets the pointer cross from the bar to the card

const pill = (text, color, t) => div().flex_none().px(6).h(16).flex().items_center().rounded(8).bg(t.raised).text_size(10).text_color(color).child(text);
const ciColor = (ci, t) => ({ SUCCESS: t.ansi2 ?? t.done, FAILURE: t.ansi1 ?? t.blocked, ERROR: t.ansi1 ?? t.blocked, PENDING: t.ansi3 ?? t.done, EXPECTED: t.ansi3 ?? t.done })[ci] ?? t.border;
const rule = (t) => div().h(1).bg(t.border).flex_none();
// A reviewer's verdict, as the badge on their avatar and in words. A colour alone can't tell them apart, so each has a mark too.
const VERDICT = {
  APPROVED: { word: "approved", glyph: "✓", color: (t) => t.ansi2 ?? t.done },
  CHANGES_REQUESTED: { word: "changes asked", glyph: "✕", color: (t) => t.ansi1 ?? t.blocked },
  PENDING: { word: "waiting", glyph: "", color: (t) => t.ansi3 ?? t.done }, // drawn as a ring
  COMMENTED: { word: "commented", glyph: "", color: (t) => t.muted },
  DISMISSED: { word: "dismissed", glyph: "", color: (t) => t.muted },
};
const FOCUS_W = 104; // px for the threads and reviewers chips at a row's right, so they line up from row to row
const KEY_REVIEWERS = `${MOD}.menu-reviewers`; // the bar → the reviewer popup: that PR's reviewers, with the changes waiting
const REV_HEAD = 26, REV_ROW = 31; // px: the menu's "Reviewers" heading; a reviewer row (as tall as the other menu rows)
const reviewersH = (n) => REV_HEAD + (n + 1) * REV_ROW; // the heading, n rows (more scroll), the add row
const revPanelH = (n) => 10 + reviewersH(n); // the reviewer panel: that, in 5 px of padding all round
const CHIP_TO_CARD = 17; // px from a row's right chip to the card's right edge: row padding 6, card padding 10, border 1
const FAILED = { add: "ask {login} to review", again: "ask {login} to review again", remove: "take back the review request to {login}" };
// A small glyph button in a reviewer row (↻ ask again, × remove, Undo). It stops the click, so the row under it does nothing.
const rowButton = (id, text, tip, onClick, t) => div().id(id).flex_none().h(20).px(6).rounded(5).flex().items_center().text_size(11.5)
  .text_color(t.muted).tooltip(tip).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
  .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(text);
const iconButton = (id, icon, label, onClick, t, enabled = true) =>
  div().id(id).size(24).rounded(5).flex().items_center().justify_center().tooltip(label)
    .when(enabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx)))
    .child(svg(`mods/${MOD}/icons/${icon}.svg`).size(14).text_color(enabled ? t.muted : t.dim));

export default class GithubPrs extends View {
  init(_props, cx) {
    if (props()?.picker) { this.picker = new Picker(cx); return; }
    if (props()?.pr) return this.initMenu(cx);
    this.top = props()?.anchor === "top"; // layout prop: the block sits in the top bar, so everything opens downward
    this.reply = null;     // last raw GraphQL reply, so filter edits re-apply without a fetch
    this.avatars = new Set(); // logins whose avatar file exists
    this.accounts = [];    // gh logins on github.com, active first
    this.data = null;      // { review, mine, other, fix } once a fetch worked
    this.details = null;   // { me, byId }: each PR's reviewers, threads and base (lib/focus.js); null draws the rows as before
    this.issues = null;    // Jira: helpers/jira.py's { sites, issues }, once connected in settings and read
    this.jiraError = null; this.jiraBusy = false; this.signingIn = false;
    this.pending = [];     // reviewer changes from the row menu, waiting out their Undo or sent (lib/reviewers.js)
    this.people = new Map(); // repo → who can be asked to review there; loaded the first time the add field opens
    this.adding = null;    // the row menu's add field: the text typed so far, or null when it's closed
    this.popupPr = null;   // the PR whose reviewer popup is open, for KEY_REVIEWERS
    this.revPr = null;     // top bar: the PR whose reviewer panel is drawn left of the card (as the menu is)
    this.finished = [];    // worktrees we made whose PR is merged or closed
    this.error = null;     // last failure, shown dim; the old data stays
    this.busy = false;
    this.fetchedAt = 0;
    this.panel = "list";   // or "settings"
    this.open = false;     // is the card showing (we drive a Popover by hand: a HoverCard can't be held open)
    this.over = { trigger: false, card: false };
    this.seq = 0;          // bumps on every hover change, so stale timers do nothing
    this.keepOpenUntil = 0; // the click that opens the account panel also toggles the popover: ignore that close
    // Enter never arrives as a plain key press (something earlier takes it), so it is bound as an action in the card's own context.
    // So is Esc: the popover would close the whole card, where onKey goes one step back.
    cx.bind_keys([
      { keystroke: "enter", action: "gp-enter", context: "GithubPrsCard" },
      { keystroke: "escape", action: "gp-escape", context: "GithubPrsCard" },
      { keystroke: "shift-enter", action: "gp-reviewers", context: "GithubPrsCard" }, // the selected PR's reviewers
    ]);
    this.handle = cx.focus_handle(); // keyboard: the card takes it when opened with the key (keys.json → github-prs.toggle)
    this.scroll = ScrollHandle.new();
    this.colScroll = Object.fromEntries(STAGES.map((s) => [s.id, ScrollHandle.new()])); // the board: this.scroll moves it sideways, these move each column
    this.partOf = new Map(); // row key → index of its row in the list, to scroll the selection into view
    this.keyOf = new Map();  // row element → its key, while the card is built (fills partOf)
    this.kbd = false;      // opened with the key: stays until Escape, a pick, or a click outside
    this.selKey = null;    // keyboard selection (PR url or clean:<path>, so it survives a refresh)
    this.query = "";       // the search typed while the card has the keyboard; emptied when the card closes
    this.only = null;      // a quick filter from a section's pill: "review", "mine", "fix", "ready", "answer" or "other"; also emptied on close
    this.foldDrafts = true; // My PRs grouped by turn: the Drafts group starts folded; a click on its heading opens it
    this.cleaning = new Set(); // worktree paths currently being removed (avoids double-triggering)
    this.ticket = null;    // the Jira ticket open over the board: { t, card, story, menu, agent, repos, query }. `story`: the ticket whose
                           // sub-task it is; `menu`: its ship menu shows instead of the text; `agent` once picked
    this.texts = new Map(); // ticket key or PR url → { at, data, error, busy }: what helpers/jira.py issue printed, or the PR's { text }
    this.textScroll = ScrollHandle.new(); this.textH = 0;
    this.shipScroll = ScrollHandle.new(); // the ship menu
    this.menuPr = null;    // keyboard: the PR whose action menu is drawn left of the card (top bar)
    this.at = 0;           // highlighted row in that menu
    this.atId = null;      // and its id, so the highlight follows the row when the list changes (syncAt)
    this.sizes = new Map(); // PR url → measured row height
    this.rowY = new Map();  // PR url → row top, from the top of the list (walked while the card is built)
    this.cursor = 0; this.seen = 0; this.cardH = 0;
    this.agents = shared(KNOWN_AGENTS)?.[""] ?? [];
    this.pinMenu = false;  // the click menu is open: the card stays until something is picked
    this.latest = null;    // newest release tag on GitHub, when it's newer than VERSION
    this.updating = false;
    this.fixing = new Set(); // PR urls whose fix is under way: "Update branch" on its way to GitHub, or a checkout opening for an agent
    // Comma-separated "org" or "org/repo" lists; saved as you type.
    const list = (key) => {
      const st = InputState.new({ placeholder: "acme, acme/widgets", value: prefs()[key].join(", ") });
      st.on("change", () => { setShared(KEY_PREFS, { ...prefs(), [key]: parseList(st.value()) }); this.apply(); cx.notify(); });
      return st;
    };
    this.includeInput = list("include");
    this.excludeInput = list("exclude");
    this.seenReq = shared(KEY_REQ)?.at ?? 0;
    this.seenBranchReq = shared(KEY_BRANCH_REQ)?.at ?? 0;
    this.fetch(cx);
    this.checkUpdate(cx);
    cx.timer.every(6 * 60 * 60 * 1000, (cx) => this.checkUpdate(cx));
    cx.timer.every(1000, (cx) => this.flushReviewers(cx)); // here, not in a click: the send outlives the menu
    cx.timer.every(60 * 1000, (cx) => { if (Date.now() - this.fetchedAt >= prefs().everyMin * 60 * 1000) this.fetch(cx); });
    this.here = null;      // the shown space's checkout: { path, label, ahead, behind } (lib/branches.js shownCheckout)
    this.hereKey = null;   // the shown space and its folder when last checked; render() re-checks when it changes
    this.checking = false; this.recheck = false; this.pulling = false;
    cx.timer.every(HERE_EVERY, (cx) => this.checkHere(cx)); // local refs also move on a commit or fetch made elsewhere
    cx.timer.every(400, () => { if (this.kbd && this.panel === "list" && !this.menuUp() && !this.handle.is_focused()) this.handle.focus(); }); // back from the menu
    cx.spawn(async (cx) => { for (;;) { const c = await nextCommand(); if (c === "toggle") this.toggleKeyboard(cx); else if (c === "branches") this.openPicker(cx); } });
  }

  // ---------- pull the shown space ----------

  // Re-read the shown space's ahead/behind (local refs only); redraw when it changed.
  // One at a time: a call during a check runs once more after it, so a slow repo still gets its answer.
  // `cx` must outlive the call (from init, cx.spawn or cx.timer): it's used after the await.
  checkHere(cx) {
    if (this.checking) { this.recheck = true; return Promise.resolve(); }
    this.checking = true; this.recheck = false;
    return shownCheckout().catch(() => null).then((c) => {
      this.checking = false;
      if (JSON.stringify(c) !== JSON.stringify(this.here)) { this.here = c; cx.notify(); }
      if (this.recheck) return this.checkHere(cx);
    });
  }

  // render() runs when spaces or panes change: re-check right away when the shown space or its folder did.
  watchHere(cx) {
    const s = spaces().find((x) => x.active);
    const key = s ? `${s.id}\t${spaceCwd(s, panes())}` : "";
    if (key !== this.hereKey) { this.hereKey = key; cx.spawn(async (cx) => this.checkHere(cx)); } // render's cx ends with it
  }

  pullHere(cx) { // cx: as for checkHere
    const c = this.here;
    if (!c || this.pulling) return Promise.resolve();
    this.pulling = true; cx.notify();
    return pullCheckout(c).finally(() => { this.pulling = false; cx.notify(); return this.checkHere(cx); });
  }

  // The PR card draws above dialogs, so it closes first.
  closeCard(cx) {
    this.seq++; this.over = { trigger: false, card: false };
    this.open = false; this.kbd = false; this.panel = "list"; this.menuPr = null; this.ticket = null;
    cx?.notify();
  }

  openPicker(cx) {
    this.closeCard(cx);
    openOverlay({ mod: MOD, kind: "dialog", width: 580, height: 540, props: { picker: true } });
  }

  clean(w, cx) {
    if (this.cleaning.has(w.path)) return;
    this.cleaning.add(w.path);
    cx.spawn(async (cx) => {
      try {
        if (await removeWorktree(w, () => this.closeCard(cx))) {
          this.finished = this.finished.filter((x) => x.path !== w.path);
          if (this.selKey === cleanKey(w)) this.selKey = this.flat()[0]?.key ?? null;
          cx.notify();
        }
      } finally {
        this.cleaning.delete(w.path);
      }
    });
  }

  // ---------- keyboard ----------

  isNarrowed() { return this.query.trim() !== "" || !!this.only; }
  isBoard() { return prefs().view === "board"; }
  shown() { return this.data && narrow(this.data, this.query, this.only, !this.isBoard() && this.foldDrafts && !!this.data.grouped); } // the card's lists; this.data stays whole for the chip
  columns() { return this.data ? columnsOf(this.shown(), this.isNarrowed() ? [] : this.finished) : []; }
  flat() { return this.isBoard() ? this.columns().flatMap((c) => c.items) : navigable(this.shown(), this.finished, this.isNarrowed()); } // the order the card shows

  // Scroll the selection into view. The board: its column sideways, then the card within the column.
  reveal() {
    if (!this.isBoard()) return this.scroll.scroll_to_item(this.partOf.get(this.selKey) ?? 0);
    const col = this.columns().find((c) => c.items.some((x) => x.key === this.selKey));
    if (!col) return;
    this.scroll.scroll_to_item(this.boardCols().findIndex((c) => c.id === col.id));
    this.colScroll[col.id].scroll_to_item(col.items.findIndex((x) => x.key === this.selKey));
  }

  setView(view, cx) {
    setShared(KEY_PREFS, { ...prefs(), view });
    this.only = null; this.menuPr = null; this.ticket = null; this.revPr = null; this.adding = null; // the board has no quick filters
    if (!this.flat().some((x) => x.key === this.selKey)) this.selKey = startKey(this.flat(), this.here); // a draft the list folds away
    cx.notify();
  }

  toggleKeyboard(cx) {
    if (this.open && this.kbd) return this.closeKeyboard(cx);
    this.kbd = true; this.open = true; this.panel = "list";
    this.menuPr = null; this.ticket = null; this.revPr = null; this.adding = null; // not every close clears these: each open starts on the list
    this.selKey = startKey(this.flat(), this.here);
    this.reveal();
    this.grab(cx);
    cx.notify();
  }

  // Take the keyboard once the card (or its next panel) has been drawn; retry, as the popover may settle after us.
  // Every open does this, by hover too, so typing goes to the search box at once.
  grab(cx) {
    for (const ms of [80, 300, 700]) cx.timer.after(ms, () => { if (this.open && this.panel === "list" && !this.menuUp() && !this.handle.is_focused()) this.handle.focus(); });
  }

  closeKeyboard(cx) { this.kbd = false; this.open = false; this.panel = "list"; this.menuPr = null; this.ticket = null; this.revPr = null; this.adding = null; cx.notify(); }

  // The search and the quick filter narrow the list and select the first match; the arrows, Enter and Esc work as before.
  // Like a click in the card, this keeps a card opened by hover open until Esc or a click outside.
  narrowTo(query, only, cx) {
    this.query = query; this.only = only; this.kbd = true; this.menuPr = null; this.ticket = null; this.revPr = null;
    this.selKey = this.flat()[0]?.key ?? null;
    if (this.isBoard()) this.reveal(); else this.scroll.scroll_to_item(0);
    cx.notify();
  }

  onKey(e, cx) {
    if (e.key === "enter" && e.modifiers?.shift) return this.reviewersKey(cx); // in case Shift+Enter arrives as a key press too
    const q = this.menuPr || this.revPr || this.ticket ? null : typed(this.query, e);
    if (q !== null) return this.narrowTo(q, this.only, cx);
    if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
    if (this.menuPr) return this.menuKey(e, cx);
    if (this.ticket) return this.ticketKey(e, cx);
    if (this.revPr) return this.revKey(e, cx);
    const list = this.flat();
    const i = list.findIndex((x) => x.key === this.selKey);
    if (this.isBoard() && ["down", "up", "left", "right"].includes(e.key)) {
      if (!this.kbd) { this.kbd = true; return cx.notify(); } // as in the list, below
      this.selKey = arrowKey(this.columns(), this.selKey, e.key);
      this.reveal();
    } else if (e.key === "down" || e.key === "up") {
      if (!this.kbd) { this.kbd = true; return cx.notify(); } // a key keeps a card opened by hover open; the first arrow shows the selection
      if (!list.length) return;
      const n = i < 0 ? 0 : (i + (e.key === "down" ? 1 : list.length - 1)) % list.length;
      this.selKey = list[n].key;
      this.reveal();
    } else if (i >= 0 && list[i].kind === "clean" && e.key === "enter") {
      if (!this.kbd) { this.kbd = true; return cx.notify(); } // it removes, so a card opened by hover shows the selection first
      return this.clean(list[i].item, cx);
    } else if (i >= 0 && list[i].kind === "ticket" && e.key === "enter") {
      this.kbd = true;
      this.ticketFor(list[i].item, cx);
    } else if (i >= 0 && list[i].kind === "pr" && (e.key === "enter" || e.key === (this.top ? "left" : "right"))) {
      this.kbd = true;
      this.menuFor(list[i].item, cx); // the arrow toward the side the menu opens on, or Enter
    } else if (e.key === "escape") return this.query || this.only ? this.narrowTo("", this.query ? this.only : null, cx) : this.closeKeyboard(cx); // Esc empties the search, then the quick filter, then closes
    else return;
    cx.notify();
  }

  // Top bar: the menu is drawn inside the card's popover, left of the card, so it needs no screen coordinates.
  // Bottom bar: a popup right of the card, as with a click. The board fills the window's width, so with either bar it
  // draws the menu over itself, beside the PR's column (placeSide).
  drawsMenu() { return this.top || this.isBoard(); }
  menuFor(pr, cx) {
    if (!this.drawsMenu()) return this.openMenu(pr, this.cardLeft ?? (this.vw || 1200) - PANEL_W - CARD_MARGIN, (this.vh || 800) - 60, 28);
    this.menuPr = pr; this.ticket = null; this.revPr = null; this.at = 0; this.atId = null; this.adding = null;
    // the cached list shows at once; Herdr's fresh one replaces it
    knownAgents().then((a) => { this.agents = a; cx.notify(); }).catch(() => {});
    if (this.isBoard()) { this.textH = 0; this.textScroll.scroll_to_item(0); this.loadBody(pr, cx); }
    cx.notify();
  }

  // On the board: the PR's description, with the menu to its right.
  prPanel(pr, rows, t) {
    return [
      h_flex().flex_none().px(9).pt(6).gap(8).items_center().text_size(11).text_color(t.dim)
        .child(div().min_w(0).truncate().child(`${pr.repo.split("/").pop()}#${pr.number}`))
        .when(!!pr.focus, (e) => e.children(this.metaBits(pr, "review", t))),
      div().flex_none().px(9).pb(4).text_size(14.5).font_semibold().whitespace_normal().child(pr.title),
      rule(t),
      h_flex().flex_1().min_h(0).items_stretch().gap(5)
        .child(this.textArea(pr.url, t))
        .child(div().flex_none().w(1).bg(t.border))
        .child(v_flex().flex_none().w(MENU_W - 20).min_h(0).children(this.menuChildren(pr, rows, t).slice(1))), // 1: its title line
      rule(t),
      div().flex_none().px(9).py(3).truncate().text_size(10.5).text_color(t.dim).child("\u2191\u2193 choose \u00b7 space, page up/down scroll \u00b7 \u2190\u2192 other PRs \u00b7 esc back"),
    ];
  }

  // \u2190 or \u2192 with a ticket or PR open: the next one of its `kind` on the board.
  openNext(kind, key, by, cx) {
    const list = this.flat().filter((x) => x.kind === kind);
    const to = list[list.findIndex((x) => x.key === key) + by];
    if (!to) return;
    this.selKey = to.key; this.reveal();
    if (kind === "pr") this.menuFor(to.item, cx); else this.ticketFor(to.item, cx);
  }

  menuRun(extra) { setShared(KEY_REQ, { at: Date.now(), pr: this.menuPr, ...extra }); } // render() sees the request and closes the card

  // `fix(kind)` runs the PR's fix (fixOf). Its row comes after the terminal, not first: Enter on a fresh menu still opens
  // the browser, so two Enters never push to a branch. "r" or "u" reaches it at once.
  // `review(cx)`: the reviewer panel with its add field open; null while the PR's details aren't in.
  menuRows(pr, agents, t, open, browser, fix, review = null) {
    const kind = fixOf(pr);
    const resolver = kind === "resolve" ? resolveAgent(agents) : null;
    const fixRow = kind === "update" ? { id: "gp-update", icon: svg(`mods/${MOD}/icons/refresh.svg`).size(14).text_color(t.foreground), name: "Update branch", hint: "u", run: () => fix("update") }
      : resolver ? { id: "gp-resolve", icon: svg(`mods/${MOD}/icons/refresh.svg`).size(14).text_color(t.foreground), name: `Resolve with ${resolver.name}`, hint: "r", run: () => fix("resolve") }
      : null;
    return [
      { id: "gp-browser", icon: svg(`mods/${MOD}/icons/github.svg`).size(14), name: "Open in browser", hint: "b", run: browser },
      { id: "gp-terminal", icon: svg("icons/shell.svg").size(14), name: "Terminal in checkout", hint: "t", run: () => open(null) },
      ...(fixRow ? [fixRow] : []),
      ...(review ? [{ id: "gp-add-reviewer", icon: div().w(14).text_color(t.foreground).child("+"), name: "Add a reviewer", hint: "a", run: review }] : []),
      ...agents.map((a, i) => ({ id: `gp-${a.key}`, agent: true, icon: a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14), name: a.name, hint: i < 9 ? String(i + 1) : "", run: () => open(a) })),
    ];
  }

  // The menu's rows: title, browser, terminal, the fix if any, agents. `rows` as from menuRows.
  menuChildren(pr, rows, t) {
    const row = (r, i) => this.menuRow(r.id, r.icon, r.name, r.hint, r.run, t).when(i === this.at, (e) => e.bg(t.selected));
    const first = rows.findIndex((r) => r.agent);
    const head = first < 0 ? rows.length : first;
    return [
      div().px(9).pt(6).pb(4).text_size(11).text_color(t.dim).truncate().child(`${pr.repo.split("/").pop()}#${pr.number} · ${pr.title}`),
      ...rows.slice(0, head).map(row),
      div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child("Start an agent in the checkout"),
      v_flex().flex_1().min_h(0).overflow_y_scrollbar().children(rows.slice(head).map((r, i) => row(r, i + head))),
    ];
  }

  inlineMenuRows(t) {
    const pr = this.menuPr;
    const open = (a) => this.menuRun({ agent: a ? { name: a.name, run: a.run, key: a.key } : null });
    const review = this.reviewersOf(pr) ? (cx) => { this.reviewersFor(pr, cx); this.revMenu(pr)?.openAdd(cx); } : null;
    return this.menuRows(pr, this.agents.filter((a) => a.installed), t, open, () => this.menuRun({ browser: true }), (fix) => this.menuRun({ fix }), review);
  }

  menuKey(e, cx) {
    const rows = this.inlineMenuRows(theme());
    if (e.key === "down" || e.key === "up") this.at = (this.at + (e.key === "down" ? 1 : rows.length - 1)) % rows.length;
    else if (e.key === "enter") return rows[this.at]?.run(cx);
    else if (this.isBoard() && PAGE_KEYS[e.key]) this.scrollText(PAGE_KEYS[e.key]);
    else if (this.isBoard() && (e.key === "left" || e.key === "right")) return this.openNext("pr", this.menuPr.url, e.key === "right" ? 1 : -1, cx);
    else if (this.sideBacks().includes(e.key)) this.menuPr = null; // back to the card
    else { const r = rows.find((x) => x.hint === e.key); if (r) return r.run(cx); }
    cx.notify();
  }

  sideBacks() { return this.isBoard() ? ["left", "right", "escape"] : ["right", "escape"]; } // the keys that leave a menu drawn in the card

  // ---------- a ticket, open over the board ----------

  // Its text, sub-tasks and latest comments, with Ship at the bottom: pick an agent, then the repo. With sub-tasks, a lead agent takes them all, or you ship one.
  ticketFor(t, cx, story = null) {
    this.menuPr = null; this.revPr = null; this.at = 0; this.textH = 0;
    this.ticket = { t, card: this.selKey, story, menu: false, agent: null, repos: null, query: "" };
    this.textScroll.scroll_to_item(0);
    knownAgents().then((a) => { this.agents = a; cx.notify(); }).catch(() => {});
    this.loadText(t, cx);
    cx.notify();
  }

  loadText(t, cx) { this.loadInto(t.key, async () => JSON.parse(await this.jira(["issue", t.url], 60000)), cx); }

  loadBody(pr, cx) {
    this.loadInto(pr.url, async () => {
      const r = await gh(["pr", "view", String(pr.number), "-R", pr.repo, "--json", "body"], { timeout: 30000 });
      if (r.code !== 0) throw new Error((r.stderr || "gh failed").trim().split("\n")[0]);
      return { text: cleanBody(JSON.parse(r.stdout).body) };
    }, cx);
  }

  // `read()`'s answer into this.texts, unless it is under a minute old.
  loadInto(key, read, cx) {
    const had = this.texts.get(key);
    if (had?.busy || (had?.data && Date.now() - had.at < 60000)) return;
    this.texts.set(key, { ...had, busy: true });
    cx.spawn(async (cx) => {
      let got;
      try { got = { at: Date.now(), data: await read() }; }
      catch (e) { got = { ...had, error: `${e?.message ?? e}${e?.ended ? ". Connect again in \u2699" : ""}` }; } // an older text stays
      this.texts.set(key, got);
      cx.notify();
    });
  }

  subTicket(s) { // a story's sub-task as a ticket of its own
    const { t } = this.ticket;
    return { ...s, url: t.url.replace(/[^/]+$/, s.key), subs: [], left: [] };
  }

  openInJira(cx) { exec("open", [this.ticket.t.url]).catch(() => {}); this.closeKeyboard(cx); }

  // The bottom's main button, and Enter: the agent already on it, else the ship menu.
  ticketGo(cx) {
    const at = shipPath(this.ticket.t.key);
    if (at) { this.closeKeyboard(cx); return showCheckout(at); }
    this.ticket.menu = true; this.at = 0;
    cx.notify();
  }

  // One step out: the repos, the agents, the sub-task, the ticket.
  ticketBack(cx) {
    const k = this.ticket;
    if (k.agent) { k.agent = null; k.query = ""; this.at = 0; }
    else if (k.menu) k.menu = false;
    else if (k.story) return this.ticketFor(k.story, cx);
    else this.ticket = null;
    cx.notify();
  }

  // The ship menu's rows: the repos once an agent is picked, else the agents, and a story's sub-tasks that are left. `head`: a heading above the row.
  ticketRows(t) {
    const k = this.ticket;
    if (k.agent) return fuzzy(k.repos ?? [], k.query, (r) => r.name).slice(0, REPOS_SHOWN)
      .map((r) => ({ id: `gp-repo-${r.path}`, icon: svg("mods/workspace-chrome/branch.svg").size(13).text_color(t.muted), name: r.name, hint: "", run: (cx) => this.ship(r, cx) }));
    const subs = k.t.left ?? [];
    const free = subs.filter((s) => !shipPath(s.key));
    const agents = subs.length && free.length < 2 ? [] : this.agents.filter((a) => a.installed).map((a, i) => ({ id: `gp-ship-${a.key}`, icon: a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14), name: a.name, hint: i < 9 ? String(i + 1) : "",
      head: i ? null : subs.length ? `Ship ${free.length} sub-tasks, across repos, with a lead agent` : "Ship it with",
      run: (cx) => (subs.length ? this.shipLead(a, free, cx) : this.shipWith(a, cx)) }));
    return [...agents, ...subs.map((s, i) => ({ id: `gp-sub-${s.key}`, icon: div().w(14).text_color(t.foreground).child(shipPath(s.key) ? "\u2192" : "\u00b7"), name: s.title, hint: s.key, head: i ? null : agents.length ? "Or only one sub-task" : "Ship a sub-task",
      run: (cx) => { this.ticketFor(this.subTicket(s), cx, k.t); if (!shipPath(s.key)) this.ticketGo(cx); } }))];
  }

  ticketMenu(t) {
    const k = this.ticket;
    const rows = this.ticketRows(t);
    const dim = (text) => div().flex_none().px(9).pt(6).pb(4).text_size(11).text_color(t.dim).truncate().child(text);
    return v_flex().id("gp-ticket-rows").track_scroll(this.shipScroll).flex_1().min_h(0).overflow_y_scroll()
      .when(!!k.agent, (e) => e.child(dim(k.query ? `Repo: ${k.query}` : `Ship with ${k.agent.name}, in which repo? Type to filter`)))
      .when(!!k.agent && !rows.length, (e) => e.child(dim(!k.repos ? "Looking for your repos\u2026" : "No repo matches. Git folders are set in \u2699")))
      .children(rows.flatMap((r, i) => [...(r.head ? [dim(r.head)] : []), this.menuRow(r.id, r.icon, r.name, r.hint, r.run, t).when(i === this.at, (e) => e.bg(t.selected))]));
  }

  // Formatted text, whose links open in the browser.
  rich(id, x) {
    return (x.html ? TextView.html(id, x.text) : TextView.markdown(id, x.text).raw_html(false))
      .on_link_click((url) => { if (/^(https?|mailto):/i.test(url)) exec("open", [url]).catch(() => {}); });
  }

  // this.texts' text for `key`, scrollable, with what `more(body)` adds below it. The markers are what the keys scroll to: a
  // handle can only reveal a child.
  textArea(key, t, more = (body) => body) {
    const { data, error, at } = this.texts.get(key) ?? {};
    const dim = (text) => div().text_size(11.5).text_color(t.dim).whitespace_normal().child(text);
    const body = v_flex().w_full().px(9).pb(12).gap(6).on_size_change((sz, cx) => { const h = sz.height / this.zoom(); if (Math.abs(h - this.textH) > 1) { this.textH = h; cx.notify(); } })
      .when(!!error, (e) => e.child(dim(`Couldn't read the text: ${error}`).text_color(t.ansi1 ?? t.blocked)))
      .when(!data && !error, (e) => e.child(dim("Reading\u2026")))
      .when(!!data, (e) => e.child(data.text.trim() ? this.rich(`gp-text-${key}-${at}`, data) : dim("No description.")));
    return div().id("gp-text").relative().track_scroll(this.textScroll).flex_1().min_w(0).min_h(0).overflow_y_scroll().child(more(body))
      .children(Array.from({ length: Math.floor(this.textH / SCROLL_STEP) }, (_, i) => div().absolute().left(0).top(i * SCROLL_STEP).w(1).h(1)));
  }

  // The ticket's text, sub-tasks and comments.
  ticketText(t) {
    const { t: k } = this.ticket;
    const { data, at } = this.texts.get(k.key) ?? {};
    const head = (text) => div().pt(10).text_size(11).font_semibold().text_color(t.dim).child(text);
    const open = new Set((k.left ?? []).map((s) => s.key));
    return this.textArea(k.key, t, (body) => body
      .when(k.subs.length > 0, (e) => e.child(head(`Sub-tasks \u00b7 ${k.done ?? 0} of ${k.subs.length} done`)).children(k.subs.map((s) =>
        h_flex().id(`gp-ticket-sub-${s.key}`).mx(-6).px(6).py(3).gap(8).items_center().rounded(5).cursor_pointer().hover((h) => h.bg(t.hover))
          .on_click((_e, cx) => this.ticketFor(this.subTicket(s), cx, k))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(s.key)).child(div().flex_1().min_w(0).truncate().child(s.title))
          .children(this.agentPill(ships()[s.key]?.path, t))
          .child(pill(s.category === "done" || open.has(s.key) ? s.status : "In PR", s.category === "done" ? t.done : t.dim, t)))))
      .when(!!data?.comments.length, (e) => e.child(head(data.total > data.comments.length ? `Latest ${data.comments.length} of ${data.total} comments` : "Comments, newest first"))
        .children(data.comments.map((c, i) => v_flex().gap(2).pt(i ? 6 : 0)
          .child(h_flex().gap(6).text_size(11).child(div().font_semibold().child(c.by)).child(div().text_color(t.dim).child(`${ago(c.at)} ago`)))
          .child(this.rich(`gp-comment-${k.key}-${at}-${i}`, c))))));
  }

  scrollText(steps) {
    const y = this.textScroll.offset().y, h = this.textScroll.viewport_size().height;
    const last = Math.floor(this.textH / SCROLL_STEP);
    const to = steps > 0 ? Math.floor((y + h) / SCROLL_STEP) + steps : Math.ceil(y / SCROLL_STEP) + steps;
    this.textScroll.scroll_to_item(1 + Math.max(0, Math.min(last - 1, to))); // 1: the text itself is the first child
  }

  ticketPanel(t) {
    const k = this.ticket;
    const { data } = this.texts.get(k.t.key) ?? {};
    const who = data ? data.assignee || "Unassigned" : k.t.assigned === false ? "Unassigned" : "";
    const at = shipPath(k.t.key);
    const button = (id, text, hint, go, main) => h_flex().id(id).flex_none().h(26).px(9).gap(8).items_center().rounded(6).border(1).cursor_pointer()
      .border_color(main ? t.accent : t.border).text_color(main ? t.accent : t.foreground).hover((s) => s.bg(t.hover)).on_click((_e, cx) => go(cx))
      .child(text).child(div().text_size(11).text_color(t.dim).child(hint));
    return [
      h_flex().flex_none().px(9).pt(6).gap(8).items_center().text_size(11).text_color(t.dim)
        .when(!!k.story, (e) => e.child(div().id("gp-ticket-story").cursor_pointer().text_color(t.accent).child(`\u2039 ${k.story.key}`).on_click((_e, cx) => this.ticketFor(k.story, cx))))
        .child(k.t.key).child(k.t.type).child(pill(k.t.status, t.dim, t)).child(div().min_w(0).truncate().child(who)).children(this.agentPill(at, t)),
      div().flex_none().px(9).pb(4).text_size(14.5).font_semibold().whitespace_normal().child(k.t.title),
      rule(t),
      k.menu ? this.ticketMenu(t) : this.ticketText(t),
      rule(t),
      h_flex().flex_none().px(5).py(3).gap(6).items_center()
        .child(k.menu ? button("gp-ticket-back", "Back", "esc", (cx) => this.ticketBack(cx))
          : button("gp-ticket-go", at ? (agentIn(at) ? "Go to its agent" : "Open its checkout") : "Ship it with\u2026", "\u21b5", (cx) => this.ticketGo(cx), true))
        .when(!k.menu, (e) => e.child(button("gp-ticket-open", "Open in Jira", "b", (cx) => this.openInJira(cx))))
        .child(div().flex_1())
        .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(k.menu ? "\u2191\u2193 choose" : "\u2191\u2193 scroll \u00b7 \u2190\u2192 other tickets \u00b7 esc back")),
    ];
  }

  ticketKey(e, cx) {
    const k = this.ticket;
    if (!k.menu) {
      const steps = { down: 1, up: -1, ...PAGE_KEYS }[e.key];
      if (steps) this.scrollText(steps);
      else if (e.key === "enter") return this.ticketGo(cx);
      else if (e.key === "b") return this.openInJira(cx);
      else if (e.key === "escape") return this.ticketBack(cx);
      else if (e.key === "left" || e.key === "right") return this.openNext("ticket", k.card, e.key === "right" ? 1 : -1, cx);
      return cx.notify();
    }
    const rows = this.ticketRows(theme());
    const text = k.agent ? typed(k.query, e) : null;
    if (e.key === "down" || e.key === "up") { 
      if (rows.length) this.at = (this.at + (e.key === "down" ? 1 : rows.length - 1)) % rows.length;
      this.shipScroll.scroll_to_item(this.at + (k.agent ? 1 : rows.slice(0, this.at + 1).filter((r) => r.head).length)); // past the headings
    } else if (e.key === "enter") return rows[this.at]?.run(cx);
    else if (text !== null) { k.query = text; this.at = 0; }
    else if (this.sideBacks().includes(e.key)) return this.ticketBack(cx);
    else { const r = rows.find((x) => x.hint && x.hint === e.key); if (r) return r.run(cx); }
    cx.notify();
  }

  shipWith(agent, cx) {
    const k = this.ticket;
    k.agent = agent; k.query = ""; this.at = 0;
    cx.notify();
    cx.spawn(async (cx) => {
      try { k.repos = reposFor(k.t, await listRepos()); } catch { k.repos = []; }
      cx.notify();
    });
  }

  reviewerFor(agent) { return this.agents.find((a) => a.installed && a.key === prefs().reviewer) ?? agent; }

  shipLead(agent, subs, cx) {
    const { t } = this.ticket;
    this.closeKeyboard(cx);
    if (this.fixing.has(t.key)) return; // a second press while it starts
    this.fixing.add(t.key);
    cx.spawn(async (cx) => {
      await shipStory(t, subs, agent, this.reviewerFor(agent));
      this.fixing.delete(t.key);
      this.apply(); cx.notify();
    });
  }

  ship(repo, cx) {
    const { t, agent } = this.ticket;
    this.closeKeyboard(cx);
    if (this.fixing.has(t.key)) return; // a second press while the worktree is made
    this.fixing.add(t.key);
    cx.spawn(async (cx) => {
      await shipTicket(t, repo, agent, this.reviewerFor(agent));
      this.fixing.delete(t.key);
      this.apply(); cx.notify();
    });
  }

  revKey(e, cx) {
    const rev = this.revMenu(this.revPr);
    if (!rev || this.revKeys(e, this.revRows(rev), rev, this.sideBacks(), cx) === "back") { this.revPr = null; this.adding = null; }
    cx.notify();
  }

  // The highlight follows its row by id, so a list that re-sorts or shrinks under it (a refresh, a sent change) never
  // moves it onto another person. If its row is gone, it stays at the same place, kept in range. Not while adding:
  // then `this.at` counts the suggestions.
  syncAt(rows) {
    const k = this.atId ? rows.findIndex((r) => r.id === this.atId) : -1;
    this.at = k >= 0 ? k : Math.max(0, Math.min(this.at, rows.length - 1));
    this.atId = rows[this.at]?.id ?? null;
  }

  // Keys in the reviewer panel, the same in the card (top bar) and the popup (bottom bar). `backs`: the keys that leave it.
  // The add field takes all typing while it's open. Backspace has one job in each place: in the field it deletes a
  // letter; on a reviewer row it removes (or undoes).
  revKeys(e, rows, rev, backs, cx) {
    if (rev.adding != null) {
      const sug = rows.filter((r) => r.kind === "suggest");
      if (e.key === "escape") return rev.closeAdd(cx);
      if (e.key === "down" || e.key === "up") { if (sug.length) this.at = (this.at + (e.key === "down" ? 1 : sug.length - 1)) % sug.length; return; }
      if (e.key === "enter") { const login = sug[this.at]?.login ?? rev.adding.trim(); return isLogin(login) ? rev.add(login, cx) : undefined; }
      const q = typed(rev.adding, e);
      if (q !== null) rev.type(q, cx);
      return;
    }
    this.syncAt(rows);
    const r = rows[this.at];
    if (e.key === "down" || e.key === "up") { this.at = (this.at + (e.key === "down" ? 1 : rows.length - 1)) % rows.length; this.atId = rows[this.at]?.id; }
    else if (e.key === "enter") r?.run?.(cx);
    else if (e.key === "backspace" || e.key === "delete") r?.remove?.(cx);
    else if (backs.includes(e.key)) return "back";
  }

  // Card visibility: open after resting on the chip, close shortly after the pointer leaves both
  // chip and card, but never while the click menu or the settings panel is up.
  touch(cx) {
    const seq = ++this.seq;
    const over = () => this.over.trigger || this.over.card;
    if (over() && !this.open) {
      cx.timer.after(OPEN_DELAY, (cx) => {
        if (seq !== this.seq || !over()) return;
        this.open = true;
        this.menuPr = null; this.ticket = null; this.revPr = null; this.adding = null; // as toggleKeyboard
        this.selKey = startKey(this.flat(), this.here); // the hidden selection is a PR, so stray Enters can't remove a worktree
        this.reveal();
        this.grab(cx); cx.notify();
      });
    } else if (!over() && this.open) {
      const tryClose = (cx) => {
        if (seq !== this.seq || over()) return;
        if (this.menuUp() || this.kbd || this.panel !== "list") return cx.timer.after(600, tryClose); // look again later
        this.open = false; cx.notify();
      };
      cx.timer.after(CLOSE_DELAY, tryClose);
    }
  }

  // The click menu beats on a shared key while it lives; no beat for 1.5 s = it's gone (picked or dismissed).
  menuUp() { return this.pinMenu && Date.now() - (shared(KEY_BEAT) ?? 0) < 1500; }

  hover(which, on, cx) {
    this.over[which] = on;
    this.touch(cx);
  }

  apply() {
    if (!this.reply) return;
    this.data = withFocus(summarize(this.reply, prefs(), prefs().sort), this.details, Date.now(), prefs().sort);
    if (prefs().jira && this.issues) this.data.tickets = ticketsOf(this.issues.issues, [...this.data.review, ...this.data.mine, ...this.data.other], ships());
    const urls = new Set([...this.data.review, ...this.data.mine, ...this.data.other].map((p) => p.url));
    return urls;
  }

  setAccount(login, cx) {
    setShared(KEY_PREFS, { ...prefs(), account: login });
    this.reply = this.data = this.details = null;
    this.query = ""; this.only = null;
    this.pending = []; this.people.clear(); this.adding = null; this.revPr = null; // a change waiting would go out as the new account
    this.finished = [];
    this.fetchedAt = 0;
    this.busy = false;
    this.fetch(cx);
    cx.notify();
  }

  showAccounts(cx) {
    this.keepOpenUntil = Date.now() + 400;
    this.panel = "accounts"; this.open = true; cx.notify();
  }

  // Who the card is showing: the chosen login, else gh's active one.
  login() { return prefs().account || this.accounts[0] || "the active gh account"; }

  // ---------- Jira ----------

  // helpers/jira.py, which holds the sign-in. → what it printed; a failure throws its one line, `ended` when signed out.
  async jira(command, timeout) {
    const r = await exec("python3", [`${appHome()}/mods/${MOD}/helpers/jira.py`, ...[].concat(command)], { timeout });
    if (r.code !== 0) throw Object.assign(new Error((r.stderr || "Jira failed").trim().split("\n").pop()), { ended: r.code === 3 });
    return r.stdout;
  }

  fetchJira(cx) {
    if (!prefs().jira || this.jiraBusy) return;
    this.jiraBusy = true;
    cx.spawn(async (cx) => {
      try {
        this.issues = JSON.parse(await this.jira("issues", 90000));
        this.jiraError = null;
      } catch (e) { // the old tickets stay
        this.jiraError = `Jira: ${e?.message ?? e}${e?.ended ? ". Connect again in ⚙" : ""}`;
      }
      this.jiraBusy = false;
      this.apply(); cx.notify();
    });
  }

  connectJira(cx) {
    if (this.signingIn) return;
    this.signingIn = true; this.jiraError = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.jira("login", 300000);
        setShared(KEY_PREFS, { ...prefs(), jira: true });
        this.fetchJira(cx);
      } catch (e) { this.jiraError = `Jira: ${e?.message ?? e}`; }
      this.signingIn = false; cx.notify();
    });
  }

  disconnectJira(cx) {
    setShared(KEY_PREFS, { ...prefs(), jira: false });
    this.issues = null; this.jiraError = null;
    this.jira("logout", 30000).catch(() => {});
    this.apply(); cx.notify();
  }

  fetch(cx) {
    this.fetchJira(cx);
    if (this.busy) return;
    this.busy = true;
    this.fetchedAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        const mod = `${appHome()}/mods/${MOD}/helpers`;
        const r = await exec("sh", [`${mod}/prs.sh`, prefs().account]);
        if (r.code !== 0) throw new Error(r.code === 127 ? "gh not found" : (r.stderr || "gh failed").trim().split("\n")[0]);
        this.reply = JSON.parse(r.stdout);
        const urls = this.apply();
        this.error = null;
        cx.notify(); // the rows show now; their details follow
        await this.fetchDetails(cx);
        await tidyShips(this.data.mine);
        this.apply(); // a ticket whose checkout is gone moves back
        const a = await exec("sh", [`${mod}/accounts.sh`]).catch(() => null);
        if (a?.code === 0) this.accounts = a.stdout.split("\n").map((x) => x.trim()).filter(Boolean);
        this.loadAvatars(this.accounts, cx);
        if (this.accounts[0] && shared(KEY_ACTIVE) !== this.accounts[0]) setShared(KEY_ACTIVE, this.accounts[0]);
        this.finished = await finishedWorktrees(urls);
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.busy = false;
      cx.notify();
    });
  }

  // Reviewers, threads and base for every listed PR, in one query per DETAIL_CHUNK ids (lib/focus.js says why not in
  // the searches). A failed part leaves its rows as they were and shows in the footer; the parts that worked still count.
  async fetchDetails(cx) {
    if (!this.data) return; // an account switch emptied the list
    const started = Date.now();
    const account = prefs().account;
    const ids = [...new Set([...this.data.review, ...this.data.mine, ...this.data.other].map((p) => p.id).filter(Boolean))];
    const asks = await Promise.allSettled(chunks(ids).map(async (part) => {
      const r = await gh(["api", "graphql", "-f", `query=${detailsQuery(part)}`]);
      const reply = replyOf(r);
      if (!reply) throw new Error((r.stderr || "gh failed").trim().split("\n")[0]);
      return reply;
    }));
    if (prefs().account !== account || !this.data) return; // the account changed meanwhile: these are the old one's
    const failed = asks.find((a) => a.status === "rejected");
    if (failed) this.error = `Reviewers and threads: ${failed.reason?.message ?? failed.reason}`;
    if (failed && !asks.some((a) => a.status === "fulfilled")) return; // nothing new: keep the last details
    this.details = parseDetails(asks.filter((a) => a.status === "fulfilled").map((a) => a.value));
    this.pending = this.pending.filter((e) => !(e.doneAt <= started)); // GitHub's own list now holds those changes (this read began after they were done)
    this.apply();
    this.publishReviewers();
    const people = Object.values(this.details.byId).flatMap((d) => [...(d.latestReviews?.nodes ?? []).map((r) => r?.author), ...(d.reviewRequests?.nodes ?? []).map((q) => q?.requestedReviewer)]);
    this.loadAvatars([...new Set(people.filter((a) => a?.__typename === "User" && a.login).map((a) => a.login))], cx);
  }

  // ---------- reviewers (the row menu) ----------

  findPr(url) { return this.data && [...this.data.review, ...this.data.mine, ...this.data.other].find((p) => p.url === url); }

  // A PR's reviewers as the menu shows them: with the changes still waiting (for the Undo) or just sent. Null without
  // details. The popup reads what the bar published, since only the bar holds the queue.
  reviewersOf(pr) {
    if (this.menu) { const s = shared(KEY_REVIEWERS); return s?.url === pr.url ? s.reviewers : pr.focus?.reviewers ?? null; }
    const now = this.findPr(pr.url) ?? pr;
    return now.focus ? withPending(now.focus.reviewers, this.pending, pr.url) : null;
  }

  publishReviewers() {
    if (this.popupPr && this.menuUp()) setShared(KEY_REVIEWERS, { url: this.popupPr.url, reviewers: this.reviewersOf(this.popupPr) });
  }

  askReviewer(pr, op, login, cx) {
    this.pending = enqueue(this.pending, pr, op, login, Date.now());
    this.publishReviewers(); cx.notify();
  }

  undoReviewer(id, cx) { this.pending = undo(this.pending, id); this.publishReviewers(); cx.notify(); }

  // Each second: send the changes whose Undo time is up, one gh call each, then read the details again so the rows
  // show GitHub's answer. A failed change is dropped, so its row goes back to how it was; the footer and a toast say why.
  // `cx` is the timer's, so it outlives the awaits.
  async flushReviewers(cx) {
    const now = Date.now();
    const due = this.pending.filter((e) => !e.sent && e.due <= now);
    if (!due.length) {
      if (this.pending.some((e) => !e.sent)) { this.publishReviewers(); cx.notify(); } // the Undo countdown
      return;
    }
    const ids = new Set(due.map((e) => e.id));
    this.pending = this.pending.map((e) => (ids.has(e.id) ? { ...e, sent: true } : e)); // past undoing now
    const results = await Promise.all(due.map(async (e) => ({ e, r: await gh(argvFor(e)).catch((err) => ({ code: 1, stderr: String(err?.message ?? err) })) })));
    const failed = new Set(results.filter((x) => x.r.code !== 0).map((x) => x.e.id));
    const doneAt = Date.now();
    this.pending = this.pending.filter((e) => !failed.has(e.id)).map((e) => (ids.has(e.id) ? { ...e, doneAt } : e));
    const bad = results.find((x) => x.r.code !== 0);
    if (bad) {
      this.error = `Couldn't ${FAILED[bad.e.op].replace("{login}", bad.e.login)} on #${bad.e.number}: ${(bad.r.stderr || "gh failed").trim().split("\n")[0]}`;
      notify({ title: "GitHub PRs", body: this.error, level: "error", timeout: 20000 });
    }
    this.publishReviewers(); cx.notify();
    if (failed.size < due.length) { await this.fetchDetails(cx); cx.notify(); }
  }

  // Everyone who can review in `repo`, once per repo, for the add field's suggestions.
  loadPeople(repo, cx) {
    if (this.people.has(repo)) return;
    this.people.set(repo, []); // asked: don't ask again while it loads
    cx.spawn(async (cx) => {
      const r = await gh(["api", "graphql", "-f", `query=${peopleQuery(repo)}`]).catch(() => null);
      try { if (r?.code === 0) this.people.set(repo, parsePeople(JSON.parse(r.stdout))); else this.people.delete(repo); } // a failure tries again next time
      catch { this.people.delete(repo); }
      cx.notify();
    });
  }

  // The reviewer panel's model for `pr`, or null when its details aren't in. The card (top bar) queues a change
  // itself; the popup (bottom bar) asks the bar, which lives on after the popup closes.
  revMenu(pr) {
    const reviewers = this.reviewersOf(pr);
    if (!reviewers) return null;
    const ask = (extra) => setShared(KEY_REQ, { at: Date.now(), pr, ...extra });
    const send = (op, login, cx) => (this.menu ? ask({ reviewer: { op, login } }) : this.askReviewer(pr, op, login, cx));
    const recent = this.menu ? props().recent ?? [] : recentIn(this.data, pr.repo);
    const exclude = [pr.focus?.author, ...reviewers.map((r) => r.login)].filter(Boolean);
    const field = (adding, at, cx) => { this.adding = adding; this.at = at; this.atId = null; cx.notify(); }; // the index places it
    return {
      reviewers, adding: this.adding,
      slots: this.menu ? props().slots ?? slots(reviewers.length) : slots(reviewers.length),
      suggestions: this.adding == null ? [] : suggest(this.adding, recent, this.people.get(pr.repo) ?? [], exclude),
      send,
      undo: (id, cx) => (this.menu ? ask({ undo: id }) : this.undoReviewer(id, cx)),
      add: (login, cx) => { send("add", login, cx); field(null, reviewers.length, cx); }, // onto the new row: Enter undoes
      openAdd: (cx) => { this.loadPeople(pr.repo, cx); field("", 0, cx); },
      closeAdd: (cx) => field(null, reviewers.length, cx),                              // back onto "Add reviewer"
      type: (q, cx) => field(q, 0, cx),
    };
  }

  // The reviewer panel's rows: one per reviewer, then "Add reviewer". While the add field is open, its suggestions
  // stand in for them, and `this.at` counts over the suggestions. A row's `run(cx)` is its Enter; `remove(cx)` its Backspace.
  revRows(rev) {
    if (rev.adding != null) return rev.suggestions.map((login) => ({ id: `gp-sug-${login}`, kind: "suggest", login, run: (cx) => rev.add(login, cx) }));
    return [...rev.reviewers.map((r) => ({ id: `gp-rev-${r.login}`, kind: "reviewer", r,
      run: r.queued ? (cx) => rev.undo(r.queued.id, cx) : canAskAgain(r) ? (cx) => rev.send("again", r.login, cx) : null,
      remove: r.queued ? (cx) => rev.undo(r.queued.id, cx) : canRemove(r) ? (cx) => rev.send("remove", r.login, cx) : null })),
    { id: "gp-rev-add", kind: "add", name: "Add reviewer\u2026", run: (cx) => rev.openAdd(cx) }];
  }

  // The reviewer panel: the PR and the keys, a row per reviewer (avatar, verdict, then ↻ ask again, × remove, or Undo
  // while a change waits), and "Add reviewer". While adding, the typed text and its suggestions take their place.
  // Fixed height: past `slots`, rows scroll.
  reviewerPanel(pr, rows, rev, t) {
    const adding = rev.adding != null;
    if (!adding) this.syncAt(rows);
    const cur = adding ? null : rows[this.at];
    const hint = adding ? "\u21b5 ask \u00b7 esc back"
      : cur?.kind === "reviewer" ? [cur.run && (cur.r.queued ? "\u21b5 undo" : "\u21b5 ask again"), cur.remove && !cur.r.queued && "\u232b remove"].filter(Boolean).join(" \u00b7 ") : "";
    const typedLogin = adding && isLogin(rev.adding.trim()) ? rev.adding.trim() : null;
    const empty = !adding ? "No reviewer yet" : typedLogin ? `\u21b5 asks ${typedLogin}` : "Type a login";
    const list = adding
      ? rows.map((r, i) => this.menuRow(r.id, this.avatar(r.login, 16, t), r.login, "", r.run, t).when(i === this.at, (e) => e.bg(t.selected)))
      : rows.filter((r) => r.kind === "reviewer").map((r) => this.reviewerRow(r, rows.indexOf(r) === this.at, t));
    const add = rows.find((r) => r.kind === "add");
    return [
      h_flex().h(REV_HEAD).px(9).pt(6).gap(8).items_center().text_size(11).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child(`${pr.repo.split("/").pop()}#${pr.number} \u00b7 Reviewers`)).child(div().flex_none().child(hint)),
      v_flex().id("gp-rev-list").h(rev.slots * REV_ROW).overflow_y_scrollbar()
        .children(list.length ? list : [div().px(9).h(REV_ROW).flex().items_center().text_size(11).text_color(t.dim).child(empty)]),
      adding
        ? h_flex().id("gp-rev-field").h(REV_ROW).px(9).gap(10).rounded(7).items_center().flex_none().border(1).border_color(t.border)
          .child(div().w(14).text_color(t.dim).child("+"))
          .child(div().text_color(rev.adding ? t.foreground : t.dim).child(rev.adding || "login or org/team"))
          .child(div().w(1).h(14).bg(t.foreground))
        : this.menuRow(add.id, div().w(14).text_color(t.dim).child("+"), add.name, "", add.run, t).when(rows.indexOf(add) === this.at, (e) => e.bg(t.selected)),
    ];
  }

  // A press on a row's reviewers chip: their own panel, apart from the row menu. Top bar: drawn left of the card.
  // Bottom bar: a popup right of the card, its bottom on the chip's. The press stops here, so the row menu stays shut.
  openReviewers(p, e, cx) {
    if (this.drawsMenu()) return this.reviewersFor(p, cx);
    const chipX = e.position.x - (e.local_position?.x ?? 0), chipY = e.position.y - (e.local_position?.y ?? 0);
    const cardRight = chipX + (e.bounds?.width ?? 0) + CHIP_TO_CARD + (this.kbd ? 26 : 0); // + the → column a key open adds
    this.openRevPopup(p, cardRight, chipY, e.bounds?.height ?? 20);
  }

  // Shift+Enter on a selected PR row: its reviewers. Bound like Enter, since the card never sees Enter as a key press.
  reviewersKey(cx) {
    if (this.menuPr || this.revPr || this.ticket) return;
    const sel = this.flat().find((x) => x.key === this.selKey);
    if (sel?.kind === "pr") this.reviewersFor(sel.item, cx);
  }

  reviewersFor(pr, cx) {
    if (!this.reviewersOf(pr)) return; // no details yet: nothing to list
    if (!this.drawsMenu()) return this.openRevPopup(pr, (this.cardLeft ?? (this.vw || 1200) - PANEL_W - CARD_MARGIN) + PANEL_W, (this.vh || 800) - 60, 28);
    this.kbd = true; this.menuPr = null; this.ticket = null; this.revPr = pr; this.at = 0; this.atId = null; this.adding = null;
    cx.notify();
  }

  // The bottom bar's reviewer popup: a copy of this mod with `pr` as it was at the press. Its height is fixed now, so
  // its rows are counted now (more scroll). It reads the live list, with the changes waiting, from KEY_REVIEWERS.
  openRevPopup(p, cardRight, rowY, rowH, adding = false) {
    const reviewers = this.reviewersOf(p);
    if (!reviewers) return;
    const n = slots(reviewers.length);
    const height = revPanelH(n);
    const at = { x: Math.round(cardRight + 8), y: Math.max(8, Math.round(rowY + rowH - height)) };
    if (this.menuId) try { closeOverlay(this.menuId); } catch { /* already closed */ }
    this.pinMenu = true;
    setShared(KEY_BEAT, Date.now());
    this.popupPr = p;
    this.publishReviewers();
    const avatars = reviewers.map((r) => r.login).filter((l) => this.avatars.has(l));
    this.menuId = openOverlay({ mod: MOD, kind: "popup", width: MENU_W, height, at, props: { pr: p, reviewers: true, adding, top: this.top, slots: n, recent: recentIn(this.data, p.repo), avatars } });
  }

  reviewerRow(row, selected, t) {
    const { r } = row;
    const q = r.queued;
    const left = q ? Math.max(1, Math.ceil((q.due - Date.now()) / 1000)) : 0;
    const word = q ? `${q.op === "remove" ? "removing" : "asking"} in ${left} s` : r.was ? `${VERDICT[r.state].word}, ${VERDICT[r.was].word} before` : VERDICT[r.state].word;
    return h_flex().id(row.id).h(REV_ROW).px(9).gap(8).rounded(7).items_center().flex_none()
      .when(selected, (e) => e.bg(t.selected))
      .child(this.reviewerAvatar(r, 18, t))
      .child(div().flex_1().min_w(0).truncate().text_color(q?.op === "remove" ? t.dim : t.foreground).child(r.login))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(word))
      .when(!!q, (e) => e.child(rowButton(`${row.id}-undo`, "Undo", "Keep it as it was", row.run, t)))
      .when(!q && !!row.run, (e) => e.child(rowButton(`${row.id}-again`, "\u21bb", `Ask ${r.login} to review again`, row.run, t)))
      .when(!q && !!row.remove, (e) => e.child(rowButton(`${row.id}-remove`, "\u00d7", `Take back the request to ${r.login}`, row.remove, t)));
  }

  // ---------- updates ----------

  checkUpdate(cx) {
    cx.spawn(async (cx) => {
      const r = await gh(["api", `repos/${REPO}/releases/latest`, "--jq", ".tag_name"]).catch(() => null);
      const tag = r?.code === 0 ? r.stdout.trim() : null;
      if (tag && isNewer(tag, VERSION)) { this.latest = tag; cx.notify(); } // a failed check keeps what we knew
    });
  }

  // Overwrites this mod's folder with the release; Herdr reloads it once main.js lands, so nothing runs after.
  update(cx) {
    if (this.updating || !this.latest) return;
    this.updating = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("sh", [`${appHome()}/mods/${MOD}/helpers/update.sh`, this.latest, `${appHome()}/mods/${MOD}`, REPO, prefs().account], { timeout: 120000 }).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
      if (r.code !== 0) this.error = `Update failed: ${(r.stderr || "unknown error").trim().split("\n").pop()}`;
      this.updating = false;
      cx.notify();
    });
  }

  // ---------- status bar ----------

  renderBar() {
    if (!this.open) { this.query = ""; this.only = null; } // one spot for every way the card closes
    const t = theme();
    const d = this.data;
    // `tint`: a count that waits on you sits on a tinted badge while above zero, its words in its colour too. It is the
    // look of Herdr's own "Needs you" badge on an agent (the agents mod: t.blocked + "26", safe in every theme), so the
    // bar says "this needs you" as the sidebar does. A coloured digit beside grey words was easy to miss.
    // mx(-2) takes part of the fill's padding out of the gap(8) to its neighbours, so a badge widens the chip by 6 px,
    // not 10: at 340 px, two badges beside ↓N and "to clean" would otherwise push the branch icon off the left edge.
    // Two badges side by side still keep 4 px between them.
    const stat = (label, n, color, tint = false) => {
      const on = tint && n > 0;
      return h_flex().gap(5).flex_none().whitespace_nowrap()
        .when(on, (e) => e.px(5).mx(-2).h(18).rounded(5).bg(color + "26"))
        .child(div().text_color(n ? color : t.dim).child(d ? String(n) : "—"))
        .child(div().text_size(this.top ? 11.5 : 10.5).text_color(on ? color : t.dim).child(label));
    };
    const content = h_flex().id("gp-content").gap(8).items_center().flex_none()
      .child(div().id("gp-logo").cursor_pointer().tooltip("Switch account")
        .on_click((_e, cx) => { cx.stop_propagation(); this.showAccounts(cx); })
        .child(svg(`mods/${MOD}/icons/github.svg`).size(this.top ? 16 : 14).text_color(t.muted)))
      // Reviews asked of you, your move and to fix all wait on you: one colour, Herdr's "needs you" (t.blocked).
      .child(stat("review", d?.review.length ?? 0, t.blocked, true))
      // With details, one count says what is yours to do (lib/focus.js turnOf); "to fix" is part of it.
      .when(d?.move == null, (e) => e.child(stat("mine", d?.mine.length ?? 0, t.foreground)).child(stat("to fix", d?.fix ?? 0, t.blocked, true)))
      .when(d?.move != null, (e) => e.child(stat("your move", d.move, t.blocked, true)))
      .child(stat("other", d?.other.length ?? 0, t.foreground))
      .when(this.finished.length > 0, (e) => e.child(stat("to clean", this.finished.length, t.ansi3 ?? t.done)))
      .when(this.error != null, (e) => e.child(div().text_color(t.ansi1 ?? t.blocked).child("!")));
    return h_flex().id("root").size_full().px(8).items_center().justify_end().overflow_hidden()
      .bg(t.chrome).border_color(t.border).text_size(this.top ? 12 : 11.8).text_color(t.muted)
      .when(this.top, (e) => e.border_b(1)).when(!this.top, (e) => e.border_t(1))
      // Outside the popover's trigger: hovering it must not open the PR card, which draws above dialogs.
      .child(div().id("gp-branches").flex_none().flex().items_center().px(4).mr(8).h(20).rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip("Open a repo's branch as a space")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // not a window drag
        .on_click((_e, cx) => { cx.stop_propagation(); this.openPicker(cx); })
        .child(svg("mods/workspace-chrome/branch.svg").size(this.top ? 14 : 12).text_color(t.muted)))
      // The shown space is behind its upstream: ↓N, a click pulls it (like the Spaces sidebar's ↓N, but clickable).
      .when(this.here?.behind > 0, (e) => e.child(div().id("gp-pull").flex_none().flex().items_center().px(4).mr(8).h(20).rounded(4)
        .text_color(this.pulling ? t.dim : (t.ansi1 ?? t.blocked))
        .tooltip(this.pulling ? `Pulling ${this.here.label}…` : `Pull ${this.here.behind} new commit${this.here.behind === 1 ? "" : "s"} into ${this.here.label}`)
        .when(!this.pulling, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // not a window drag
        .on_click((_e, cx) => { cx.stop_propagation(); cx.spawn(async (cx) => this.pullHere(cx)); }) // the click's cx ends with it
        .child(this.pulling ? "\u2193\u2026" : `\u2193${this.here.behind}`)))
      .child(Popover.new("gp-panel").anchor(this.top ? "top_right" : "bottom_right")
        .open(this.open).overlay_closable(!this.menuUp())
        .on_open_change((open, cx) => { if (!open && (this.menuUp() || Date.now() < this.keepOpenUntil)) return; // a press in the click menu is "outside" to the card
          this.open = open; if (!open) { this.panel = "list"; this.kbd = false; this.menuPr = null; this.ticket = null; } cx.notify(); })
        .trigger(div().id("gp-trigger").on_hover((on, cx) => this.hover("trigger", on, cx)).child(content))
        .content((this.panel === "settings" ? this.settings(t) : this.panel === "accounts" ? this.accountsPanel(t) : this.isBoard() ? this.card(t) : this.withSide(t)).on_hover((on, cx) => this.hover("card", on, cx))));
  }

  // ---------- hover card ----------

  // The row menu or reviewer panel drawn in the card's popover: its card's key, height and box (`w`, `wide`: wideBox). Null when neither is open, or
  // the PR's details went (an account switch).
  sideBox(t) {
    const box = (id, h, kids) => v_flex().id(id).h(h).p(5).rounded(8).border(1).border_color(t.border).bg(t.popover).shadow_lg()
      .text_size(12.8).text_color(t.foreground).children(kids);
    if (this.menuPr) {
      const rows = this.inlineMenuRows(t);
      if (this.isBoard()) return this.wideBox(this.menuPr.url, TICKET_W + MENU_W - 20, (h) => box("gp-pr", h, this.prPanel(this.menuPr, rows, t)).gap(6));
      const h = menuHeight(rows.length);
      return { key: this.menuPr.url, h, el: box("gp-inline-menu", h, this.menuChildren(this.menuPr, rows, t)) };
    }
    if (this.ticket) return this.wideBox(this.ticket.card, TICKET_W, (h) => box("gp-ticket", h, this.ticketPanel(t)).gap(6));
    const rev = this.revPr && this.revMenu(this.revPr);
    if (!rev) return null;
    const h = revPanelH(rev.slots);
    return { key: this.revPr.url, h, el: box("gp-rev-panel", h, this.reviewerPanel(this.revPr, this.revRows(rev), rev, t)) };
  }

  // A ticket or PR over the board, as high as the card.
  wideBox(key, w, el) {
    const h = (this.cardH ? this.cardH / this.zoom() : BOARD_H) - 16;
    return { key, h, w: Math.min(w, this.boardW() - COL_W - 40), wide: true, el: el(h) };
  }

  // The list with that box on its left: the popover is anchored at its right edge, so the card stays put.
  withSide(t) {
    const card = this.card(t); // first: it walks the rows and records where each one sits
    const side = this.sideBox(t);
    if (!side) return card;
    const width = Math.max(200, Math.min(MENU_W, Math.round((this.vw || 1200) - PANEL_W - CARD_MARGIN - 16)));
    const y = LIST_TOP + (this.rowY.get(side.key) ?? 0); // level with the row, kept inside the card's height
    const mt = Math.max(0, this.cardH ? Math.min(y, this.cardH - side.h) : y);
    return h_flex().gap(8).items_start().child(side.el.mt(mt).w(width)).child(card);
  }

  // Press: the menu (browser / terminal / agents), beside the card, never over it: the card is drawn
  // above popups, and the default "pointer" spot isn't tracked inside a hover card.
  // Bottom bar: right of the card, its bottom on the clicked row's, growing upward (no room below).
  // Top bar: the block is at the window's right edge, so left of the card, its top on the row's, growing down.
  pick(e, p, cx) {
    if (this.drawsMenu()) { this.kbd = true; return this.menuFor(p, cx); } // no screen coordinates needed
    const rowX = e.position.x - (e.local_position?.x ?? 0);
    const rowY = e.position.y - (e.local_position?.y ?? 0);
    const rowH = e.bounds?.height ?? 28;
    const cardLeft = rowX - CARD_INSET; // rows start CARD_INSET inside the card's left edge
    this.cardLeft = cardLeft;
    this.openMenu(p, cardLeft, rowY, rowH);
  }

  openMenu(p, cardLeft, rowY, rowH) {
    const cached = shared(KNOWN_AGENTS)?.[""] ?? [];
    const installed = cached.filter((a) => a.installed).length;
    const fix = fixOf(p) === "update" || (fixOf(p) === "resolve" && installed) ? 1 : 0; // as menuRows: no agent, no resolve row
    const height = menuHeight(2 + fix + installed + (this.reviewersOf(p) ? 1 : 0)); // + "Add a reviewer"
    this.menuAt = { cardLeft, rowY, rowH }; // "Add a reviewer" opens the reviewer popup here
    // Top bar: the menu goes left of the card; on a narrow window it shrinks to the room there is (min 200) instead of sliding under the card.
    const width = this.top ? Math.max(200, Math.min(MENU_W, Math.round(cardLeft - 16 - MENU_SHIFT))) : MENU_W;
    const at = this.top
      ? { x: Math.max(8, Math.round(cardLeft - width - 8 - MENU_SHIFT)), y: Math.round(rowY) }
      : { x: Math.round(cardLeft + PANEL_W + 8), y: Math.max(8, Math.round(rowY + rowH - height)) };
    // A click inside the card doesn't dismiss an open popup, so a second click would stack another.
    if (this.menuId) try { closeOverlay(this.menuId); } catch { /* already closed */ }
    this.pinMenu = true;
    setShared(KEY_BEAT, Date.now());
    this.popupPr = null; // this popup is the row menu, not the reviewers
    this.menuId = openOverlay({ mod: MOD, kind: "popup", width, height, at, props: { pr: p, top: this.top } });
  }

  prRow(p, i, key, tags, t) {
    this.rowY.set(p.url, this.cursor);
    this.cursor += (this.sizes.get(p.url) ?? ROW_H) + 2; // + the gap below
    const arrow = (g) => div().flex_none().px(2).text_size(14).text_color(t.muted).tooltip(`Press ${g} for actions`).child(g); // points to where the menu opens
    return this.keyed(p.url, h_flex().id(`gp-${key}-${i}`).gap(8).items_center().px(6).py(4).rounded(5).cursor_pointer()
      .when(this.kbd && this.top, (e) => e.child(p.url === this.selKey ? arrow("←") : div().flex_none().w(18))) // a gap on the other rows, so the text doesn't jump
      .hover((s) => s.bg(t.hover))
      .when(this.kbd && p.url === this.selKey, (e) => e.bg(t.selected))
      .tooltip(`${p.title}\n${p.repo}#${p.number}`)
      .on_size_change((sz) => this.sizes.set(p.url, sz.height))
      .on_mouse_down("left", (e, cx) => this.pick(e, p, cx))
      .children(this.prMarks(p, t))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_color(t.foreground).child(p.title))
        .child(h_flex().gap(6).items_center().min_w(0).overflow_hidden()
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`${p.repo.split("/").pop()}#${p.number}`))
          .when(!!p.focus, (e) => e.children(this.metaBits(p, key, t)))
          .children(this.tagPills(p, tags, t))))
      .when(!!p.focus, (e) => e.child(this.focusChips(p, withPending(p.focus.reviewers, this.pending, p.url), t)))
      .when(this.kbd && !this.top, (e) => e.child(p.url === this.selKey ? arrow("→") : div().flex_none().w(18))));
  }

  // The CI dot and the PR icon. Every listed PR is open (prs.sh asks for is:open), so open and draft are all the icons.
  // A press on the icon opens the PR on GitHub and stops here, as the chips' presses do, so the row's menu does not open too.
  prMarks(p, t) {
    return [
      div().size(7).flex_none().rounded_full().bg(ciColor(p.ci, t)).tooltip(p.ci ? `CI: ${p.ci.toLowerCase()}` : "No CI"),
      div().flex_none().size(20).mx(-3).flex().items_center().justify_center().rounded(5).cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip(`${p.draft ? "Draft" : "Open"}: click to open it on GitHub`)
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); exec("open", [p.url]).catch(() => {}); })
        .child(svg(`mods/${MOD}/icons/${p.draft ? "pr-draft" : "pr-open"}.svg`).size(14).text_color(p.draft ? t.muted : (t.ansi2 ?? t.done))),
    ];
  }

  tagPills(p, tags, t) {
    return tags.map((g) => (g.fix && g.fix === fixOf(p) ? this.fixButton(p, g, t) : pill(g.text, g.color, t))); // a step is a button only when GitHub allows its fix
  }

  // What my PR needs next, as pills: its step once the details are in, before that its status.
  mineTags(p, t) {
    const red = t.ansi1 ?? t.blocked, green = t.ansi2 ?? t.done;
    const turn = p.focus?.turn;
    if (turn) return turn.step ? [{ text: turn.step, fix: turn.fix, color: turn.go ? green : turn.group === "wait" || turn.quiet ? t.dim : red }] : [];
    return [
      ...p.reasons.map((text) => ({ text, color: red })),
      ...(p.ready ? [{ text: "ready to merge", color: green }] : p.decision === "APPROVED" ? [{ text: "approved", color: green }] : []),
    ];
  }

  keyed(key, el) { this.keyOf.set(el, key); return el; }

  // The second line's extra: where the PR merges (dim when it is the repo's usual base), and for a review asked of
  // you, who wrote it, its size, its risk label and its age, so you can tell a ten-minute review from an hour's.
  // After the base: a quiet "↻ behind" button when GitHub can bring the branch up to date (fixOf "update") and the next
  // step isn't already "Update branch", on anyone's PR.
  metaBits(p, key, t) {
    const f = p.focus;
    const dim = (text, tip) => div().flex_none().text_size(11).text_color(t.dim).when(!!tip, (e) => e.tooltip(tip)).child(text);
    const b = f.base;
    const color = b.kind === "stack" ? (t.ansi4 ?? t.accent) : b.kind === "other" ? t.foreground : t.dim;
    const bits = [h_flex().flex_none().gap(3).items_center().text_size(11).text_color(color).tooltip(b.tip)
      .when(b.kind === "stack", (e) => e.child(svg("mods/workspace-chrome/branch.svg").size(10).text_color(color)))
      .child(b.text)];
    if (fixOf(p) === "update" && f.turn?.fix !== "update") bits.push(this.fixButton(p, { fix: "update", text: "\u21bb behind", color: t.dim }, t));
    if (key !== "review") return bits;
    const n = (x) => x.toLocaleString("en-US");
    if (f.author) bits.push(dim(f.author));
    bits.push(h_flex().flex_none().gap(3).text_size(11).tooltip("Lines added and removed")
      .child(div().text_color(t.ansi2 ?? t.done).child(`+${n(f.size.add)}`)).child(div().text_color(t.ansi1 ?? t.blocked).child(`\u2212${n(f.size.del)}`)));
    if (f.risk) bits.push(dim(f.risk, "The PR's risk label"));
    if (f.age) bits.push(dim(`open ${f.age}`, "Time since the PR was opened"));
    return bits;
  }

  // A fix the card runs with one press (fixOf): the next step "Resolve conflicts" or "Update branch" drawn as a button in
  // its pill's colour, or the quiet "↻ behind". The press stops here, so the row's menu does not open too.
  fixButton(p, g, t) {
    const busy = this.fixing.has(p.url);
    const base = p.focus.merge?.base ?? "its base";
    const tip = g.fix === "resolve"
      ? `This branch has conflicts with ${base}. Click to open its checkout with an agent that merges ${base} in, resolves them and pushes`
      : `This branch is out of date with ${base}. Click and GitHub merges ${base} into it (Update branch)`;
    return h_flex().flex_none().items_center().px(6).h(16).rounded(8).border(1).border_color(g.color).text_size(10).text_color(g.color)
      .tooltip(busy ? (g.fix === "resolve" ? "Opening the checkout…" : "Updating on GitHub…") : tip)
      .when(!busy, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (!busy) this.runFix(p, g.fix, cx); })
      .child(busy ? (g.fix === "resolve" ? "Starting…" : "Updating…") : g.text);
  }

  // "resolve": the PR's checkout, found or made as for "Terminal in checkout", with resolveAgent (Claude Code on Sonnet)
  // and its first message (resolveTask). "update": GitHub's "Update branch" (update, below).
  runFix(p, kind, cx) {
    if (kind === "update") return this.update(p, cx);
    if (this.fixing.has(p.url)) return; // a second press while the checkout opens would start a second agent
    if (this.kbd) this.closeKeyboard(cx);
    this.fixing.add(p.url);
    // Herdr's list now, not the bar's: the bar's is the cache from its start, which is empty without the new-menu mod.
    knownAgents().then((a) => (this.agents = a), () => this.agents).then((agents) => {
      const agent = resolveAgent(agents);
      if (!agent) return notify({ title: "GitHub PRs", body: "No coding agent found to resolve the conflicts.", level: "error", timeout: 20000 });
      return openPr(p, agent, resolveTask(p));
    }).finally(() => { this.fixing.delete(p.url); cx.notify(); });
  }

  // GitHub's "Update branch" for one PR. Its button reads "Updating…" until GitHub answers; a toast gives the result, in
  // GitHub's own words when it refuses (a new conflict, no right to push). The rows are read again UPDATED_READ later.
  update(p, cx) {
    if (this.fixing.has(p.url)) return;
    this.fixing.add(p.url);
    cx.notify();
    const label = `${p.repo.split("/").pop()}#${p.number}`;
    cx.spawn(async (cx) => {
      const r = await updateBranch(p);
      this.fixing.delete(p.url);
      if (r.ok) notify({ title: `Updated ${label}`, body: `GitHub merged ${p.focus?.merge?.base ?? "the base"} into it. Its checks run again.`, level: "success", timeout: 6000 });
      else notify({ title: `Can't update ${label}`, body: r.err, level: "error", timeout: 20000 });
      cx.notify();
      if (r.ok) cx.timer.after(UPDATED_READ, (cx) => this.fetch(cx));
    });
  }

  // A row's right side: open review threads, then the reviewers. One chip for the threads, by whose turn it is:
  // a person wrote last (yours to answer), only bots wrote last, or you did (waiting on them). None open: no chip.
  // `people`: the reviewers with the panel's changes (lib/reviewers.js withPending), so a change shows here at once.
  // A press on the threads chip opens the comment that waits; a press on the reviewers opens their panel. Each press
  // stops at the chip, so the row's own menu does not open too.
  focusChips(p, people, t) {
    const f = p.focus;
    const th = f.threads;
    const press = (e, go) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); go(ev, cx); });
    const s = (n) => (n === 1 ? "" : "s");
    const chip = (icon, n, color, tip, outline = false) => h_flex().flex_none().gap(3).items_center().px(6).h(18).rounded(9).text_size(10.5)
      .text_color(color).tooltip(tip).when(outline, (e) => e.border(1).border_color(t.border)).when(!outline, (e) => e.bg(t.raised))
      .when(color !== t.dim, (e) => e.font_semibold())
      .child(svg(`mods/${MOD}/icons/${icon}.svg`).size(11).text_color(color)).child(String(n));
    const also = th.bots ? `\n${th.bots} more from ${th.botsBy.join(", ") || "bots"}` : "";
    const open = f.link ? "\nClick to open the comment" : "";
    const threads = th.people ? chip("comment", th.people, t.ansi1 ?? t.blocked, `${th.people} open thread${s(th.people)}, last word from ${th.by.join(", ") || "someone"}: your turn${also}${open}`)
      : th.bots ? chip("bot", th.bots, t.dim, `${th.bots} open thread${s(th.bots)}, last word from ${th.botsBy.join(", ") || "a bot"}${open}`)
      : th.mine ? chip("comment", th.mine, t.dim, `${th.mine} open thread${s(th.mine)}, last word yours: waiting on them${open}`, true)
      : null;
    const reviewers = !people.length
      ? div().flex_none().px(7).h(20).flex().items_center().rounded(10).border(1).border_dashed().border_color(t.border).text_size(10.5).text_color(t.dim)
        .tooltip("No reviewer yet. Click to add one").child("+ Reviewer")
      : h_flex().flex_none().items_center().h(22).px(2).rounded(11)
        .tooltip(people.map((r) => `${r.login}: ${VERDICT[r.state].word}${r.was ? ` (${VERDICT[r.was].word} before)` : ""}`).join("\n") + "\nClick to change")
        .children(people.slice(0, 2).map((r, i) => this.reviewerAvatar(r, 18, t).when(i > 0, (e) => e.ml(-5))))
        .when(people.length > 2, (e) => e.child(div().ml(3).text_size(10.5).text_color(t.dim).child(`+${people.length - 2}`)));
    return h_flex().flex_none().w(FOCUS_W).gap(6).items_center().justify_end()
      .when(!!threads, (e) => e.child(f.link ? press(threads, () => exec("open", [f.link]).catch(() => {})) : threads))
      .child(press(reviewers, (ev, cx) => this.openReviewers(p, ev, cx)));
  }

  // An avatar with its verdict badge at the bottom right: a ✓ or ✕ on green or red, a ring while waiting, plain grey otherwise.
  reviewerAvatar(r, size, t) {
    const v = VERDICT[r.state];
    return div().relative().flex_none().size(size)
      .child(div().rounded_full().border(1).border_color(t.popover).child(this.avatar(r.login, size - 2, t)))
      .child(div().absolute().right(-3).bottom(-3).size(11).rounded_full().flex().items_center().justify_center()
        .text_size(7).text_color(t.popover)
        .when(r.state === "PENDING", (e) => e.bg(t.popover).border(2).border_color(v.color(t)))
        .when(r.state !== "PENDING", (e) => e.bg(v.color(t)).border(1).border_color(t.popover))
        .child(v.glyph));
  }

  // Grouped by repo: a shaded repo header above each group's first row.
  groupRows(list, key, tagsOf, t) {
    const rows = [];
    list.forEach((p, i) => {
      if (i === 0 || list[i - 1].repo !== p.repo) {
        this.cursor += (i ? 8 : 0) + 22 + 2; // margin, fixed height, gap
        rows.push(div().mt(i ? 8 : 0).h(22).px(6).flex().items_center().rounded(4).bg(t.raised).text_size(11).font_semibold().text_color(t.foreground).truncate().child(p.repo));
      }
      rows.push(this.prRow(p, i, key, tagsOf(p), t));
    });
    return rows;
  }

  // A quick filter: a section's count shows only that section, "N to fix" only my PRs to fix, "N ready" only my ready PRs. A second click shows all.
  quickPill(only, text, color, t) {
    const on = this.only === only;
    return div().id(`gp-only-${only}`).flex_none().px(6).h(16).flex().items_center().rounded(8).text_size(10).cursor_pointer()
      .bg(on ? t.selected : t.raised).border(1).border_color(on ? t.accent : t.raised).text_color(on ? t.accent : color)
      .hover((s) => s.bg(t.hover)).tooltip(on ? "Show all" : "Show only these")
      .on_click((_e, cx) => this.narrowTo(this.query, on ? null : only, cx))
      .child(text);
  }

  // `key` names the section ("review", "mine", "other"), for its rows and its quick filter.
  // `extra` for my PRs: `{ fix, ready, answer, folded, grouped }` (answer, folded and grouped only once the details are in).
  section(title, list, key, tagsOf, t, extra = null, empty = "Nothing waiting") {
    const folded = extra?.folded ?? 0;
    const total = list.length + folded;
    this.cursor += (this.seen++ ? SECTION_GAP : 0) + 20 + 2; // gap to the section above, heading, gap
    if (!total) this.cursor += 17 + 2;
    return [h_flex().gap(6).items_center().px(6).h(20)
        .child(div().font_semibold().child(title))
        .child(total || this.only === key ? this.quickPill(key, String(total), t.dim, t) : pill("0", t.dim, t))
        .when(extra?.answer != null && (extra.answer > 0 || this.only === "answer"), (e) => e.child(this.quickPill("answer", `${extra.answer} to answer`, t.ansi1 ?? t.blocked, t)))
        .when(extra?.fix != null && (extra.fix > 0 || this.only === "fix"), (e) => e.child(this.quickPill("fix", `${extra.fix} to fix`, t.ansi1 ?? t.blocked, t)))
        .when(extra?.ready != null && (extra.ready > 0 || this.only === "ready"), (e) => e.child(this.quickPill("ready", `${extra.ready} ready`, t.ansi2 ?? t.done, t))),
      ...(total
        ? (extra?.grouped ? this.turnRows(list, key, tagsOf, t, folded) : prefs().sort === "repo" ? this.groupRows(list, key, tagsOf, t) : list.map((p, i) => this.prRow(p, i, key, tagsOf(p), t)))
        : [div().px(6).text_size(11).text_color(t.dim).truncate().child(empty)])];
  }

  // My PRs grouped by whose turn it is (lib/focus.js turnOf), a dim heading above each group. A click on the Drafts
  // heading folds or opens them. A search or a quick filter always shows drafts (lib/search.js narrow), so then it can't fold.
  turnRows(list, key, tagsOf, t, folded) {
    const NAMES = { move: "Your move", wait: "Waiting on others", draft: "Drafts" };
    const foldable = !this.isNarrowed();
    const count = (g) => list.filter((p) => p.focus?.turn.group === g).length + (g === "draft" ? folded : 0);
    const head = (g) => {
      this.cursor += 18 + 2; // fixed height, gap
      const drafts = g === "draft" && foldable;
      return h_flex().id(`gp-turn-${g}`).h(18).px(6).gap(4).items_center().text_size(10.5).text_color(t.dim)
        .when(drafts, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip(folded ? "Show drafts" : "Hide drafts")
          .on_click((_e, cx) => this.toggleDrafts(cx)))
        .child(`${NAMES[g]} \u00b7 ${count(g)}`)
        .when(drafts, (e) => e.child(folded ? "\u25b8" : "\u25be"));
    };
    const rows = [];
    let last = null;
    list.forEach((p, i) => {
      const g = p.focus?.turn.group ?? "wait"; // a row the details missed sits with the waiting ones
      if (g !== last) { rows.push(head(g)); last = g; }
      rows.push(this.prRow(p, i, key, tagsOf(p), t));
    });
    if (folded) rows.push(head("draft"));
    return rows;
  }

  toggleDrafts(cx) {
    this.foldDrafts = !this.foldDrafts;
    if (!this.flat().some((x) => x.key === this.selKey)) this.selKey = this.flat()[0]?.key ?? null; // the selected draft was folded away
    cx.notify();
  }

  // Worktrees this mod made, their PR now merged or closed: a click or Enter opens Herdr's own remove dialog.
  cleanSection(t) {
    this.cursor += (this.seen++ ? SECTION_GAP : 0) + 20 + 2 + this.finished.length * (28 + 2);
    const hint = () => div().flex_none().w(18).flex().justify_center().text_size(12).text_color(t.muted).tooltip("Press Enter to remove").child("↵");
    return [h_flex().gap(6).items_center().px(6).h(20)
        .child(div().font_semibold().child("Worktrees to clean up")).child(pill(String(this.finished.length), t.dim, t)),
      ...this.finished.map((w, i) => {
        const selected = this.kbd && this.selKey === cleanKey(w);
        return this.keyed(cleanKey(w), h_flex().id(`gp-clean-${i}`).gap(8).items_center().px(6).py(4).rounded(5).cursor_pointer()
          .when(this.kbd && this.top, (e) => e.child(selected ? hint() : div().flex_none().w(18)))
          .hover((s) => s.bg(t.hover))
          .when(selected, (e) => e.bg(t.selected))
          .tooltip(`Remove ${w.path}`)
          .on_click((_e, cx) => this.clean(w, cx))
          .child(svg("mods/workspace-chrome/branch.svg").size(13).text_color(t.dim).flex_none())
          .child(div().flex_none().text_size(11).text_color(t.dim).child(w.label))
          .child(div().flex_1())
          .child(div().flex_none().px(5).rounded(4).bg(t.raised).text_size(10).text_color(t.ansi3 ?? t.done).child(w.state.toLowerCase()))
          .when(this.kbd && !this.top, (e) => e.child(selected ? hint() : div().flex_none().w(18))));
      })];
  }

  // ---------- board ----------

  zoom() { return settings()?.zoom || 1; } // measured sizes are window px; what we write is that divided by the zoom

  // The columns on screen, left to right, with their widths. Which ones show, and which are narrow because they are
  // empty, comes from the whole data, so a search doesn't make the columns jump.
  boardCols() {
    const whole = this.data ? columnsOf(this.data, this.finished) : [];
    const cols = this.columns().map((c, i) => ({ ...c, bare: !whole[i].items.length })).filter((c) => !c.bare || !c.optional);
    const bare = cols.filter((c) => c.bare).length;
    const room = this.boardW() - 22 - (cols.length - 1) * COL_GAP - bare * COL_EMPTY; // 22: the card's padding and border
    const w = Math.max(COL_W, Math.floor(room / Math.max(1, cols.length - bare)));
    return cols.map((c) => ({ ...c, w: c.bare ? COL_EMPTY : w }));
  }

  boardW() { return Math.max(PANEL_W, Math.min(BOARD_W, Math.floor((this.vw || 1200) / this.zoom()) - CARD_MARGIN - 16)); }

  board(cols, t) {
    const room = Math.min(MAX_LIST_H, (this.vh || 800) / this.zoom() - 155); // 155: the bar above, the card's header and footer, a margin below
    const h = Math.max(BOARD_H, Math.min(room, COL_HEAD + Math.max(0, ...cols.map((c) => c.items.length)) * CARD_H));
    return h_flex().id("gp-board").track_scroll(this.scroll).w_full().h(h).gap(COL_GAP).items_start().overflow_x_scroll()
      .children(cols.map((c) => {
        const n = c.items.length;
        const color = c.go ? (t.ansi2 ?? t.done) : t.blocked;
        const on = c.yours && n > 0; // the chip's look for a count that waits on you
        return v_flex().id(`gp-col-${c.id}`).flex_none().w(c.w).h_full().p(4).rounded(7).bg(t.raised)
          .child(h_flex().flex_none().h(COL_HEAD - 4).px(4).gap(6).items_center()
            .child(div().min_w(0).truncate().text_size(11).font_semibold().text_color(n ? t.foreground : t.dim).child(c.name))
            .child(div().flex_none().px(5).h(16).flex().items_center().rounded(5).text_size(10.5).text_color(on ? color : t.dim).when(on, (e) => e.bg(color + "26")).child(String(n))))
          .child(v_flex().id(`gp-cards-${c.id}`).track_scroll(this.colScroll[c.id]).flex_1().min_h(0).gap(4).overflow_y_scroll()
            .children(c.items.map((x) => (x.kind === "clean" ? this.cleanCard(x, t) : x.kind === "ticket" ? this.ticketCard(x, t) : this.prCard(x.item, c.id, t)))));
      }));
  }

  boardCard(key, t) {
    return v_flex().id(`gp-card-${key}`).flex_none().w_full().p(7).gap(4).rounded(6).border(1).bg(t.popover).cursor_pointer()
      .border_color(this.kbd && key === this.selKey ? t.accent : t.border).hover((s) => s.bg(t.hover));
  }

  cardTitle(title, t) { return div().max_h(48).line_height("16px").overflow_hidden().whitespace_normal().text_color(t.foreground).child(title); } // three lines

  // A PR on the board: what a row has, stacked. The step is left out where the column already says it.
  prCard(p, stage, t) {
    const said = stage === "ask" || stage === "merge";
    const tags = ["asked", "other"].includes(stage) ? [] : this.mineTags(p, t).filter((g) => !said || g.fix);
    return this.boardCard(p.url, t)
      .tooltip(`${p.title}\n${p.repo}#${p.number}`)
      .on_size_change((sz) => this.sizes.set(`card:${p.url}`, sz.height / this.zoom()))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.handle.focus(); this.selKey = p.url; this.pick(e, p, cx); }) // stops: the card's own press closes the menu
      .child(h_flex().gap(8).items_center().text_size(11).text_color(t.dim).children(this.prMarks(p, t))
        .child(h_flex().flex_1().min_w(0)
          .child(div().min_w(0).truncate().child(p.repo.split("/").pop())).child(div().flex_none().child(`#${p.number}`))))
      .child(this.cardTitle(p.title, t))
      .child(h_flex().flex_wrap().gap(6).items_center().overflow_hidden()
        .when(!!p.focus, (e) => e.children(this.metaBits(p, stage === "asked" ? "review" : stage, t)))
        .children(this.tagPills(p, tags, t))
        .children(this.agentPill(Object.entries(shared(KEY_WORKTREES) ?? {}).find(([, w]) => w.url === p.url)?.[0], t)))
      .when(!!p.focus, (e) => e.child(this.focusChips(p, withPending(p.focus.reviewers, this.pending, p.url), t).w_full()));
  }

  // A Jira ticket with no PR yet: a press or Enter opens it over the board. With an agent on it (or on a sub-task), the card says how that goes.
  ticketCard({ key, item: k }, t) {
    const parts = [k.subs.length && `${k.subs.length} sub-task${k.subs.length === 1 ? "" : "s"}`, k.inPr && `${k.inPr} in PR`, k.done && `${k.done} done`].filter(Boolean);
    return this.boardCard(key, t).tooltip(`${k.title}\n${k.key}${k.subs.map((s) => `\n${s.category === "done" ? "✓" : "·"} ${s.title}`).join("")}`)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.handle.focus(); this.kbd = true; this.selKey = key; this.ticketFor(k, cx); })
      .child(h_flex().gap(6).text_size(11).text_color(t.dim).child(div().flex_none().child(k.key)).child(div().min_w(0).truncate().child(k.type)))
      .child(this.cardTitle(k.title, t))
      .child(h_flex().flex_wrap().gap(6).items_center()
        .children([k, ...k.left].flatMap((s) => this.agentPill(ships()[s.key]?.path, t)))
        .when(k.stage === "doing" && k.category !== "new", (e) => e.child(pill(k.status, t.dim, t)))
        .when(!k.assigned, (e) => e.child(pill("Unassigned", t.ansi3 ?? t.done, t)))
        .when(parts.length > 0, (e) => e.child(div().text_size(10.5).text_color(t.dim).child(parts.join(" · ")))));
  }

  // How the agent in a checkout is doing, as a pill; nothing without one.
  agentPill(path, t) {
    const a = AGENT[path && agentIn(path)?.status];
    return a ? [pill(a.word, a.wait ? t.blocked : (t.ansi4 ?? t.accent), t)] : [];
  }

  cleanCard({ key, item: w }, t) {
    return this.boardCard(key, t).tooltip(`Remove ${w.path}`)
      .on_click((_e, cx) => this.clean(w, cx))
      .child(div().truncate().text_size(11).text_color(t.dim).child(w.label))
      .child(h_flex().child(pill(w.state.toLowerCase(), t.ansi3 ?? t.done, t)));
  }

  // The row menu, reviewer panel or ticket over the board: right of its PR's column, or left of it when there is no room.
  placeSide(cols, t) {
    const side = this.sideBox(t);
    if (!side) return null;
    const at = Math.max(0, cols.findIndex((c) => c.items.some((x) => x.key === side.key)));
    const before = cols[at].items.slice(0, Math.max(0, cols[at].items.findIndex((x) => x.key === side.key)));
    const left = 11 + cols.slice(0, at).reduce((x, c) => x + c.w + COL_GAP, 0) - this.scroll.offset().x; // 11: the card's padding and border
    const right = left + cols[at].w + 4;
    const roomR = this.boardW() - right - 8, roomL = left - 12;
    const w = !side.wide ? MENU_W : Math.min(side.w, Math.max(WIDE_MIN, roomR, roomL)); // a wide one narrows to the side with more room
    const x = w <= roomR ? right : Math.min(left - w - 4, this.boardW() - w - 8);
    const y = LIST_TOP + COL_HEAD + before.reduce((n, i) => n + (this.sizes.get(`card:${i.key}`) ?? CARD_H) + 4, 0) - this.colScroll[cols[at].id].offset().y;
    const max = this.cardH ? this.cardH / this.zoom() - side.h - 8 : y;
    return side.el.absolute().left(Math.max(8, x)).top(Math.max(8, Math.min(y, max))).w(w)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()); // not a press on the cards under it
  }

  // The search box, in the header's free space (24 px, the header's height, so LIST_TOP still holds).
  // Not a text field: the card keeps the keyboard and onKey adds each typed key (lib/search.js says why).
  // The caret always shows: every open takes the keyboard (grab).
  searchBox(t) {
    return h_flex().id("gp-search").flex_1().min_w(0).h(24).px(8).gap(6).items_center().rounded(5).bg(t.raised)
      .tooltip("Search by title, repo, number or branch. Esc clears it.")
      .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
      .child(h_flex().flex_1().min_w(0).items_center()
        .when(!!this.query, (e) => e.child(div().min_w(0).truncate().whitespace_nowrap().text_color(t.foreground).child(this.query)))
        .when(!this.menuPr && !this.ticket && !this.menuUp(), (e) => e.child(div().flex_none().w(1).h(14).bg(t.accent))) // the caret
        .when(!this.query, (e) => e.child(div().ml(2).truncate().text_color(t.dim).child("Type to search"))));
  }

  card(t) {
    const d = this.shown();
    const narrowed = this.isNarrowed();
    const board = this.isBoard();
    const cooling = Date.now() - this.fetchedAt < COOLDOWN;
    const body = v_flex().id("gp-body").on_size_change((sz, cx) => { if (this.cardH !== sz.height) { this.cardH = sz.height; if (this.ticket || this.menuPr) cx.notify(); } }).relative().w(board ? this.boardW() : PANEL_W).p(10).gap(10).rounded(8).border(1).border_color(t.border).bg(t.popover).shadow_lg()
      .text_size(12).text_color(t.foreground)
      .track_focus(this.handle).key_context("GithubPrsCard").on_key_down((e, cx) => this.onKey(e, cx))
      .on_action("gp-enter", (_e, cx) => this.onKey({ key: "enter", modifiers: {} }, cx))
      .on_action("gp-escape", (_e, cx) => this.onKey({ key: "escape", modifiers: {} }, cx))
      .on_action("gp-reviewers", (_e, cx) => this.reviewersKey(cx))
      .on_mouse_down("left", (_e, cx) => { // a click in the card also hands it the arrow keys (and keeps it open until Esc or a click outside)
        if (!this.kbd) { this.kbd = true; this.selKey ??= this.flat()[0]?.key ?? null; }
        if (board) { this.menuPr = null; this.ticket = null; this.revPr = null; this.adding = null; } // a press beside the menu closes it
        this.handle.focus(); cx.notify();
      });
    this.partOf.clear(); this.keyOf.clear(); this.rowY.clear(); this.cursor = 0; this.seen = 0;
    const head = h_flex().gap(8).items_center().px(2)
      .child(this.searchBox(t))
      .when(!!this.latest, (e) => e.child(div().id("gp-update").px(8).h(24).flex().items_center().rounded(5).border(1).border_color(t.accent).text_color(t.accent)
        .tooltip(`Replaces the files in mods/${MOD} with release ${this.latest} from GitHub`)
        .when(!this.updating, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.update(cx)))
        .child(this.updating ? "Updating…" : `Update to ${this.latest}`)))
      .child(h_flex().id("gp-profile").gap(8).items_center().h(24).px(4).rounded(5).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Switch account")
        .on_click((_e, cx) => this.showAccounts(cx))
        .child(this.avatar(this.login(), 20, t))
        .child(div().truncate().text_size(12).text_color(t.foreground).child(this.login())))
      .child(h_flex().flex_none().rounded(5).bg(t.raised).children([["board", "Board"], ["list", "List"]].map(([view, name]) =>
        iconButton(`gp-view-${view}`, view, name, (cx) => this.setView(view, cx), t).when(prefs().view === view, (e) => e.bg(t.selected)))))
      .child(iconButton("gp-settings", "gear", "Settings", (cx) => { this.panel = "settings"; cx.notify(); }, t));
    const foot = h_flex().gap(8).items_center().px(2)
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(this.error || this.jiraError ? (t.ansi1 ?? t.blocked) : t.dim)
        .child(this.error ?? this.jiraError ?? (d ? `Updated ${new Date(this.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · click a PR to open it` : "Loading…")))
      .child(iconButton("gp-refresh", "refresh", cooling ? "Refreshing…" : "Refresh now", (cx) => { this.fetch(cx); cx.notify(); }, t, !cooling));
    body.child(head).child(rule(t));
    if (d && board) {
      const cols = this.boardCols();
      const none = narrowed && !cols.some((c) => c.items.length);
      body.child(none ? div().h(BOARD_H).px(6).text_color(t.dim).truncate().child(`Nothing matches "${this.query.trim()}".`) : this.board(cols, t)).child(rule(t)).child(foot);
      return body.when(!none, (e) => e.children([this.placeSide(cols, t)].filter(Boolean))); // last, so it is drawn over the columns
    }
    if (d) {
      const parts = [];
      const heights = [];
      const rowsOf = (l) => l.length + (prefs().sort === "repo" ? new Set(l.map((p) => p.repo)).size * 0.7 : 0); // group headings
      // Sections go into the list flat, so scroll_to_item can reveal a row, not only its section. Gap 2 + rule margins 8 = SECTION_GAP.
      const add = (nodes, n) => { if (parts.length) parts.push(rule(t).my(8)); parts.push(...nodes); heights.push(HEAD_H + Math.max(1, n) * ROW_H); };
      const mineTags = (p) => this.mineTags(p, t);
      const empty = !narrowed ? "Nothing waiting" : this.query.trim() ? `No PRs match "${this.query.trim()}".` : "No PRs left in this filter. Esc shows all.";
      if (this.finished.length && !narrowed) add(this.cleanSection(t), this.finished.length);
      if (!narrowed || d.review.length || this.only === "review") add(this.section("Review requested", d.review, "review", () => [], t, null, empty), rowsOf(d.review));
      const mineExtra = { fix: d.fix, ready: d.ready, answer: d.answer, folded: d.folded, grouped: d.grouped };
      const turnHeads = d.grouped ? new Set(d.mine.map((p) => p.focus?.turn.group)).size + (d.folded ? 1 : 0) : 0;
      if (!narrowed || d.mine.length || ["mine", "fix", "ready", "answer"].includes(this.only)) add(this.section("My PRs", d.mine, "mine", mineTags, t, mineExtra, empty), rowsOf(d.mine) + turnHeads * 0.45); // a turn heading is ~20 px of a 46 px row
      if (!narrowed || d.other.length || this.only === "other") add(this.section("Also involving me", d.other, "other", () => [], t, null, empty), rowsOf(d.other));
      if (!d.review.length && !d.mine.length && !d.other.length && (!narrowed || !this.only)) parts.unshift(div().px(6).mb(8).text_color(t.dim).truncate()
        .child(!narrowed ? `No open PRs for ${this.login()}.` : empty));
      parts.forEach((node, i) => { const k = this.keyOf.get(node); if (k) this.partOf.set(k, i); });
      const h = heights.reduce((a, b) => a + b, 0) + Math.max(0, heights.length - 1) * SECTION_GAP;
      body.child(v_flex().id("gp-list").track_scroll(this.scroll).w_full().gap(2).h(Math.min(MAX_LIST_H, Math.max(HEAD_H, h))).overflow_y_scrollbar().children(parts)); // HEAD_H: room for the no-match line
    } else {
      body.child(div().text_color(t.dim).child(this.error ?? "Loading…"));
    }
    return body.child(rule(t)).child(foot);
  }

  // ---------- settings: where your repos live ----------

  addFolder(cx) {
    cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: "Add" });
      const roots = rootsOf(currentLogin());
      if (folder && !roots.includes(folder)) setRoots(currentLogin(), [...roots, folder]);
      cx.notify();
    });
  }

  pickWorktreeDir(cx) {
    cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: "Use" });
      if (folder) setShared(KEY_PREFS, { ...prefs(), worktreeDir: folder });
      cx.notify();
    });
  }

  // Avatars are fetched once per login into the app folder (a mod can only draw images from there).
  loadAvatars(logins, cx) {
    for (const login of logins) {
      if (this.avatars.has(login)) continue;
      exec("sh", ["-c", '[ -s "$2" ] || { mkdir -p "$(dirname "$2")" && curl -fsSL -m 10 -o "$2" "https://github.com/$1.png?size=64"; }', "_", login, `${appHome()}/${avatarPath(login)}`])
        .then((r) => { if (r.code === 0) { this.avatars.add(login); cx.notify(); } }).catch(() => {});
    }
  }

  avatar(login, size, t) {
    const initials = (login || "?").slice(0, 2).toUpperCase();
    return Avatar.new().w(size).h(size).flex_none().rounded_full().overflow_hidden().bg(t.raised)
      .when(this.avatars.has(login), (e) => e.image(AvatarImage.new(avatarPath(login)).size_full()))
      .fallback(AvatarFallback.new().size_full().flex().items_center().justify_center().text_size(size * 0.4).text_color(t.dim).child(initials));
  }

  accountsPanel(t) {
    const chosen = prefs().account;
    const acct = (id, login, sub, i) =>
      h_flex().id(`gp-acct-${i}`).gap(8).items_center().px(8).h(36).rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
        .when(chosen === id, (e) => e.bg(t.selected))
        .on_click((_e, cx) => { this.setAccount(id, cx); this.panel = "list"; })
        .child(this.avatar(login, 24, t))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_color(t.foreground).child(login || "—"))
          .child(div().truncate().text_size(10.5).text_color(t.dim).child(sub)))
        .child(div().w(14).text_color(t.accent).child(chosen === id ? "✓" : ""));
    return v_flex().id("gp-body").w(PANEL_W).p(12).gap(8).rounded(8).border(1).border_color(t.border).bg(t.popover).shadow_lg()
      .text_size(12).text_color(t.foreground)
      .child(h_flex().gap(6).items_center().h(24)
        .child(iconButton("gp-back", "back", "Back", (cx) => { this.panel = "list"; cx.notify(); }, t))
        .child(div().font_semibold().text_size(13).child("GitHub account")))
      .child(v_flex().gap(2)
        .child(acct("", this.accounts[0] ?? "", "Follow gh's active account", -1))
        .children(this.accounts.map((a, i) => acct(a, a, "Use this login only", i))))
      .child(div().px(2).text_size(11).text_color(t.dim).child("Nothing is switched globally. The login's token lives only inside the helper process."));
  }

  settings(t) {
    const roots = rootsOf(currentLogin());
    const label = (text) => div().px(2).pt(4).text_size(10.5).font_semibold().text_color(t.dim).child(text.toUpperCase());
    const hint = (text) => div().px(2).text_size(11).text_color(t.dim).child(text);
    const link = (id, text, color, go) => div().id(id).px(8).h(28).flex().items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).text_color(color)
      .on_click((_e, cx) => go(cx)).child(text);
    const choices = (name, list, now, set) => h_flex().gap(4).flex_wrap().children(list.map(([v, text]) =>
      div().id(`gp-${name}-${v}`).px(8).h(26).rounded(6).flex().items_center().cursor_pointer()
        .border(1).border_color(now === v ? t.accent : t.border).hover((s) => s.bg(t.hover))
        .when(now === v, (e) => e.bg(t.selected).text_color(t.foreground))
        .on_click((_e, cx) => { setShared(KEY_PREFS, { ...prefs(), ...set(v) }); cx.notify(); })
        .child(text)));
    const field = (state) => div().px(8).h(28).flex().items_center().rounded(6).border(1).border_color(t.border).bg(t.raised).child(Input.new(state));
    return v_flex().id("gp-body").w(PANEL_W).p(12).gap(8).rounded(8).border(1).border_color(t.border).bg(t.popover).shadow_lg()
      .text_size(12).text_color(t.foreground)
      .child(h_flex().gap(6).items_center().h(24)
        .child(iconButton("gp-back", "back", "Back", (cx) => { this.panel = "list"; cx.notify(); }, t))
        .child(div().font_semibold().text_size(13).child("Settings")))
      .child(label("Sort"))
      .child(h_flex().gap(4).children([["attention", "Needs attention first"], ["recent", "Recent activity"], ["repo", "By repo"]].map(([id, name]) =>
        div().id(`gp-sort-${id}`).flex_1().h(26).rounded(6).flex().items_center().justify_center().cursor_pointer()
          .border(1).border_color(prefs().sort === id ? t.accent : t.border).hover((s) => s.bg(t.hover))
          .when(prefs().sort === id, (e) => e.bg(t.selected).text_color(t.foreground))
          .on_click((_e, cx) => { setShared(KEY_PREFS, { ...prefs(), sort: id }); this.apply(); cx.notify(); })
          .child(name))))
      .child(label("Refresh"))
      .child(h_flex().gap(4).children(EVERY_CHOICES.map((m) =>
        div().id(`gp-every-${m}`).flex_1().h(26).rounded(6).flex().items_center().justify_center().cursor_pointer()
          .border(1).border_color(prefs().everyMin === m ? t.accent : t.border).hover((s) => s.bg(t.hover))
          .when(prefs().everyMin === m, (e) => e.bg(t.selected).text_color(t.foreground))
          .on_click((_e, cx) => { setShared(KEY_PREFS, { ...prefs(), everyMin: m }); cx.notify(); })
          .child(`${m} min`))))
      .child(rule(t))
      .child(label("Filter"))
      .child(hint("Only these orgs or repos (empty = all)"))
      .child(field(this.includeInput))
      .child(hint("Never show these"))
      .child(field(this.excludeInput))
      .child(rule(t))
      .child(label("Jira"))
      .child(hint(this.jiraError ?? (prefs().jira ? `Connected${this.issues ? ` to ${this.issues.sites.join(", ")}` : ""}, read-only. Tickets show on the board until they have a PR.`
        : "Shows your tickets on the board until they have a PR. Signs in through your browser, read-only.")))
      .child(h_flex().gap(4)
        .when(!prefs().jira || !!this.jiraError, (e) => e.child(link("gp-jira-on", this.signingIn ? "Waiting for your browser…" : prefs().jira ? "Connect again…" : "Connect Jira…", t.accent, (cx) => this.connectJira(cx))))
        .when(!!prefs().jira, (e) => e.child(link("gp-jira-off", "Disconnect", t.dim, (cx) => this.disconnectJira(cx)))))
      .when(!!prefs().jira, (e) => e
        .child(hint("Shipping a ticket: when may the agent start to change things?"))
        .child(choices("ship", [[true, "After my OK on its plan"], [false, "Right away"]], prefs().shipAsk, (v) => ({ shipAsk: v })))
        .child(hint("Who reviews its PR? Another agent sends the code to that agent's provider too."))
        .child(choices("reviewer", [["", "Same agent, fresh"], ...this.agents.filter((a) => a.installed).map((a) => [a.key, a.name])], prefs().reviewer, (v) => ({ reviewer: v }))))
      .child(rule(t))
      .child(label("Worktree folder"))
      .child(hint("Where new PR checkouts go, as <folder>/<repo>/<branch>. Existing worktrees stay where they are."))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().px(8).h(28).flex().items_center().rounded(6).bg(t.raised).child(prefs().worktreeDir || "~/.herdr/worktrees (default)"))
        .child(div().id("gp-wt-pick").px(8).h(28).flex().items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).text_color(t.accent)
          .on_click((_e, cx) => this.pickWorktreeDir(cx)).child("Choose…"))
        .when(!!prefs().worktreeDir, (e) => e.child(div().id("gp-wt-reset").px(8).h(28).flex().items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).text_color(t.dim)
          .on_click((_e, cx) => { setShared(KEY_PREFS, { ...prefs(), worktreeDir: "" }); cx.notify(); }).child("Reset"))))
      .child(rule(t))
      .child(label(`Git folders for ${this.login()}`))
      .child(hint("Searched three levels deep for a PR's repo. Folders of your open spaces are always searched too."))
      .child(v_flex().gap(1).children(roots.map((r, i) =>
        h_flex().id(`gp-root-${i}`).gap(6).items_center().px(8).h(28).rounded(6).bg(t.raised).hover((s) => s.bg(t.hover))
          .child(div().flex_1().min_w(0).truncate().child(r))
          .child(div().id(`gp-root-x-${i}`).size(20).rounded(4).flex().items_center().justify_center().cursor_pointer().text_color(t.dim)
            .hover((s) => s.bg(t.hover)).tooltip("Remove")
            .on_click((_e, cx) => { setRoots(currentLogin(), roots.filter((x) => x !== r)); cx.notify(); })
            .child("✕")))))
      .when(roots.length === 0, (e) => e.child(hint("None added yet.")))
      .child(div().id("gp-add").px(8).h(28).flex().items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).text_color(t.accent)
        .on_click((_e, cx) => this.addFolder(cx)).child("+ Add folder…"));
  }

  // ---------- click menu (this mod opened as a popup) ----------

  initMenu(cx) {
    this.menu = true;
    this.at = 0; this.atId = null; // highlighted row, for the arrow keys, and its id (syncAt)
    this.adding = props().adding ? "" : null; this.people = new Map(); // the add-a-reviewer field and its suggestions, as in the bar
    if (props().adding) this.loadPeople(props().pr.repo, cx);
    this.avatars = new Set(props().avatars ?? []); // the reviewers whose picture the bar has on disk
    this.agents = shared(KNOWN_AGENTS)?.[""] ?? []; // Herdr's last list, shown at once
    cx.timer.every(500, () => setShared(KEY_BEAT, Date.now()));
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      try { this.agents = await knownAgents(); } catch { /* keep the cached list */ }
      cx.notify();
    });
  }

  menuRow(id, icon, name, hint, onPick, t) {
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(t.foreground).hover((s) => s.bg(t.selected)).cursor_pointer()
      .on_click((_e, cx) => onPick(cx))
      .child(icon).child(div().flex_1().min_w(0).truncate().child(name)).child(div().flex_none().text_size(11).text_color(t.dim).child(hint));
  }

  renderMenu() {
    if (props().reviewers) return this.renderReviewers();
    const t = theme();
    const pr = props().pr;
    const agents = this.agents.filter((a) => a.installed);
    const close = () => closeOverlay(props().overlay);
    // The bar (always running) does the work, so closing this popup can't cut a checkout short.
    const open = (agent) => {
      close();
      setShared(KEY_REQ, { at: Date.now(), pr, agent: agent ? { name: agent.name, run: agent.run, key: agent.key } : null });
    };
    const browser = () => { close(); setShared(KEY_REQ, { at: Date.now(), pr, browser: true }); };
    const fix = (kind) => { close(); setShared(KEY_REQ, { at: Date.now(), pr, fix: kind }); };
    const review = this.reviewersOf(pr) ? () => { close(); setShared(KEY_REQ, { at: Date.now(), pr, addReviewer: true }); } : null;
    const rows = this.menuRows(pr, agents, t, open, browser, fix, review);
    const back = props().top ? "right" : "left"; // the arrow toward the card
    return v_flex().min_h(0).w_full().h(menuHeight(rows.length)).bg(t.popover).p(5).text_size(12.8)
      .id("gp-menu").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        if (e.key === "down" || e.key === "up") { this.at = (this.at + (e.key === "down" ? 1 : rows.length - 1)) % rows.length; return cx.notify(); }
        if (e.key === "enter") return rows[this.at]?.run();
        if (e.key === back) return close();
        rows.find((r) => r.hint === e.key)?.run();
      })
      .children(this.menuChildren(pr, rows, t));
  }

  // The reviewer popup (bottom bar): the same panel as the card draws in the top bar. Its changes go to the bar.
  renderReviewers() {
    const t = theme();
    const pr = props().pr;
    const rev = this.revMenu(pr);
    const close = () => closeOverlay(props().overlay);
    const back = props().top ? "right" : "left"; // the arrow toward the card
    const rows = rev ? this.revRows(rev) : [];
    return v_flex().min_h(0).w_full().h(revPanelH(rev?.slots ?? props().slots ?? 2)).bg(t.popover).p(5).text_size(12.8).text_color(t.foreground)
      .id("gp-rev-popup").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        if (!rev || this.revKeys(e, rows, rev, [back, "escape"], cx) === "back") return close(); // Esc in the add field closes only the field
        cx.notify();
      })
      .children(rev ? this.reviewerPanel(pr, rows, rev, t) : []);
  }

  render(cx) {
    if (this.picker) return this.picker.render();
    if (this.menu) return this.renderMenu();
    const req = shared(KEY_REQ);
    if (req && req.at !== this.seenReq && (req.reviewer || req.undo)) {
      this.seenReq = req.at; // a reviewer change from the popup: the popup stays open, so the card does too
      cx.spawn(async (cx) => (req.undo ? this.undoReviewer(req.undo, cx) : this.askReviewer(req.pr, req.reviewer.op, req.reviewer.login, cx)));
    } else if (req && req.at !== this.seenReq && req.addReviewer) {
      this.seenReq = req.at; // the row menu's "Add a reviewer": the reviewer popup where the menu was, its add field open
      const a = this.menuAt ?? { cardLeft: this.cardLeft ?? (this.vw || 1200) - PANEL_W - CARD_MARGIN, rowY: (this.vh || 800) - 60, rowH: 28 };
      this.openRevPopup(req.pr, a.cardLeft + PANEL_W, a.rowY, a.rowH, true);
    } else if (req && req.at !== this.seenReq) {
      this.seenReq = req.at;
      this.pinMenu = false;
      if (this.kbd) { this.kbd = false; this.open = false; this.panel = "list"; this.menuPr = null; this.ticket = null; this.revPr = null; }
      this.touch(cx);
      if (req.browser) exec("open", [req.pr.url]).catch(() => {});
      else if (req.fix) this.runFix(req.pr, req.fix, cx);
      else openPr(req.pr, req.agent);
    }
    const breq = shared(KEY_BRANCH_REQ);
    if (breq && breq.at !== this.seenBranchReq) {
      this.seenBranchReq = breq.at;
      cx.spawn(async () => openBranch(breq.repo, breq.branch));
    }
    this.watchHere(cx);
    try { const v = window.viewport_size(); this.vw = v.width; this.vh = v.height; } catch { /* keep the last size */ }
    return this.renderBar();
  }
}
