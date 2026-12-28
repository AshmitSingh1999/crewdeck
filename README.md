# Crewdeck

A small crew of specialist agents for [Claude Code](https://claude.com/claude-code), run by a chief, with a local dashboard that shows which agent is working on what, across all your sessions. Add your own specialists on the go.

**Status: version 0.2, still small.** It shows your projects, sessions and agents with a summarised activity log, and opens new terminal sessions per project. It does not yet let you stop or message an agent from the page (see [What it does not do yet](#what-it-does-not-do-yet)).

## What you get

| Piece | What it does |
|---|---|
| `/crewdeck:chief <task>` | Breaks a task into pieces, hands each to the best specialist, checks the results and gives one answer |
| `/crewdeck:add-agent <speciality>` | Creates a new specialist from a one-line description, for example "an expert in Indian GST rules for small exporters" |
| `/crewdeck:dashboard` | Starts the local dashboard page |
| Dashboard at `http://127.0.0.1:4317` | Your projects on the left, each project's sessions from the last 7 days, and for the chosen session: the current task, the agents handed work (by whom, their task, working or done) and a summarised activity log that updates every 2 seconds |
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

Then watch the dashboard. Each row is one agent: its name, who handed it the work, the task, and what it is doing now. The activity log underneath reads like a short diary: what you asked, each hand-off, runs of tool calls collapsed into one line ("job-scout used WebSearch ×4, WebFetch ×2"), each agent's result and Claude's reply.

A project is any folder a session was started in. To list a folder before its first session, paste its full path under "Add a project folder". "New session" then opens Claude Code there in a terminal; you talk to Claude in the terminal as usual, and the session shows up on the page after your first message.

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
- **Hooks** (`hooks/hooks.json`) run a small script on session start and end, on each prompt, on each tool call, and when an agent starts or stops. The script appends one line to a local log.
- **The dashboard** (`scripts/dashboard.js`) is a dependency-free Node server bound to `127.0.0.1`. It reads the log and serves one page that refreshes every 2 seconds.
- **Opening a session** runs `claude` in a new terminal window in a folder you listed as a project. The page proves it is the page with a token created each time the server starts; requests without it, or from another website, are refused. The folder path is passed as an argument and never pasted into a command line.

## Privacy

Everything stays on your machine. The plugin makes no network calls of its own, and the dashboard listens only on `127.0.0.1`.

While the plugin is enabled, the log records for every Claude Code session: the time, session id, working directory, the first 300 characters of each prompt you type, the name of each tool used, the short description and agent type of each hand-off, and the first 300 characters of each agent's final message and of each reply Claude gives you. It does not record tool inputs or outputs (file contents, commands, search queries) or the full prompt given to an agent.

The log is one file, `~/.claude/crewdeck/events.jsonl`. Delete it whenever you like. Folders you add by hand are kept in `projects.json` beside it. Set `CREWDECK_HOME` to keep it somewhere else.

## What it does not do yet

- **No control of a running agent from the page.** You can start a session from the page, but you cannot stop, pause or message an agent there; you do that in the terminal.
- **Opening a terminal is automated on macOS only.** Elsewhere the page shows the command to run.
- **The activity log is summarised by rules, not by a model:** it collapses and trims what happened; it does not write a narrative.
- **No design, architecture or implementation agents.** The starting crew covers job search, company research and pull-request review. Add others with `/crewdeck:add-agent`.
- **The pull-request reviewer comments but cannot approve.** GitHub does not let an account approve its own pull request; approval needs a separate bot identity.
- **The log grows without limit.** The dashboard reads only the most recent 4 MB.
- **Sessions that started before the plugin was enabled** appear only from their next event.

## Develop

```
npm test                     # 19 tests, no dependencies
claude plugin validate .
claude --plugin-dir .        # run a session with your working copy
```

## License

MIT
