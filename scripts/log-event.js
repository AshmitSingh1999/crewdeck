#!/usr/bin/env node
'use strict';
// Hook handler. Reads one hook event (JSON) on stdin and appends a trimmed
// copy to the local activity log. It never prints anything and never fails
// the session: a logging problem must not get in the way of real work.
const fs = require('node:fs');
const { home, eventsFile } = require('./paths');

const MAX_TEXT = 300;
const clip = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : undefined);

function trim(input, now) {
  const e = {
    ts: now,
    event: input.hook_event_name,
    session_id: input.session_id,
    cwd: input.cwd,
    agent_id: input.agent_id,
    agent_type: input.agent_type,
  };
  switch (input.hook_event_name) {
    case 'SessionStart':
      e.source = input.source;
      break;
    case 'UserPromptSubmit':
      e.prompt = clip(input.prompt);
      break;
    case 'PreToolUse':
      e.tool_name = input.tool_name;
      // Only the hand-off itself is recorded in detail. Other tools are
      // logged by name only, so file contents and commands stay out of the log.
      if (input.tool_name === 'Agent' || input.tool_name === 'Task') {
        const ti = input.tool_input || {};
        e.description = clip(ti.description);
        e.subagent_type = ti.subagent_type;
      }
      break;
    case 'SubagentStop':
    case 'Stop':
      e.summary = clip(input.last_assistant_message);
      break;
    case 'SessionEnd':
      e.reason = input.reason;
      break;
    default:
      break;
  }
  return e;
}

function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('end', () => {
    try {
      const input = JSON.parse(raw);
      if (!input || !input.hook_event_name || !input.session_id) return;
      fs.mkdirSync(home(), { recursive: true });
      fs.appendFileSync(eventsFile(), JSON.stringify(trim(input, new Date().toISOString())) + '\n');
    } catch {
      // stay silent
    }
  });
}

if (require.main === module) main();
module.exports = { trim };
