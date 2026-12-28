'use strict';
// Turns the activity log (a list of events) into what the dashboard shows:
// sessions, and inside each one the agents that were handed work.

const short = (type) => (type || 'agent').split(':').pop();

function buildState(events) {
  const sessions = new Map();

  for (const ev of events) {
    if (!ev || !ev.session_id || !ev.event) continue;
    let s = sessions.get(ev.session_id);
    if (!s) {
      s = {
        id: ev.session_id, cwd: ev.cwd || '', startedAt: ev.ts, lastAt: ev.ts,
        status: 'working', request: '', lastTool: '', agents: [], _pending: [], _byId: new Map(),
      };
      sessions.set(ev.session_id, s);
    }
    s.lastAt = ev.ts;
    if (ev.cwd) s.cwd = ev.cwd;
    const agent = ev.agent_id ? s._byId.get(ev.agent_id) : null;

    switch (ev.event) {
      case 'SessionStart':
        s.status = 'waiting';
        break;
      case 'UserPromptSubmit':
        s.request = ev.prompt || s.request;
        s.status = 'working';
        break;
      case 'PreToolUse':
        if (ev.tool_name === 'Agent' || ev.tool_name === 'Task') {
          // A hand-off: remember it until the matching agent reports in.
          s._pending.push({
            task: ev.description || '', type: ev.subagent_type || '',
            by: ev.agent_id ? ev.agent_type || 'agent' : 'chief',
          });
        }
        if (agent) agent.lastTool = ev.tool_name;
        else if (!ev.agent_id) { s.lastTool = ev.tool_name; s.status = 'working'; }
        break;
      case 'SubagentStart': {
        if (!ev.agent_id || s._byId.has(ev.agent_id)) break;
        let i = s._pending.findIndex((p) => p.type && (p.type === ev.agent_type || short(p.type) === short(ev.agent_type)));
        if (i < 0) i = s._pending.findIndex((p) => !p.type);
        const p = i >= 0 ? s._pending.splice(i, 1)[0] : null;
        const a = {
          id: ev.agent_id, type: ev.agent_type || 'agent', name: short(ev.agent_type),
          task: p ? p.task : '', handedBy: p ? short(p.by) : 'chief',
          status: 'working', startedAt: ev.ts, endedAt: null, lastTool: '', summary: '',
        };
        s._byId.set(a.id, a);
        s.agents.push(a);
        break;
      }
      case 'SubagentStop':
        if (agent) {
          agent.status = 'done';
          agent.endedAt = ev.ts;
          agent.summary = ev.summary || '';
        }
        break;
      case 'Stop':
        s.status = 'waiting';
        break;
      case 'SessionEnd':
        s.status = 'ended';
        for (const a of s.agents) if (a.status === 'working') { a.status = 'stopped'; a.endedAt = ev.ts; }
        break;
      default:
        break;
    }
  }

  const out = [...sessions.values()].map(({ _pending, _byId, ...s }) => s);
  out.sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
  return { sessions: out };
}

function parseLines(text) {
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { /* skip a damaged line */ }
  }
  return events;
}

module.exports = { buildState, parseLines };
