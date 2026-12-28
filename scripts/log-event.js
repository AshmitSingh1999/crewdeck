#!/usr/bin/env node
'use strict';
// Hook handler. Reads one hook event (JSON) on stdin and appends a trimmed
// copy to the local activity log. It never prints anything and never fails
// the session: a logging problem must not get in the way of real work.
const fs = require('node:fs');
const { home, eventsFile } = require('./paths');

const MAX_TEXT = 300;
const MAX_COMMAND = 120;
const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 4;
const FILE_TOOLS = { Read: 'file_path', Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
const flat = (v) => v.replace(/\s+/g, ' ').trim();
const clip = (v, max = MAX_TEXT) => (typeof v === 'string' ? flat(v).slice(0, max) : undefined);
const obj = (v) => (v && typeof v === 'object' ? v : {});

// AskUserQuestion: each question's text and header and each option's label.
// Option descriptions and other fields stay out of the log.
function questions(input) {
  const list = Array.isArray(obj(input).questions) ? input.questions : [];
  return list.slice(0, MAX_QUESTIONS).map((q) => {
    const opts = Array.isArray(obj(q).options) ? q.options : [];
    return {
      question: clip(obj(q).question) || '',
      header: clip(obj(q).header) || '',
      options: opts.slice(0, MAX_OPTIONS).map((o) => clip(typeof o === 'string' ? o : obj(o).label) || '').filter(Boolean),
    };
  });
}

// A permission request: the tool name, plus the start of a shell command or
// the path of the file a file tool wants to touch. Nothing else.
function permissionDetail(tool, input) {
  const ti = obj(input);
  if (tool === 'Bash') return clip(ti.command, MAX_COMMAND);
  if (FILE_TOOLS[tool]) return clip(ti[FILE_TOOLS[tool]]);
  return undefined;
}

// Claude's final message asks the user something when it ends with a question
// mark, ignoring trailing whitespace, quotes, asterisks and closing brackets.
// A code block, inline code or a URL that happens to end in "?" does not
// count. Returns the final paragraph (its last 300 characters) or null.
const TRAILING = /[\s"'\u201D\u2019\u00BB*)\]}>]+$/;
function askedQuestion(message) {
  if (typeof message !== 'string') return null;
  const paras = message.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
  if (!paras.length) return null;
  const last = paras[paras.length - 1];
  const bare = last.replace(TRAILING, '');
  if (!bare.endsWith('?')) return null;
  const word = bare.split(/\s+/).pop();
  if (/(https?:\/\/|www\.)\S*$/i.test(word)) return null;
  if (!/[\p{L}\p{N}]/u.test(bare)) return null;
  const text = flat(last);
  return text.length > MAX_TEXT ? '…' + text.slice(-(MAX_TEXT - 1)) : text;
}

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
      // Only the hand-off and the questions put to the user are recorded in
      // detail. Other tools are logged by name only, so file contents and
      // commands stay out of the log.
      if (input.tool_name === 'Agent' || input.tool_name === 'Task') {
        const ti = obj(input.tool_input);
        e.description = clip(ti.description);
        e.subagent_type = ti.subagent_type;
      } else if (input.tool_name === 'AskUserQuestion') {
        e.questions = questions(input.tool_input);
      }
      break;
    case 'PostToolUse':
    case 'PostToolUseFailure':
      e.tool_name = input.tool_name;
      break;
    case 'PermissionRequest':
      e.tool_name = typeof input.tool_name === 'string' ? input.tool_name : undefined;
      e.detail = permissionDetail(input.tool_name, input.tool_input);
      break;
    case 'Notification':
      e.notification_type = typeof input.notification_type === 'string' ? input.notification_type : undefined;
      e.message = clip(input.message);
      break;
    case 'SubagentStop':
      e.summary = clip(input.last_assistant_message);
      break;
    case 'Stop': {
      e.summary = clip(input.last_assistant_message);
      const q = askedQuestion(input.last_assistant_message);
      if (q) e.question = q;
      break;
    }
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
module.exports = { trim, askedQuestion };
