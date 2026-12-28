# Crewdeck

A small crew of specialist agents for [Claude Code](https://claude.com/claude-code), run by a chief, with a local dashboard that shows which agent is working on what, across all your sessions. Add your own specialists on the go.

**Status: version 0.4, still small.** It shows your projects, sessions and agents with a summarised activity log, shows every place a session is waiting on you (a question, a decision or an approval), and opens new terminal sessions per project. It does not yet let you stop or message an agent from the page (see [What it does not do yet](#what-it-does-not-do-yet)).

## What you get

| Piece | What it does |
|---|---|
| `/crewdeck:chief <task>` | Breaks a task into pieces, hands each to the best specialist, checks the results and gives one answer |
| `/crewdeck:add-agent <speciality>` | Creates a new specialist from a one-line description, for example "an expert in Indian GST rules for small exporters" |
| `/crewdeck:dashboard` | Starts the local dashboard page |
| Dashboard at `http://127.0.0.1:4317` | A status bar with what needs you and how many sessions are working or waiting for you across all projects; your projects; each project's sessions from the last 7 days; and for the chosen session: what is happening now, the agents handed work (task, who handed it over, working, done or stopped, on a shared time track) and the activity log as one collapsible turn per message. Updates every 2 seconds |
| "New session" button | Opens Claude Code in a terminal window in the chosen project's folder (macOS Terminal; on other systems it gives you the command to run) |

### The starting crew

| Agent | Speciality |
|---|---|
| `company-researcher` | Sourced company profiles, with depth on Indian B2B companies |
| `job-scout` | Live job openings that fit a profile, ranked with reasons |
| `resume-tailor` | Tailors a resume and cover note to one posting, using only what is true |
| `interview-coach` | Interview preparation built from the role, the company and your own experience |
| `pr-reviewer` | Reviews a pull request and reports findings by severity; never merges |

Specialists can hand work to each other: the interview coach asks the company researcher for the company profile instead of doing that research itself.

## Install

You need Claude Code and Node.js 18 or newer.

```
claude plugin marketplace add AshmitSingh1999/crewdeck
claude plugin install crewdeck@crewdeck
```

Or, inside a Claude Code session:

```
/plugin marketplace add AshmitSingh1999/crewdeck
/plugin install crewdeck@crewdeck
```

To try it from a local copy without installing: `claude --plugin-dir /path/to/crewdeck`.

## Use

```
/crewdeck:dashboard
/crewdeck:chief Find backend roles in Bengaluru that fit resume.md, profile the top three companies, and tailor my resume for the best one
```

Then watch the dashboard. The bar at the top counts sessions that are **Working** and sessions where it is **Your turn**, across all projects; click a count to go to the next one. Each session reads Needs you, Working, Your turn, Idle (your turn, but nothing for 30 minutes) or Ended, always as an icon and a word.

### Needs you

The first count in the bar, "▲ 2 need you", is everything that is blocked on you, across all projects. Click it or press `N` to open the list, oldest first. Each item says what kind it is, the project and session, the agent and its task if an agent raised it, the question, the options offered, and how long it has been waiting:

- **Waiting on a decision:** Claude or an agent asked you a question with options (the AskUserQuestion tool). It closes when you answer.
- **Needs your approval:** Claude Code asked permission to use a tool, for example to run a command or edit a file. **Needs your input:** an MCP server opened a dialog for you.
- **Asked you a question:** Claude's last reply ended with a question mark. This is a guess from the text, so it is labelled separately; it closes when you next send a message.

You answer in the session's terminal, as usual: the page shows and routes, it does not answer. Choosing an item opens its session, which shows the question at the top, and the activity log records the ask and when it was answered or resolved. A session that needs you shows that before Working or Your turn everywhere. New items are announced to screen readers, and the tab title shows the count, for example "(2) Crewdeck", so a background tab tells you. Desktop alerts are off until you press "Turn on desktop alerts" in the list; the browser asks for permission only then.

For the chosen session, each agent row leads with its task, then the agent type and a bar on the session's time axis, so you can see which agents ran in parallel. Click a row for who handed it over, its start and finish times, the tools it used and its final message, or to show only that agent in the log. The activity log is one turn per message you sent, newest first: each turn has a summary line ("4 min · 2 agents · 23 tool calls"), and what arrived since you last looked is marked as new. Inside a turn: each hand-off, runs of tool calls collapsed into one line ("job-scout  WebSearch ×4, WebFetch ×2"), each agent's result and Claude's reply.

The page keeps your place: selection, opened rows, scroll position and keyboard focus survive the live updates. Keys: `N` opens what needs you (and moves to the next item there); `↑` `↓` (or `J` `K`), `Home`, `End` move in the project and session lists and in that list; `[` `]` previous and next project; `W` next working session; `Y` next session waiting for you; `P` pause or resume updates; `Esc` closes the Needs you list, clears the agent filter or closes what is open. It works from phone width up, in light and dark mode, and respects reduced motion.

A project is any folder a session was started in. To list a folder before its first session, use "Add project" below the project list and paste its full path. "New session" then opens Claude Code there in a terminal; you talk to Claude in the terminal as usual, and the session shows up on the page after your first message.

To add a specialist of your own:

```
/crewdeck:add-agent an expert in researching B2B distribution companies in India
```

It is saved as a plain Markdown file in `~/.claude/agents/` (or the project's `.claude/agents/`), which you can edit by hand. The chief picks it up alongside the built-in crew.

## How it works

```
Claude Code session(s) ── hooks ──▶ ~/.claude/crewdeck/events.jsonl ──▶ dashboard (127.0.0.1:4317)
        │
        └─ chief ──▶ specialist agents ──▶ other specialists
```

- **Agents** are Markdown files in `agents/`, each with a description (when to use it), a tool list (what it may touch) and instructions.
- **The chief** is a skill: instructions that make the main session coordinate, delegate and check, instead of doing everything itself.
- **Hooks** (`hooks/hooks.json`) run a small script on session start and end, on each prompt, on each tool call, when an agent starts or stops, when a question tool returns, on each permission request and on each Claude Code notification. The script appends one line to a local log.
- **The dashboard** (`scripts/dashboard.js`) is a dependency-free Node server bound to `127.0.0.1`. It reads the log and serves one self-contained page (`scripts/dashboard.html`, with the display rules from `scripts/view.js` inlined) that refreshes every 2 seconds.
- **Opening a session** runs `claude` in a new terminal window in a folder you listed as a project. The page proves it is the page with a token created each time the server starts; requests without it, or from another website, are refused. The folder path is passed as an argument and never pasted into a command line.

## Privacy

Everything stays on your machine. The plugin makes no network calls of its own, and the dashboard listens only on `127.0.0.1`.

While the plugin is enabled, the log records for every Claude Code session: the time, session id, working directory, the first 300 characters of each prompt you type, the name of each tool used, the short description and agent type of each hand-off, and the first 300 characters of each agent's final message and of each reply Claude gives you. Since 0.4 it also records, to show what needs you:

- for each question asked with the AskUserQuestion tool: the text and header of each question and the label of each option (each up to 300 characters, at most 4 questions with 4 options each); option descriptions are not recorded. When that tool returns or fails: its name only, not your answer;
- for each permission request: the tool name, plus the first 120 characters of the command for `Bash`, or the file path for `Read`, `Write`, `Edit`, `MultiEdit` and `NotebookEdit`. Nothing else from the request;
- for each Claude Code notification: its type and the first 300 characters of its message;
- when Claude's final message ends with a question mark: the last 300 characters of its final paragraph.

Apart from those, it does not record tool inputs or outputs (file contents, commands, search queries), your answers, or the full prompt given to an agent.

The log is one file, `~/.claude/crewdeck/events.jsonl`. Delete it whenever you like. Folders you add by hand are kept in `projects.json` beside it. Set `CREWDECK_HOME` to keep it somewhere else.

## What it does not do yet

- **No control of a running agent from the page.** You can start a session from the page, but you cannot stop, pause or message an agent there; you do that in the terminal.
- **Opening a terminal is automated on macOS only.** Elsewhere the page shows the command to run.
- **The activity log is summarised by rules, not by a model:** it collapses and trims what happened; it does not write a narrative.
- **No design, architecture or implementation agents.** The starting crew covers job search, company research and pull-request review. Add others with `/crewdeck:add-agent`.
- **The pull-request reviewer comments but cannot approve.** GitHub does not let an account approve its own pull request; approval needs a separate bot identity.
- **The log grows without limit.** The dashboard reads only the most recent 4 MB.
- **Sessions that started before the plugin was enabled** appear only from their next event.
- **Approvals have no "answered" event.** Claude Code reports a permission request but not your reply, so an approval stays listed until the next event from that session (or from the agent that asked): its next tool call, reply, message or end. If you approve the last step of a turn, it clears when Claude replies.
- **"Asked you a question" is a guess:** it means Claude's last reply ended with a question mark (code and links ending in "?" are ignored). It may list a rhetorical question, and miss a question phrased without one.
- **No answering from the page.** Answer in the session's terminal.

## Develop

```
npm test                     # 63 tests, no dependencies
claude plugin validate .
claude --plugin-dir .        # run a session with your working copy
```

The dashboard's design (layout, colours, wording, keyboard map and an acceptance checklist) is in `docs/ui/design-brief.md`. It was written by `.claude/agents/ui-design-researcher.md`, a project agent you can run before changing the page.

## License

MIT
