'use strict';
// Turns the activity log (a list of events) into what the dashboard shows:
// sessions, the agents that were handed work inside each one, and a short
// summarised timeline of what happened.

const { sessionPhase, topPhase, askLine } = require('./view');

const short = (type) => (type || 'agent').split(':').pop();
const MAX_TIMELINE = 150;
// Claude Code delivers its own notices (a background task finishing, an
// agent's message) as prompts that start with a tag. They are not the user's.
const NOTICE = /^<[a-z][\w-]*[\s>]/i;
const NOTICE_TEXT = { 'task-notification': 'A background task reported back', 'agent-message': 'An agent sent a message back' };
const SLASH_ONLY = /^\/[\w:.-]+$/;

function addEntry(s, entry) {
  s.timeline.push(entry);
  if (s.timeline.length > MAX_TIMELINE) { s.timeline.shift(); s.timelineTruncated = true; }
}

// Tool calls are noisy, so a run of them by the same actor becomes one line:
// "job-scout used WebSearch ×4, WebFetch ×2". Actors are told apart by agent
// id, because parallel agents often share one name.
function addTool(s, who, agentId, tool, ts) {
  const last = s.timeline[s.timeline.length - 1];
  if (last && last.kind === 'tools' && (last.agentId || 'chief') === (agentId || 'chief')) {
    last.counts[tool] = (last.counts[tool] || 0) + 1;
    last.ts = ts;
  } else {
    const entry = { ts, kind: 'tools', who, counts: { [tool]: 1 } };
    if (agentId) entry.agentId = agentId;
    addEntry(s, entry);
  }
}

const bump = (map, key) => { map[key] = (map[key] || 0) + 1; };

// ---- "Needs you": things a session is blocked on the user for ----
// decision: an AskUserQuestion call, open until that tool returns.
// approval / input: a permission request or an MCP input dialog. No event
//   says it was answered, so the next event from the same thread clears it.
// question: Claude's reply ended with a question, open until your next prompt.
const NOTIFY_KIND = { permission_prompt: 'approval', elicitation_dialog: 'input' };
const str = (v) => (typeof v === 'string' ? v : '');

function raise(s, ev, kind, fields) {
  const agentId = str(ev.agent_id);
  const agent = agentId ? s._byId.get(agentId) : null;
  const item = {
    id: kind + ':' + ev.ts + ':' + (agentId || 'main'), kind, since: ev.ts,
    agentId, agent: agentId ? (agent ? agent.name : short(ev.agent_type)) : '', task: agent ? agent.task : '',
    ...fields,
  };
  s.asks.push(item);
  const entry = { ts: ev.ts, kind: 'ask', askKind: kind, who: item.agent || 'chief', text: askLine(item), askId: item.id };
  if (agentId) entry.agentId = agentId;
  addEntry(s, entry);
  return item;
}

function resolve(s, ev, keep, word) {
  const left = [];
  for (const a of s.asks) {
    if (keep(a)) { left.push(a); continue; }
    const entry = { ts: ev.ts, kind: 'resolved', askKind: a.kind, who: a.agent || 'chief', text: word, about: askLine(a), askId: a.id };
    if (a.agentId) entry.agentId = a.agentId;
    addEntry(s, entry);
  }
  s.asks = left;
}

// Applies the clearing rules for one event, before the event itself is handled.
function clearAsks(s, ev) {
  if (!s.asks.length || ev.event === 'Notification') return;
  const from = str(ev.agent_id);
  const realPrompt = ev.event === 'UserPromptSubmit' && !NOTICE.test(ev.prompt || '');
  const turnEdge = ev.event === 'UserPromptSubmit' || ev.event === 'Stop' || ev.event === 'SessionEnd';
  const askTool = ev.tool_name === 'AskUserQuestion';
  // Answering a decision: the tool returns, in the thread that asked.
  if ((ev.event === 'PostToolUse' || ev.event === 'PostToolUseFailure') && askTool) {
    let done = false;
    const word = ev.event === 'PostToolUse' ? 'You answered' : 'Resolved';
    resolve(s, ev, (a) => {
      if (done || a.kind !== 'decision' || a.agentId !== from) return true;
      done = true;
      return false;
    }, word);
  }
  if (ev.event === 'SessionEnd') { resolve(s, ev, () => false, 'Resolved'); return; }
  if (realPrompt) resolve(s, ev, (a) => a.kind !== 'question', 'You answered');
  if (turnEdge && !from) resolve(s, ev, (a) => a.kind !== 'decision', 'Resolved');
  // Approvals: the next event from the thread that asked. The main thread's
  // prompt or stop also clears an agent's, since the turn has moved on.
  resolve(s, ev, (a) => {
    if (a.kind !== 'approval' && a.kind !== 'input') return true;
    if (a.agentId) return !(from === a.agentId || (!from && turnEdge));
    return !!from;
  }, 'Resolved');
}

function buildState(events, now = Date.now()) {
  const sessions = new Map();

  for (const ev of events) {
    if (!ev || !ev.session_id || !ev.event) continue;
    let s = sessions.get(ev.session_id);
    if (!s) {
      s = {
        id: ev.session_id, cwd: ev.cwd || '', startedAt: ev.ts, lastAt: ev.ts,
        status: 'working', request: '', lastReply: '', lastTool: '', prompts: 0, toolCalls: 0, tools: {},
        endReason: '', timelineTruncated: false, asks: [],
        agents: [], timeline: [], _pending: [], _byId: new Map(), _lastReal: '', _resumed: false,
      };
      sessions.set(ev.session_id, s);
    }
    // An idle reminder from Claude Code is not activity in the session.
    const quietNote = ev.event === 'Notification' && !NOTIFY_KIND[ev.notification_type];
    if (!quietNote) s.lastAt = ev.ts;
    // The folder the session started in identifies its project; later events
    // from agents working elsewhere must not move it.
    if (!s.cwd && ev.cwd) s.cwd = ev.cwd;
    const agent = ev.agent_id ? s._byId.get(ev.agent_id) : null;
    if (agent) agent.lastAt = ev.ts;
    clearAsks(s, ev);

    switch (ev.event) {
      case 'SessionStart':
        s.status = 'waiting';
        s._resumed = ev.source === 'resume';
        addEntry(s, { ts: ev.ts, kind: 'start', who: 'session', text: ev.source === 'resume' ? 'Session resumed' : 'Session started' });
        break;
      case 'UserPromptSubmit':
        s.status = 'working';
        if (NOTICE.test(ev.prompt || '')) {
          const tag = /^<([\w-]+)/.exec(ev.prompt)[1].toLowerCase();
          addEntry(s, { ts: ev.ts, kind: 'notice', who: 'session', text: NOTICE_TEXT[tag] || 'Claude Code added a notice' });
          break;
        }
        s.request = ev.prompt || s.request;
        if (ev.prompt && !SLASH_ONLY.test(ev.prompt.trim())) s._lastReal = ev.prompt;
        s.prompts += 1;
        addEntry(s, { ts: ev.ts, kind: 'prompt', who: 'you', text: ev.prompt || '' });
        break;
      case 'PreToolUse': {
        s.toolCalls += 1;
        const handoff = ev.tool_name === 'Agent' || ev.tool_name === 'Task';
        if (handoff) {
          // Remember the hand-off until the matching agent reports in.
          s._pending.push({
            task: ev.description || '', type: ev.subagent_type || '',
            by: ev.agent_id ? ev.agent_type || 'agent' : 'chief', byId: ev.agent_id || '',
          });
        }
        const tool = ev.tool_name || 'tool';
        if (agent) { agent.lastTool = ev.tool_name; agent.toolCalls += 1; bump(agent.tools, tool); }
        else if (!ev.agent_id) { s.lastTool = ev.tool_name; s.status = 'working'; bump(s.tools, tool); }
        if (!handoff) addTool(s, agent ? agent.name : ev.agent_id ? short(ev.agent_type) : 'chief', ev.agent_id, tool, ev.ts);
        if (ev.tool_name === 'AskUserQuestion') {
          const qs = Array.isArray(ev.questions) ? ev.questions : [];
          raise(s, ev, 'decision', {
            questions: qs.filter((q) => q && typeof q === 'object').map((q) => ({
              question: str(q.question), header: str(q.header),
              options: Array.isArray(q.options) ? q.options.filter((o) => typeof o === 'string') : [],
            })),
          });
        }
        break;
      }
      case 'PermissionRequest': {
        // The same request may already be open (one request per thread at a time).
        const from = str(ev.agent_id);
        if (s.asks.some((a) => a.kind === 'approval' && a.agentId === from)) {
          s.asks = s.asks.filter((a) => !(a.kind === 'approval' && a.agentId === from));
        }
        raise(s, ev, 'approval', { tool: str(ev.tool_name), detail: str(ev.detail), text: '' });
        break;
      }
      case 'Notification': {
        const kind = NOTIFY_KIND[ev.notification_type];
        if (!kind) break;
        // Claude Code also notifies about a prompt already open as a request
        // or a question dialog; keep one item and add the message to it.
        const open = s.asks.find((a) => a.kind === kind || a.kind === 'decision');
        if (open) { if (!open.text && open.kind !== 'decision') open.text = str(ev.message); break; }
        raise(s, ev, kind, { tool: '', detail: '', text: str(ev.message) });
        break;
      }
      case 'SubagentStart': {
        if (!ev.agent_id || s._byId.has(ev.agent_id)) break;
        let i = s._pending.findIndex((p) => p.type && (p.type === ev.agent_type || short(p.type) === short(ev.agent_type)));
        if (i < 0) i = s._pending.findIndex((p) => !p.type);
        const p = i >= 0 ? s._pending.splice(i, 1)[0] : null;
        const a = {
          id: ev.agent_id, type: ev.agent_type || 'agent', name: short(ev.agent_type),
          task: p ? p.task : '', handedBy: p ? short(p.by) : 'chief',
          status: 'working', startedAt: ev.ts, endedAt: null, lastAt: ev.ts, lastTool: '', toolCalls: 0, tools: {}, summary: '',
        };
        s._byId.set(a.id, a);
        s.agents.push(a);
        const entry = { ts: ev.ts, kind: 'handoff', who: a.handedBy, to: a.name, text: a.task, agentId: a.id };
        if (p && p.byId) entry.byAgentId = p.byId;
        addEntry(s, entry);
        break;
      }
      case 'SubagentStop':
        if (agent) {
          agent.status = 'done';
          agent.endedAt = ev.ts;
          agent.summary = ev.summary || '';
          addEntry(s, { ts: ev.ts, kind: 'agent_done', who: agent.name, text: agent.summary, agentId: agent.id });
        }
        break;
      case 'Stop':
        s.status = 'waiting';
        s.lastReply = ev.summary || s.lastReply;
        // A newer reply replaces an earlier unanswered question.
        s.asks = s.asks.filter((a) => a.kind !== 'question');
        addEntry(s, { ts: ev.ts, kind: 'reply', who: 'chief', text: ev.summary || '' });
        if (str(ev.question)) raise(s, ev, 'question', { text: str(ev.question) });
        break;
      case 'SessionEnd':
        s.status = 'ended';
        s.endReason = ev.reason || '';
        for (const a of s.agents) if (a.status === 'working') { a.status = 'stopped'; a.endedAt = ev.ts; }
        addEntry(s, { ts: ev.ts, kind: 'end', who: 'session', text: 'Session ended' });
        break;
      default:
        break;
    }
  }

  const out = [...sessions.values()].map(({ _pending, _byId, _lastReal, _resumed, ...s }) => {
    // The row title: the latest real prompt; a bare slash command only when
    // there is nothing better.
    s.title = _lastReal || s.request || (_resumed ? 'Session resumed' : 'Session started');
    s.phase = sessionPhase(s, now);
    return s;
  });
  out.sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
  return { sessions: out };
}

// Groups sessions by the folder they started in, and adds folders the user
// saved by hand so a project shows up before its first session.
// Counts use each session's phase; the project takes its most urgent one.
function buildProjects(sessions, savedPaths = [], now = Date.now()) {
  const projects = new Map();
  const get = (p) => {
    if (!projects.has(p)) {
      projects.set(p, {
        path: p, name: p.split('/').filter(Boolean).pop() || p, saved: false,
        sessions: 0, needsYou: 0, working: 0, yourTurn: 0, idle: 0, ended: 0, phase: null, lastAt: null,
      });
    }
    return projects.get(p);
  };
  const KEY = { working: 'working', your_turn: 'yourTurn', idle: 'idle', ended: 'ended' };
  for (const p of savedPaths) get(p).saved = true;
  for (const s of sessions) {
    if (!s.cwd) continue;
    const pr = get(s.cwd);
    const phase = s.phase || sessionPhase(s, now);
    pr.sessions += 1;
    // needsYou counts open items; a session that needs you is in no other count.
    pr.needsYou += (s.asks || []).length;
    if (KEY[phase]) pr[KEY[phase]] += 1;
    pr.phase = topPhase([pr.phase, phase]);
    if (!pr.lastAt || s.lastAt > pr.lastAt) pr.lastAt = s.lastAt;
  }
  return [...projects.values()].sort((a, b) => {
    if ((a.lastAt || '') !== (b.lastAt || '')) return (a.lastAt || '') < (b.lastAt || '') ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
}

function parseLines(text) {
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { /* skip a damaged line */ }
  }
  return events;
}

module.exports = { buildState, buildProjects, parseLines };
