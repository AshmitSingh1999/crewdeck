---
name: dashboard
description: Start or open the Crewdeck dashboard, the local page that shows which agent is working on which task. Use when the user asks to see the dashboard, the crew's status, or what the agents are doing.
---

# Crewdeck dashboard

The dashboard is a small local web page at http://127.0.0.1:4317 . It reads the activity log that Crewdeck's hooks write on this machine and shows, across all projects, what is blocked on the user (questions, decisions and approvals, with the question text and options; the user answers in the session's terminal) and how many sessions are working or waiting for the user; each project's sessions; the specialists that were handed work, their task, status and timing; and a summarised activity log, one turn per message. Its "New session" button opens Claude Code in a terminal window in a project's folder. Nothing is sent anywhere.

1. Start it as a background command (so it keeps running while the session continues): `crewdeck-dashboard`
   - If it prints "already running", that is fine.
   - If the command is not found, run `node` on `scripts/dashboard.js` inside the plugin's install directory instead.
   - It needs Node.js 18 or newer. If `node` is missing, tell the user and stop.
2. Give the user the address: http://127.0.0.1:4317 . On macOS, offer to open it with `open http://127.0.0.1:4317`.
3. Tell them once: the page updates by itself (press P to pause); press N or the "need you" count to see what is waiting on them; it shows the last 7 days; set `CREWDECK_PORT` before starting to use another port; the log is at `~/.claude/crewdeck/events.jsonl` and can be deleted at any time.
