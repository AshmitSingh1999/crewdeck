# Crewdeck dashboard: design brief

Scope: `scripts/dashboard.html` only. Written from the page as served at `http://127.0.0.1:4317`, the screenshot `docs/ui/before-1440.png`, the code in `scripts/dashboard.html`, `scripts/dashboard.js`, `scripts/state.js`, `scripts/log-event.js`, and live `/api/state` data from 28 Dec 2026, 15:48 local. That data had 4 projects and 4 sessions. One session had 18 agents, all of type `general-purpose`, 349 tool calls and 112 timeline entries.

The four questions the page must answer, referred to below as Q1 to Q4:

- **Q1:** Is anything working right now, and is anything waiting for me?
- **Q2:** In this project, which session is which?
- **Q3:** In this session, which agent has which task, who handed it over, and is it done?
- **Q4:** What happened, in brief, since I last looked?

---

## 1. Summary

The five changes that matter most:

1. **Add a status bar that covers every project, and show status counts on each project row.** Today the page answers Q1 only for the project you have selected, and session status can contradict agent status (Q1, defects A1 and A2).
2. **Derive one honest session status: Working, Your turn, Idle or Ended.** Show it with an icon and a word, never with colour alone. Today a session whose background agent is still running reads "Waiting for you", and every session left for hours also reads "Waiting for you" (Q1, WCAG 1.4.1).
3. **Lead each agent row with its task, put rows on a shared time track, and group them by status.** All 18 agents in the busiest session are named `general-purpose`, so the name says nothing, and done rows say nothing about the result (Q3, defect A4).
4. **Turn the activity log into collapsible turns, newest turn first.** Each turn opens with your message and a one-line summary ("4 min · 2 agents · 23 tool calls"), and anything new since your last visit is marked. Today the log is a flat list, oldest first, inside a 460 px box that scrolls inside the page (Q4, defect A5).
5. **Keep selection, expanded rows, scroll position and focus across the 2-second redraw, and make the lists real listboxes that work with the keyboard.** Today every redraw replaces the DOM, and the arrow keys do nothing (WAI-ARIA listbox pattern, WCAG 2.4.11, defect A8).

---

## 2. Audit of the current page

For each question, the time and reading it takes today, measured on the screenshot and live data:

| Q | Today | What gets in the way |
|---|---|---|
| Q1 | 5–20 s, and you may get a wrong answer | The rail says "2 sessions working" but not which ones. Project rows count Working but never Your turn. The session status pill can contradict the agent list (A1). |
| Q2 | 3–10 s for each session | Each session row shows the full latest prompt, wrapped to 8 lines in the screenshot, so the column holds one session. The prompt can be system text such as `<agent-message from=…>`. |
| Q3 | 10–30 s | Agent names repeat ("general-purpose" ×18). The task is in the second column. Done rows show no result. There is no grouping, and one long list mixes 1 working agent with 17 done ones. |
| Q4 | 20 s or more | The log runs oldest first in a nested scroll box. Your prompts are bold, full length and dominate it. There are no turn boundaries, no "new since you looked" marker, and times are HH:MM with no day. |

Defects, most harmful first:

- **A1. Session status contradicts agents.** Live: session `4922ba22` has status `waiting` (shown as "Waiting for you") while its agent `a22677b…` is `working`. `state.js` sets `waiting` on `Stop` even when a background agent is still running. The page then tells the owner it is their turn when it is not. (Q1)
- **A2. Nothing is visible across projects.** Working and waiting sessions in other projects are visible only by clicking each project. "Waiting for you" never appears at project level. Also, every session that finished hours ago still reads "Waiting for you", so the label stops meaning anything. (Q1)
- **A3. Session rows are unreadable as a list.** The full prompt wraps without a limit: 8 lines, about 290 px for one row in the screenshot. A system hand-back shows as the title (live, `web-app`: request begins `<agent-message from="a61a…`). The "Working" pill sits in the middle of the wrapped text. (Q2)
- **A4. Agent rows show the wrong field first.** The name column (160 px) shows `general-purpose` on every row, and the task comes second. A done row shows "done in 7 min" but no outcome: `summary` is empty for all 12 done agents in the live data. Working and done agents are interleaved, newest first. (Q3)
- **A5. The activity log is unstructured.** It is chronological, oldest first, capped at 460 px inside a page that also scrolls, so there are two scroll bars. Raw MCP tool names run across the full width (`mcp__plugin_chrome-devtools-mcp_chrome-devtools__new_page`). "Claude finished its turn" with an empty reply adds a line that says nothing. The screenshot shows `<task-notification>` rendered as "You …". The current `state.js` already filters it, so the running server is an older copy and needs a restart. (Q4)
- **A6. Contrast failures:**
  - In dark mode, the primary button's white text on `#7aa2ff` is **2.49:1**, which fails WCAG 1.4.3 (4.5:1).
  - In light mode, the muted text `#667085` on the selected-row background `#e8efff` is **4.32:1**, which also fails 1.4.3.
  - In light mode, the idle dot `#98a2b3` on white is **2.58:1**, which fails 1.4.11 (3:1).
- **A7. Status is carried by colour alone in places.** The agent status dot is colour only; its meaning appears only as text in another column ("done in" or "stopped after"), and for a working agent not at all ("started 3 s ago"). This fails WCAG 1.4.1. The pulse runs forever beside other content, which also falls under WCAG 2.2.2 (moving content lasting more than 5 s).
- **A8. Every redraw destroys interaction state.** `render()` calls `replaceChildren()` on all three columns, so keyboard focus is lost on each redraw. The lists are `<button>` stacks with no `listbox` role, no arrow keys and no `aria-selected`. Scroll position is kept only for the log, and only partly.
- **A9. Hierarchy and wasted space:**
  - "New session" wraps to two lines at 1440 px.
  - The project path breaks mid-word ("…/cr / ewdeck").
  - The detail headline is the generic word "Session".
  - The five stat chips give equal weight to "0 agents used" and "0 working now".
  - The empty agent card takes 140 px to say nothing.
- **A10. Narrow widths:** Below 1000 px the three columns stack, so the detail starts below the full project list and the full session list. There is no layout for 768 or 360 px, and the 320 px reflow case (WCAG 1.4.10) is untested.
- **A11. Errors and staleness are quiet.** "Server not reachable" appears only in 12 px muted text in the rail. The rest of the page keeps showing old data as if it were live.
- **A12. "Add a project" is always on screen.** It permanently takes 200 px at the bottom of the rail for an action used rarely.

---

## 3. What the best tools do

### Borrowed

| Pattern | Where it is used | Why it fits Crewdeck |
|---|---|---|
| A status shown as **icon + colour + word**, never colour alone. Group status uses the highest-attention member. No more than five or six distinct indicators on screen. | Carbon status indicator pattern; Primer `StateLabel` (status sets icon, colour and accessible label) | Answers Q1 without relying on colour (A7). The "group takes the highest" rule gives project rows and the status bar their state. |
| A **status icon to the left of the job name**, with the whole row clickable to drill in. | GitHub Actions visualization graph | Session and agent rows scan down a fixed left column of icons (Q1, Q3). |
| **Bars on a shared time axis**, one per item, ordered by start, so overlap and duration are visible at a glance. Hover gives exact timing. | Chrome DevTools Network "Waterfall" column | Shows which agents ran in parallel, which is still running, and how long each took, in one 200 px column (Q3: "see agents visually"). It is a cheap form of the trace or span view. |
| **Collapsed steps with their own duration, expandable, with failures auto-expanded.** | GitHub Actions run logs | Maps to log *turns*: the latest turn and any turn with a stopped agent start expanded, others collapsed to a summary line (Q4: "summarised log"). |
| A **vertical timeline with a small badge per event** and condensed rows for minor events. Each item carries its own meaning, not the separator. | Primer `Timeline` (badge, body, `condensed`, `Break`) | Gives the log entries a consistent anatomy: hand-offs and results get full rows, tool runs get condensed ones. |
| **Single-key list navigation (`J`/`K` as well as `↑`/`↓`).** | Linear Inbox | The owner keeps a terminal open beside the page, and single-key navigation is idiomatic for that user. |
| **A priority split: items that need you are separated from other updates.** | Linear Inbox ("Priority" tab) | Justifies the status bar's "Your turn" count and treating Your turn as the top attention state after Working (Q1). |

### Rejected

- **Kanban boards** (columns per status). With 1–2 working agents and 15 or more done ones, most columns would be empty or overflowing. Moving cards between columns on each 2-second redraw also breaks the stable-position rule (§4, P3).
- **Full trace trees** with nested spans and expand/collapse per level, as in observability tools. Hand-offs here are almost always one level deep: chief to agent. A flat list with a "from" field carries the same information. The Jaeger and Grafana pages I opened did not describe their trace layouts, so I do not cite them for detail.
- **Node-graph views** (boxes and arrows, like the Actions graph itself). Too costly in one HTML file, and a graph of one hub with 18 spokes tells you less than a list.
- **KPI tiles and charts** ("349 tool calls" in 32 px). None of the four questions is about volume, so counts stay as small text in meta lines.
- **Toasts for each event.** With 2-second updates from several sessions they would be constant noise. WCAG 4.1.3 guidance also warns against over-chatty live updates.
- **Infinite pulse animations** for the working state. They fall under WCAG 2.2.2 and carry no extra information after the first second.

---

## 4. Design principles for Crewdeck

Each principle can be tested.

- **P1. Q1 in one glance.** At any width, without clicking or scrolling, the top 48 px of the page say how many sessions are Working and how many are Your turn across all projects. Test: hide everything below 48 px; the answer is still there.
- **P2. Every status has a shape and a word.** In greyscale, every status can still be told apart. Test: turn on a greyscale filter (macOS Accessibility > Display > Color filters).
- **P3. Nothing moves under your cursor.** A redraw never changes the selected item, the expanded rows, the focused element, the scroll position of any pane, or the order of rows above the one you are reading. New rows appear at a predictable place: the top of a list, or the end of a turn. Test: hover a row and focus an agent, wait 30 s with activity running; focus and position are unchanged.
- **P4. Every text slot has a line limit and an empty wording.** No user-supplied text wraps beyond its stated limit, and no slot shows blank, `undefined` or `""`. Test: the long-text and empty-text checks in §11.
- **P5. Motion means "just happened".** Animation runs only for 0–3 s after an event and never loops. With reduced motion on, nothing animates. Test: watch a working session for 10 s without new events; nothing moves.

---

## 5. Layout

### Regions

1. **Status bar** (top, full width, 48 px, sticky):
   - Left: the wordmark "Crewdeck".
   - Centre-left: attention counts ("2 working", "1 your turn"), each a button that cycles through those sessions.
   - Right: the connection state ("Live", "Paused" or "Offline 12 s") and a Pause button.
2. **Project rail:** project rows, each with its counts. At the bottom is an "Add project" disclosure, collapsed by default.
3. **Session list**, for the selected project:
   - A sticky header with the project name, its path on one line ending in "…", and a "New session" button.
   - Session rows below the header.
4. **Detail**, for the selected session:
   - A header and a "Now" line.
   - Agents, with time tracks.
   - Activity, as turns.

   One scroll for the whole pane, with no nested log scroll.

The rail and session list scroll on their own, below the status bar. The detail pane scrolls on its own, and its section headers stick at the top of the pane.

### Breakpoints

| Width | Grid | Notes |
|---|---|---|
| ≥ 1200 px (1440 design) | `248px 340px minmax(0,1fr)` | Detail content `max-width: 1040px`, padding 24 px |
| 900–1199 px (1024) | `216px 300px minmax(0,1fr)` | Agent track column narrows to 140 px |
| 600–899 px (768) | `300px minmax(0,1fr)` | No rail. A native `<select>` project switcher sits in the session-list header, with option text such as "crewdeck — 1 working". Agent track is hidden and duration text stays. |
| < 600 px (360) | one column | List view or detail view, chosen by the presence of `#s=` in the URL hash. The detail has a "← Sessions" back button. Status bar counts shorten to "2 ● 1 ◆". |

Below 600 px everything reflows to a single column at 320 px with no horizontal scroll (WCAG 1.4.10).

### 1440 × 900

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Crewdeck   [● 2 working] [◆ 1 your turn]                                ● Live · 2 s  [Pause] │ 48
├──────────────┬───────────────────────────┬───────────────────────────────────────────────────┤
│ PROJECTS     │ crewdeck                  │ ● Working   can you fully work on the UI for this… │
│ ● crewdeck   │ ~/Desktop/crewdeck        │ crewdeck · started 15:30 · 17 min · 28 tools · 5 msg│
│   1 working  │           [+ New session] │ ─────────────────────────────────────────────────── │
│ ● web-app │ ────────────────────────  │ NOW  general-purpose · UI research and design brief │
│   1 working  │ ● can you fully work on…  │      using WebFetch · 4 s ago                       │
│ ○ billing-api │   Working · 1 agent · 4 s │ ─────────────────────────────────────────────────── │
│   2 ended    │                           │ AGENTS  1 working · 0 done          15:30 ── 15:48  │
│ ○ distribus… │                           │ ● UI research and design brief  general… ▕   ██▶ 1m │
│   no sessions│                           │ ─────────────────────────────────────────────────── │
│              │                           │ ACTIVITY   [All] [Hand-offs] [Your messages]        │
│              │                           │ ▾ You: can you fully work on the UI for this…  15:46│
│              │                           │     2 min · 1 agent · 6 tools   ● 3 new             │
│              │                           │   ⚒ chief  Bash, ToolSearch, new_page · chrome-dev… │
│              │                           │   → chief handed to general-purpose: UI research…   │
│              │                           │   ⚒ general-purpose  Read, Bash, WebFetch ×3        │
│ + Add project│                           │ ▸ You: c brother also along with the liitle… 15:36  │
└──────────────┴───────────────────────────┴───────────────────────────────────────────────────┘
```

### 1024 × 768

The layout is the same as 1440 with columns 216 / 300 / fluid (508 px). Agent rows drop the type column into a second line, and the track is 140 px.

### 768 × 1024

```
┌──────────────────────────────────────────────────────────┐
│ Crewdeck  [● 2 working] [◆ 1 your turn]   ● Live [Pause] │
├────────────────────┬─────────────────────────────────────┤
│ [crewdeck — 1 wo ▾]│ ● Working  can you fully work on…   │
│ [+ New session]    │ crewdeck · 17 min · 28 tools        │
│ ● can you fully…   │ NOW general-purpose · UI research…  │
│   Working · 4 s    │ AGENTS 1 working                    │
│                    │ ● UI research and design brief  1 m │
│                    │ ACTIVITY …                          │
└────────────────────┴─────────────────────────────────────┘
```

### 360 × 740, list view and detail view

```
┌────────────────────────────┐   ┌────────────────────────────┐
│ Crewdeck   ● 2  ◆ 1   Live │   │ Crewdeck   ● 2  ◆ 1   Live │
│ [crewdeck — 1 working   ▾] │   │ ← Sessions                 │
│ [+ New session]            │   │ ● Working                  │
│ ● can you fully work on    │   │ can you fully work on the  │
│   the UI for this part…    │   │ UI for this part bro? do…  │
│   Working · 1 agent · 4 s  │   │ 17 min · 28 tools · 5 msg  │
│ ○ earlier session…         │   │ NOW general-purpose …      │
└────────────────────────────┘   │ AGENTS …  ACTIVITY …       │
                                 └────────────────────────────┘
```

---

## 6. Design tokens

All tokens are CSS custom properties on `:root`. Dark values apply under `@media (prefers-color-scheme: dark)`. There is no manual theme switch; the page follows the system setting, as the current page already does.

### Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F5F6F8` | `#0F1115` | page, session list, detail |
| `--surface` | `#FFFFFF` | `#16191F` | rail, status bar, cards, expanded panels |
| `--hover` | `#EEF0F3` | `#1D2129` | row hover |
| `--sel` | `#E9EFFD` | `#1B2740` | selected row |
| `--chip` | `#EEF0F3` | `#222732` | code, filter chips (off) |
| `--border` | `#E2E5EA` | `#2A2F38` | decorative separators only (not needed to identify a control, so outside WCAG 1.4.11) |
| `--control` | `#7D8491` | `#6B7380` | input and outline-button borders (need 3:1) |
| `--text` | `#15171C` | `#ECEEF2` | primary text |
| `--text-2` | `#4F5664` | `#B3B9C4` | secondary text, meta |
| `--text-3` | `#5E6572` | `#9AA1AD` | timestamps, counts |
| `--accent` | `#2557D6` | `#7AA7FF` | selection bar, focus ring, primary button, links |
| `--on-accent` | `#FFFFFF` | `#0F1115` | text on the primary button |
| `--work` / `--work-bg` | `#1F5FD1` / `#EAF1FE` | `#6EA8FF` / `#16233B` | Working |
| `--turn` / `--turn-bg` | `#8A5300` / `#FFF4E0` | `#F0B350` / `#2B2111` | Your turn |
| `--done` / `--done-bg` | `#176E33` / `#E8F5EC` | `#4CC26E` / `#14281B` | Done |
| `--stop` / `--stop-bg` | `#B42318` / `#FDECEA` | `#FF7B72` / `#2E1716` | Stopped, Offline |
| `--idle` | `#5E6572` | `#9AA1AD` | Idle, Ended |

Computed contrast ratios (WCAG relative-luminance formula, rounded down to 2 places). Text pairs need 4.5:1; icon, track and control pairs need 3:1.

| Pair | Light | Dark |
|---|---|---|
| text on bg / surface / sel / hover | 16.58 / 17.93 / 15.56 / 15.70 | 16.27 / 15.15 / 12.81 / 13.89 |
| text-2 on bg / surface / sel / hover | 6.82 / 7.37 / 6.40 / 6.46 | 9.59 / 8.93 / 7.55 / 8.18 |
| text-3 on bg / surface / sel / hover | 5.42 / 5.87 / 5.09 / 5.14 | 7.27 / 6.77 / 5.72 / 6.20 |
| accent on bg / surface / sel | 5.69 / 6.15 / 5.34 | 7.92 / 7.38 / 6.24 |
| on-accent on accent (primary button) | 6.15 | 7.92 |
| work on bg / surface / sel / work-bg | 5.37 / 5.81 / 5.04 / 5.12 | 7.84 / 7.30 / 6.17 / 6.51 |
| turn on bg / surface / sel / turn-bg | 5.85 / 6.33 / 5.49 / 5.81 | 10.14 / 9.45 / 7.99 / 8.48 |
| done on bg / surface / sel / done-bg | 5.86 / 6.34 / 5.50 / 5.64 | 8.32 / 7.75 / 6.56 / 6.86 |
| stop on bg / surface / sel / stop-bg | 6.08 / 6.57 / 5.71 / 5.75 | 7.49 / 6.98 / 5.90 / 6.66 |
| idle on bg / surface / sel / hover | 5.42 / 5.87 / 5.09 / 5.14 | 7.27 / 6.77 / 5.72 / 6.20 |
| text / text-2 on chip | 15.70 / 6.46 | 12.87 / 7.59 |
| control on surface / bg (3:1 needed) | 3.76 / 3.48 | 3.68 / 3.95 |
| focus ring (accent) on surface / sel (3:1 needed) | 6.15 / 5.34 | 7.38 / 6.24 |

Status colours are used as text as well as icons, so every one of them clears 4.5:1 on every background it can sit on.

### Type

The font stack is the system UI stack: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. Monospace is `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` (paths and the copyable command only). Use `font-variant-numeric: tabular-nums` on all times, durations and counts.

| Role | Size / line height | Weight |
|---|---|---|
| Session title (detail) | 18 / 26 px | 600 |
| Pane title (project name) | 15 / 22 px | 600 |
| Row primary | 14 / 20 px | 500 (selected or unread 600) |
| Body, log entries | 13 / 20 px | 400; actor names 600 |
| Meta, secondary | 12 / 16 px | 400 |
| Section label (AGENTS, ACTIVITY) | 11 / 16 px, `letter-spacing: .06em`, uppercase | 600, `--text-3` |
| Status bar counts | 13 / 20 px | 600 |
| Monospace | 12 / 18 px | 400 |

### Spacing, radius, elevation, sizes

- **Spacing scale:** 2, 4, 8, 12, 16, 24, 32 px. Pane padding is 16 px (rail, list) and 24 px (detail ≥ 900 px; 16 px below). Gap between detail sections is 24 px.
- **Radius:** 4 px for chips, code and the track bar; 6 px for buttons and inputs; 8 px for cards and expanded panels; 999 px for status pills.
- **Elevation:**
  - None on panes. Separation comes from `--border`, since one flat level suits a monitoring surface.
  - The sticky status bar and sticky section headers get `box-shadow: 0 1px 0 var(--border)`.
  - The status-bar popover, if used later, gets `0 4px 16px rgb(0 0 0 / .12)` (dark `.4`).
- **Row heights:**
  - Project row: 52 px, two lines.
  - Session row: 60 px, two lines.
  - Agent row: 44 px, one line (≥ 1200 px); 60 px, two lines, below that.
  - Turn header: 52 px.
  - Log entry: minimum 28 px, condensed tool row 24 px.
- **Target size:** every pointer target is at least 24 × 24 px (WCAG 2.5.8). Icon-only buttons are 32 × 32 px.
- **Focus ring:** `outline: 2px solid var(--accent); outline-offset: 2px`, or `-2px` inside rows so it is not clipped by the pane. Always `:focus-visible`.

### Motion

| What | Duration / easing | Reduced motion |
|---|---|---|
| Working icon "ping": ring scales 1→1.8 and fades, **3 times**, when that session or agent gets a new event, then stops | 900 ms each, `ease-out` | none; the icon is static |
| New row highlight: background `--sel` → transparent | 1500 ms, `ease-out`, once | none; the "New" label still shows |
| Expand and collapse (agent detail, turns) | 0 ms (instant) | same |
| Working track bar: right edge grows with the clock | updated on each redraw, no CSS animation | same |

Nothing loops, which keeps all animation inside the 5-second allowance of WCAG 2.2.2. `@media (prefers-reduced-motion: reduce)` sets `animation: none; transition: none`.

---

## 7. Components

### 7.1 Status indicator (shared)

- **Anatomy:** a 16 × 16 inline SVG icon, a gap of 6 px, then a label in the status colour (12 px, weight 600) when shown as a pill. As a pill it has a status `-bg` background, padding 2 × 8 px, height 20 px and radius 999 px.
- **Shapes:**

| Status | Icon (16 px SVG) | Label |
|---|---|---|
| Working | filled circle r=5, plus a ping ring on new events | Working |
| Your turn | filled diamond (square r=5 rotated 45°) | Your turn |
| Idle | hollow circle r=5, stroke 2 | Idle |
| Ended | filled square 8 × 8, `--idle` | Ended |
| Done | circle r=7 with check, stroke 2 | Done |
| Stopped | circle r=7 with ×, stroke 2 | Stopped |

- **Modifier "quiet":** a Working session or agent with no event for ≥ 10 min shows `Working · quiet 12 min` in `--text-2`. It is a modifier, not a new colour.
- Icons inside rows carry `aria-hidden="true"`. The row's accessible name includes the label word.

**Session status, derived in the page** (replaces the server's three values):

1. **Working:** `status === 'working'` **or** any agent is `working`.
2. **Your turn:** `status === 'waiting'` and the last event was under 30 min ago.
3. **Idle:** `status === 'waiting'` and the last event was 30 min ago or more.
4. **Ended:** `status === 'ended'`.

**Project status** is the highest of its sessions, in the order Working > Your turn > Idle > Ended, following Carbon's "group takes the highest-attention" rule.

### 7.2 Status bar

- **Anatomy:**
  - Wordmark (15 px, weight 700).
  - Count buttons: `● 2 working`, `◆ 1 your turn`. Each is 32 px high, padding 0 × 10 px, radius 6 px, shown only when its count is above 0.
  - When both counts are 0: the text "Nothing running" in `--text-2`.
  - Right side: connection state and a Pause or Resume button (32 px, outline).
- **States:**
  - Count button hover: `--hover`. Focus: ring. Pressed: it selects the next matching session after the current one, in order of last activity across all projects, then wraps. The project changes if needed.
  - Connection "Live": a `●` in `--done`, the word "Live", then "updated 2 s ago".
  - Connection "Paused": a `‖` icon, "Paused", in `--text-2`.
  - Connection "Offline": `×` in `--stop`, "Offline · retrying (12 s)".
  - When the connection is Offline for more than 6 s, the whole page shows a 32 px banner under the status bar: "Can't reach the Crewdeck server. Showing data from 15:47. Start it with /crewdeck:dashboard." It has `--stop-bg` and `--stop` text, and `role="status"`.
  - Loading (first fetch not yet back): the counts area shows "Connecting…".
- **Pause:** stops redrawing and fetching, for reading or copying. While paused, the Pause button reads "Resume". Required by WCAG 2.2.2 for auto-updating content.
- **Overflow:** counts never wrap. Below 600 px, labels shorten to the icon and the number, and the accessible name stays the full words.

### 7.3 Project row (rail)

- **Anatomy:** 52 px high, padding 8 × 16 px. Left: the project status icon (§7.1). Line 1: the project name (14/20, weight 500, one line with ellipsis). Line 2: counts (12/16, `--text-2`), for example `1 working · 1 your turn · 3 sessions` or `2 ended`.
- **Selected:** `--sel` background, a 3 px left bar in `--accent`, name weight 600.
- **States:**
  - Hover: `--hover`.
  - Focus: inset ring.
  - Working: the icon pings on new events.
  - Empty project: line 2 reads "No sessions yet".
  - Very long name: ellipsis, full name in `title`.
  - Saved project whose folder no longer exists: no API signal exists today, so nothing changes.
- **Empty rail:** "No projects yet. Start Claude Code in any folder, or add one below."
- **Order:** as the API returns it (most recent activity first). Rows do not reorder while one is focused. Reordering waits until focus leaves the rail, as required by P3.
- **Keyboard:** see §8 (listbox).

### 7.4 Add project disclosure

- **Anatomy:** a collapsed button at the rail foot, `+ Add project`, 32 px high, full width minus 32 px. Expanded:
  - A label "Full path of a folder".
  - An input (32 px high, `--control` border, monospace 12 px, placeholder `/Users/you/code/my-app`).
  - "Add" (primary) and "Cancel" (text) buttons.
- **States:**
  - Error from the server: shown under the input in `--stop`, with `aria-describedby` on the input and focus kept in the input.
  - Success: the form collapses and the new project is selected.
  - Esc in the input collapses the form.

### 7.5 Session list header and New session

- **Anatomy:**
  - The project name (15/22, weight 600).
  - The path in monospace 12 px `--text-3`, one line, `direction: rtl; text-overflow: ellipsis`, so the end of the path stays visible ("…/Desktop/crewdeck"); full path in `title`. Use `~` for the home directory when it matches `/Users/<name>` or `/home/<name>`.
  - The "New session" button: primary, 32 px high, never wraps (`white-space: nowrap`), with a 16 px terminal icon followed by text.
- **States:**
  - Hover: background `color-mix` 8 % darker.
  - Focus: ring.
  - Busy: disabled, text "Opening…".
- **After pressing:**
  - **Opened:** an inline note under the header (`role="status"`): "Terminal opened in crewdeck. The session appears here after your first message." A placeholder row ("Waiting for your first message…", Idle icon, italic) sits at the top of the list until a session with a newer `startedAt` appears, or for 5 min.
  - **Could not open:** "Couldn't open a terminal. Run this yourself:", then a monospace command block with a 32 px "Copy" button that changes to "Copied" for 2 s.
  - **Error:** the server's message in `--stop`.
  - The note has a × close button (32 px) and dismisses itself when the project changes.

### 7.6 Session row

- **Anatomy:** 60 px, padding 10 × 16 px, with columns `16px 1fr auto`.
  - Status icon.
  - Line 1: **title** (14/20, weight 500, one line with ellipsis).
  - Line 2: meta (12/16, `--text-2`): `Working · 1 of 18 agents working · 4 s ago`.
  - Right: the relative time is on line 2, so there is no right column at narrow widths.
- **Title rule:** the latest *real* prompt. A real prompt is one that does not start with a `<tag` and is not only a slash command, when there is another prompt. Fallbacks: "Session started" if there is none, and "Session resumed" for `source=resume`.
- **Meta line by status:**
  - Working: `Working · N agents working · 4 s ago`, or `Working · Claude using Bash` when no agent is working.
  - Your turn: `Your turn · finished 2 min ago`.
  - Idle: `Idle · 3 h ago`.
  - Ended: `Ended · yesterday 18:04`.
- **Selected:** `--sel`, left bar. **Unread** (an event newer than this session's last-seen time): title weight 600 and a 6 px `--accent` dot before the time, plus the text "new" for screen readers.
- **Order:** last activity first. The same reorder deferral applies as on the rail.
- **Empty list:** "No sessions in the last 7 days. Press New session to start one here."
- **Long text:** one line with ellipsis. The full title is in `title` and in the detail header.

### 7.7 Detail header and Now line

- **Header:**
  - Status pill.
  - Title (18/26, weight 600, at most 2 lines with `-webkit-line-clamp: 2`). Click "Show full message" (a text button, only when clamped) to expand it.
  - A meta line (12/16, `--text-2`, wraps at `·`): `crewdeck · started 15:30 · 17 min · 5 messages · 28 tool calls · 1 agent`.
- **Now line** (a 40 px band, `--surface`, radius 8 px, padding 8 × 12 px), by status:
  - Working, with agents working: `NOW  general-purpose · UI research and design brief — using WebFetch · 4 s ago`. With several working: `NOW  3 agents working: Write HLD designs 1-5, Write LLD…`, one line with ellipsis.
  - Working, chief only: `NOW  Claude is using Bash · 4 s ago`. Long tool names are shortened by the §9 rule.
  - Your turn or Idle: `Claude finished 2 min ago.` plus `Last reply: …`, 2 lines max, or `Reply text was not recorded.` in `--text-3`.
  - Ended: `Session ended yesterday 18:04 (you exited)` when `endReason` is available (D5), otherwise `Session ended yesterday 18:04`.
- **No session selected:** "Choose a session to see its agents and activity." If the project has no sessions, the detail shows the same empty text as the list, plus the New session button.

### 7.8 Agents section

- **Header** (sticky inside the detail pane, 36 px): `AGENTS` followed by `1 working · 12 done · 1 stopped`. On the right, a time-axis caption `15:30 – now` that sits above the track column.
- **Row** (≥ 1200 px, 44 px), columns `16px minmax(0,1fr) 120px 200px 64px 24px`:
  1. Status icon.
  2. **Task** (14/20, weight 500, one line with ellipsis). Empty task: "No task description" in `--text-3`, italic.
  3. Agent type, shortened to the part after `:` (12, `--text-2`, ellipsis).
  4. **Track:** a 6 px bar, vertically centred, on a 1 px `--border` baseline. `left = (startedAt − session.startedAt) / (end − session.startedAt)` and `width = (endedAt or now − startedAt) / same`, with a 3 px minimum. The end is `now` while working and `session.lastAt` otherwise. The fill is the status colour. A working bar has a square right end plus a 2 px-wide `--work` cap. Hover or focus on the row shows `title`: `15:36:04 → 15:43:42 (7 min 38 s)`.
  5. Duration (12, tabular, right-aligned): `7 min`, or `1 min…` while working.
  6. Chevron (expand).
- **900–1199 px:** 60 px rows; type moves under the task on line 2 as `general-purpose · from chief`; track is 140 px.
- **< 900 px:** no track; line 2 reads `general-purpose · from chief · 7 min`.
- **States:**
  - Hover: `--hover`.
  - Focus: inset ring.
  - Selected as log filter: `--sel` plus a left bar.
  - Working: the icon pings on new events, and line 2 or the type cell is replaced by `using WebFetch · 25 tools`.
  - Done: check icon, duration `done in 7 min`.
  - Stopped: × icon, `stopped after 3 min`.
  - Quiet: §7.1 modifier.
- **Expanded panel** (button `aria-expanded`; panel 16 px padding, `--surface`, radius 8):
  - Definition list: `Handed over by` (`chief` or an agent type), `Type` (full, for example `crewdeck:job-scout`), `Started 15:36:04`, `Finished 15:43:42`.
  - `Tools`: `WebSearch ×4, WebFetch ×2, Read` (D3; until then, `25 tool calls · last: WebFetch`).
  - `Result`: the final message, up to 6 lines, then "Show more", or `No final message was recorded.`
  - A button `Show only this agent in Activity` (D2).
- **Grouping and order:** working (by start, oldest first), then stopped, then done (newest finish first). When there are more than 8 done agents, show the newest 5 and a `Show 7 more done` text button (32 px). Its state survives redraws.
- **Empty:** a single 32 px line, `No agents yet. When Claude hands work to an agent, it appears here.`, not a 140 px card.

### 7.9 Activity section

- **Header** (sticky, 36 px):
  - `ACTIVITY`.
  - A segmented filter (3 buttons, each 28 px high and 24 px minimum width, `aria-pressed`): `All` · `Hand-offs & results` · `Your messages`.
  - When an agent filter is on, a removable chip: `general-purpose: UI research…  ×`.
- **Turns:** a turn is the run of entries from one real `prompt` up to the next. Entries before the first prompt form a turn titled "Session started". Notices stay in the turn they fall in. Turns are shown **newest first**; entries inside a turn run oldest first.
- **Turn header** (a 52 px button, `aria-expanded`):
  - Line 1: chevron (▸ or ▾), `You` in weight 600, then the prompt text (14/20, one line with ellipsis), and the clock time on the right (12, `--text-3`).
  - Line 2 (12, `--text-2`): `4 min · 2 agents · 23 tool calls`, plus `· ● 3 new` in `--accent` when entries are newer than last-seen, plus `· 1 stopped` in `--stop` when relevant.
  - Duration runs from the prompt to the last entry in the turn. While it is the live turn: `4 min so far`.
- **Expanded by default:** the newest turn, and any turn containing new entries or a stopped agent (as Actions does for failed steps). All others are collapsed. A user's expand or collapse overrides the default and is remembered per turn.
- **Entry** (minimum 28 px; columns `16px 1fr auto`; icon, text, clock):
  - `handoff`: → arrow icon, text `chief handed to general-purpose: Write DP and interval guides`, with the actor in weight 600.
  - `agent_done`: check icon in `--done`, text `general-purpose finished: Write DP and interval guides`, using the task looked up by agent (D2), then the result text if any (2 lines, then "Show more").
  - `tools` (condensed, 24 px, `--text-2`): wrench icon, text `general-purpose  Read, Bash, WebFetch ×3`. Tool names are shortened (§9). More than 6 distinct tools: `+4 more`, with the full list in `title`.
  - `reply`: speech icon, `Claude replied: …` (2 lines max). An empty reply becomes `Claude finished its turn` in `--text-3`, and is dropped entirely in the "Hand-offs & results" filter.
  - `prompt`: not an entry, because it is the turn header.
  - `notice`: an info icon, `A background task reported back`, in `--text-3`.
  - `start` / `end`: `Session started`, `Session resumed`, `Session ended`, in `--text-3`.
- **New entries** (ts > last-seen) get a 2 px `--accent` left bar and a once-only highlight. The first new entry is preceded by a divider labelled `New since 15:41`.
- **Truncation:** when the server indicates the timeline was cut (D6), the last line of the oldest turn reads `Older activity isn't kept. Showing the last 150 events.`
- **Empty:** `Nothing has happened in this session yet.`

### 7.10 Loading, error and offline states (page level)

- **First load:** each pane shows 3 skeleton rows: `--hover` blocks at the row height, no shimmer (P5). The status bar shows "Connecting…".
- **Offline:** the banner (§7.2). Data stays visible but is dimmed to `opacity: .7`, and the relative times stop counting.
- **API returns non-JSON or 500:** same as offline, with the text "The Crewdeck server returned an error."

---

## 8. Interaction and accessibility

### Structure

- Use `<header>` for the status bar, `<nav aria-label="Projects">`, `<section aria-label="Sessions in crewdeck">` and `<main aria-label="Session">`.
- Section headings are real `<h2>` and `<h3>` elements.
- Add a skip link, "Skip to session", as the first focusable element. It is visible on focus.

### Lists

- The project list and session list are each `role="listbox"` with `aria-label`. Rows are `role="option"` with `aria-selected`.
- Use a roving `tabindex` (the selected row is `0`, others `-1`).
- Selection follows focus. This is acceptable here because selecting only changes the detail pane, which APG lists as an option.
- Keys, as in APG listbox:

| Key | Action |
|---|---|
| `↑` / `↓`, also `K` / `J` | previous or next row, and select it |
| `Home` / `End` | first or last row |
| type-ahead | rail only; jumps to the project name |

- The agent list is a plain `<ul>`. Each row is a `<button aria-expanded>`, so `Enter` or `Space` toggles it.
- Turn headers are `<button aria-expanded aria-controls>`.

### Global keys

These are ignored while focus is in an input.

| Key | Action |
|---|---|
| `Tab` | skip link → status bar counts → Pause → project list → Add project → New session → session list → Now line links → agent rows → activity filter → turn headers → entry "Show more" buttons |
| `[` / `]` | previous or next project |
| `W` | jump to the next Working session (same as the status-bar button) |
| `Y` | jump to the next Your-turn session |
| `Esc` | clear the agent filter, else collapse the focused expanded row, else close the New session note |
| `P` | pause or resume live updates |

Shortcuts are listed in the Pause button's `title` and in a one-line hint at the foot of the rail (`↑↓ move · W working · Y your turn · P pause`), shown at ≥ 1200 px.

### Focus

- Use `:focus-visible` rings as specified.
- Sticky headers use `scroll-padding-top: 88px` on the detail pane (status bar 48 + section header 36 + 4), so a focused row is never hidden under them (WCAG 2.4.11).

### Live region

- Use one visually hidden `<div role="status" aria-live="polite">` outside all panes. It is **not** the log. The log is prepended to, and `role="log"` assumes appending at the end (MDN), so the activity list gets no live role.
- It announces only for the **selected session**:
  - status changes ("Session is now your turn")
  - agent started ("general-purpose started: UI research and design brief")
  - agent finished ("… finished", "… stopped")
- Coalesce changes that land within 5 s into one message ("2 agents finished"). Never announce tool calls.
- It announces nothing while paused or while the window is hidden (`document.hidden`).
- This follows WCAG 4.1.3 and its guidance against chatty updates.

### What survives a redraw, and how

| State | Kept in | Restored by |
|---|---|---|
| Selected project and session | the URL hash `#p=<path>&s=<id>` (`encodeURIComponent`) and JS | reading the hash on load; on redraw the selection is kept; if the session vanished (older than 7 days), select the newest one in the project and say so in the Now line |
| Expanded agents, "show more done", expanded or collapsed turns, "Show more" on texts | JS `Set`s keyed by agent id, turn's prompt `ts`, entry `ts+kind` | consulted when building rows |
| Activity filter, agent filter | JS | as above; reset when the session changes |
| Scroll position of each pane | read `scrollTop` of rail, list and detail before the redraw | set after. Because new turns are added at the top, if the detail is scrolled (> 0) add the height difference of content above the viewport, measured from the first visible element's `data-key` offset before and after, so the reading position does not jump |
| Keyboard focus | `document.activeElement.dataset.key` (every focusable row or button has a stable `data-key`) | `querySelector('[data-key="…"]').focus({preventScroll:true})` |
| Text selection | if `getSelection()` is non-empty inside the detail | postpone the redraw until it is cleared or 10 s pass |
| Last-seen per session | `localStorage['crewdeck.seen.<id>']` = the ISO of the newest event shown | updated when the session has been visible with the tab focused for 3 s, and on leaving it. "New" markers compare against the value captured when the session was opened, so they don't vanish while you read |
| Reorder deferral | a "frozen order" copy of project and session ids while focus or the pointer is inside that list | released on `focusout` or `pointerleave` + 2 s |

The existing signature check (`lastSig`) stays. Relative times refresh with a light update every 10 s: only `[data-ago]` text nodes are rewritten, with no full redraw, so the 20-second full redraw goes away.

---

## 9. Content rules

**Voice:** plain, present tense, no exclamation marks. "Claude" is the main session, called "chief" only where the data names the hand-off source. "You" is the owner.

**Status words, exactly:** `Working`, `Your turn`, `Idle`, `Ended` (sessions); `Working`, `Done`, `Stopped` (agents); modifier `quiet 12 min`.

**Time:**

| Age | Text |
|---|---|
| < 10 s | `just now` |
| 10–59 s | `12 s ago` |
| 1–59 min | `4 min ago` |
| 1–23 h | `2 h ago` |
| yesterday | `yesterday 18:04` |
| older | `Mon 18:04` (within 7 days) |

- Clocks use 24-hour `HH:MM` when the time is today, otherwise `Mon HH:MM`. Every time has `title` set to the full local date and time, for example `Mon 28 Dec 2026, 15:47:12`.
- Durations: `45 s`, `7 min`, `1 h 12 min`. In phrases: `done in 7 min`, `stopped after 3 min`, `4 min so far`.

**Counts:** use the singular for 1 ("1 agent"). Omit zero parts in meta lines ("0 working" is never shown), except where the zero is the answer ("No agents yet").

**Tool names:**
- `mcp__<server>__<tool>`: show `<tool> · <server>`, where the server is its last `-`/`_` segment group with any `plugin_` prefix removed. Example: `mcp__plugin_chrome-devtools-mcp_chrome-devtools__new_page` becomes `new_page · chrome-devtools`.
- Other names are shown as given.
- Longer than 32 characters: truncate with `…`, full name in `title`.

**Agent type:** show the part after the last `:`; the full type goes in the expanded panel.

**Text from logs:**
- Collapse whitespace.
- Never render as HTML (keep `textContent`).
- Each slot has a line clamp: row titles 1, detail title 2, results 6, replies 2.
- Text that starts with `<` and a tag name is a system notice; never show it as a title (D1).

**Empty states:**

| Where | Text |
|---|---|
| no projects | `No projects yet. Start Claude Code in any folder, or add one below.` |
| no sessions | `No sessions in the last 7 days. Press New session to start one here.` |
| no session selected | `Choose a session to see its agents and activity.` |
| no agents | `No agents yet. When Claude hands work to an agent, it appears here.` |
| no activity | `Nothing has happened in this session yet.` |
| no task | `No task description` |
| no result | `No final message was recorded.` |
| no reply | `Reply text was not recorded.` |

**Errors** say what happened, then what to do:
- `Can't reach the Crewdeck server. Showing data from 15:47. Start it with /crewdeck:dashboard.`
- `That folder doesn't exist on this machine. Give the full path, for example /Users/you/code/my-app.`
- `Couldn't open a terminal. Run this yourself:`

---

## 10. Data the design needs

Each item is derivable from the hook events already logged (session start and end, user prompt, tool use by name, sub-agent start and stop with type and final message). Each change is to `scripts/state.js`; `log-event.js` needs no change.

- **D1. Treat any prompt starting with `<tag`, such as `<agent-message`, as a notice.** Change the regex in `UserPromptSubmit` from `^<(task-notification|system-reminder)\b` to `^<[a-z][\w-]*[\s>]`. *Why:* the live `web-app` session's `request` is a sub-agent hand-back, so its row and detail title are wrong (A3, Q2).
- **D2. Give `agentId` to every timeline entry produced by or about an agent** (`handoff`, `agent_done`, `tools`). In `addTool`, merge consecutive tool entries by `agentId || 'chief'`, not by display name. *Why:* all 18 agents share the display name `general-purpose`. Without an id the log cannot be filtered to one agent, `agent_done` cannot show the agent's task, and tool runs from parallel agents merge wrongly (Q3, Q4).
- **D3. Add `agent.tools`, a map of tool name to count** (from `PreToolUse` with `agent_id`). *Why:* the "Tools" line in the expanded agent panel is the "little details" request, and it is the only per-agent activity signal when the final message is empty (Q3).
- **D4. Add `session.tools`**, the same map for the chief's own calls (`PreToolUse` without `agent_id`). *Why:* for the turn summary and the Now line when no agent runs. *Optional:* the turn summary can count from `tools` entries instead.
- **D5. Add `session.endReason`** (from `SessionEnd.reason`, which `log-event.js` already records). *Why:* "Ended (you exited)" versus "Ended (cleared)" explains why a session stopped (Q1 for ended sessions). Low priority.
- **D6. Add `session.timelineTruncated: true`** when `addEntry` has dropped entries (cap 150). *Why:* the log must not imply that the oldest turn shown is the start of the session (Q4).

No other field is assumed. The derived statuses (Your turn, Idle, quiet), turns, unread state and display names are computed in the page.

**Observed, no change needed:** every `SubagentStop` and `Stop` in the live log has an empty `summary`. The hooks reference documents `last_assistant_message` on both events, so either these agents ended without one or the current Claude Code build omits it. The design never depends on that text being present.

**Later (out of scope: it needs an event outside the allowed set):** a "Needs approval" state from the `Notification` hook (`permission_prompt`, fired after about 6 s of an unanswered permission prompt) would answer Q1's "waiting for me" more exactly than Your turn does. Add `Notification` to `hooks/hooks.json` in a later version, and then a fifth session status `Needs you`, with a `--stop` diamond, ranked above Working.

---

## 11. Acceptance checklist

1. At 1440 × 900, the status bar shows `● N working` and `◆ N your turn` counts for all projects. They match a manual count from `/api/state` using the §7.1 derivation.
2. A session whose agent is still running while the session's own status is `waiting` shows **Working**, not "Your turn".
3. A session whose last event is 30 min or more old, with status `waiting`, shows **Idle**.
4. Pressing the `● working` count button, or `W`, selects the next Working session, switching project if needed. Repeated presses cycle through them.
5. Every project row shows a status icon and a counts line. Projects with no sessions read "No sessions yet".
6. With a greyscale filter on, every status in the rail, session list, agent list and pills can be told apart by shape and word.
7. Every session row is exactly one title line and one meta line. No `<agent-message`, `<task-notification` or `<system-reminder` text appears as a title (needs D1).
8. "New session" fits on one line at 1024 px and above. Pressing it shows the inline note and a placeholder row.
9. Agent rows lead with the task. The busiest session shows working agents first, then done. With more than 8 done agents only 5 show, with a "Show N more done" button.
10. Each agent row has a track bar. Bars of agents that ran in parallel overlap horizontally. A working bar reaches the right edge.
11. Expanding an agent shows: handed over by, type, start and finish times, tools, and result or "No final message was recorded."
12. "Show only this agent in Activity" filters the log to that agent's entries (needs D2). `Esc` clears the filter.
13. The activity log shows turns newest first. Only the newest turn, and turns with new entries, are expanded by default. Each turn header shows duration, agents and tool calls.
14. There is only one scrollbar in the detail pane: no nested log scroll.
15. MCP tool names show as `new_page · chrome-devtools`, not the raw `mcp__…` name.
16. After leaving a session and returning once new events have arrived, a `New since HH:MM` divider and `● N new` turn marker appear.
17. With activity running, focus an agent row and expand two turns, then wait 30 s. Focus, expansion and the detail scroll position are unchanged.
18. In the project and session lists, `↑`/`↓`/`J`/`K`/`Home`/`End` move the selection, and `Tab` leaves the list in one press.
19. Every interactive element shows a 2 px accent focus ring when reached by keyboard. No focused element is hidden under a sticky header.
20. Pressing `P` (or Pause) stops updates, and "Paused" shows in the status bar. Pressing it again resumes.
21. Stop the server: within 6 s a banner names the time of the data shown and how to restart. Data dims but stays readable.
22. In dark mode, the primary button text is dark on light blue: `#0F1115` on `#7AA7FF`, 7.92:1.
23. With reduced motion on, nothing animates. Without it, the working icon pings only after a new event and stops within 3 s.
24. At 768 px wide there is no rail, the project `<select>` works, and the detail is visible without scrolling past lists.
25. At 360 px wide (and at 320 px) there is no horizontal scrolling. Choosing a session shows the detail, and "← Sessions" returns to the list.
26. Long text (a 300-character prompt, a 300-character task) never exceeds its line clamp anywhere. Empty task, reply and result slots show the §9 wording.
27. Every pointer target measures at least 24 × 24 px in DevTools.
28. A screen reader announces "general-purpose finished: …" once when an agent in the selected session finishes, and announces nothing for tool calls.

---

## 12. Sources

All opened and read for this brief:

- WCAG 2.2 Understanding 1.4.3 Contrast (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- WCAG 2.2 Understanding 1.4.1 Use of Color: https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
- WCAG 2.2 Understanding 1.4.11 Non-text Contrast: https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- WCAG 2.2 Understanding 1.4.10 Reflow: https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
- WCAG 2.2 Understanding 2.2.2 Pause, Stop, Hide: https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html
- WCAG 2.2 Understanding 2.4.11 Focus Not Obscured (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html
- WCAG 2.2 Understanding 2.5.8 Target Size (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- WCAG 2.2 Understanding 4.1.3 Status Messages: https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
- WAI-ARIA Authoring Practices, Listbox pattern: https://www.w3.org/WAI/ARIA/apg/patterns/listbox/
- MDN, ARIA `log` role: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/log_role
- MDN, `prefers-reduced-motion`: https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion
- Carbon Design System, Status indicator pattern: https://carbondesignsystem.com/patterns/status-indicator-pattern/
- Primer, StateLabel: https://primer.style/product/components/state-label/
- Primer, Timeline: https://primer.style/product/components/timeline/
- GitHub Docs, Using the visualization graph (Actions): https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/monitoring-workflows/using-the-visualization-graph
- GitHub Docs, Using workflow run logs: https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/monitoring-workflows/using-workflow-run-logs
- Chrome DevTools, Network features reference, Waterfall: https://developer.chrome.com/docs/devtools/network/reference#waterfall
- Linear Docs, Inbox: https://linear.app/docs/inbox
- Claude Code Docs, Hooks reference (event list, Notification types, SubagentStart and SubagentStop inputs, `last_assistant_message`): https://code.claude.com/docs/en/hooks

Opened but not cited for substance, because the page did not contain what was needed:

- Jaeger frontend UI docs (https://www.jaegertracing.io/docs/latest/frontend-ui/) and Grafana traces visualization (https://grafana.com/docs/grafana/latest/panels-visualizations/visualizations/traces/): neither describes its span timeline layout.
- Apple HIG Dark Mode (https://developer.apple.com/design/human-interface-guidelines/dark-mode): the page text did not load, so it is not cited.
