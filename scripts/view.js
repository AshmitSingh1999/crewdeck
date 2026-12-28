// Pure display rules shared by the server (state.js, tests) and the page.
// The server inlines this file into dashboard.html at the marked script
// tag, so the page still loads nothing from anywhere else.
// No DOM, no I/O: every function takes its inputs, including "now".
(function (root) {
  'use strict';

  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const IDLE_AFTER_MS = 30 * 60 * 1000;
  const QUIET_AFTER_MS = 10 * 60 * 1000;
  // Most urgent first. "Needs you" outranks Working: a working session can
  // be blocked on an approval.
  const PHASES = ['needs_you', 'working', 'your_turn', 'idle', 'ended'];
  const PHASE_WORD = { needs_you: 'Needs you', working: 'Working', your_turn: 'Your turn', idle: 'Idle', ended: 'Ended' };
  // What kind of thing a session is waiting on you for. "question" is a
  // heuristic (Claude's reply ended with "?"), so it is worded as such.
  const ASK_WORD = { decision: 'Waiting on a decision', approval: 'Needs your approval', input: 'Needs your input', question: 'Asked you a question' };
  const AGENT_WORD = { working: 'Working', done: 'Done', stopped: 'Stopped' };

  const pad = (n) => String(n).padStart(2, '0');
  const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const parse = (iso) => { const t = Date.parse(iso); return Number.isNaN(t) ? null : t; };
  // Whole calendar days between two moments, in local time.
  const dayDiff = (t, now) => {
    const a = new Date(t), b = new Date(now);
    return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
  };
  const dayTime = (t, now) => {
    const d = new Date(t), dd = dayDiff(t, now);
    if (dd === 1) return 'yesterday ' + hm(d);
    if (dd > 1 && dd < 7) return DAYS[d.getDay()] + ' ' + hm(d);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + hm(d);
  };

  function ago(iso, now) {
    const t = parse(iso);
    if (t == null) return '';
    const s = Math.max(0, Math.floor((now - t) / 1000));
    if (s < 10) return 'just now';
    if (s < 60) return s + ' s ago';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (dayDiff(t, now) === 0) return Math.floor(s / 3600) + ' h ago';
    return dayTime(t, now);
  }

  function clock(iso, now) {
    const t = parse(iso);
    if (t == null) return '';
    const d = new Date(t), dd = dayDiff(t, now);
    if (dd === 0) return hm(d);
    if (dd > 0 && dd < 7) return DAYS[d.getDay()] + ' ' + hm(d);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + hm(d);
  }

  function clockSec(iso) {
    const t = parse(iso);
    if (t == null) return '';
    const d = new Date(t);
    return hm(d) + ':' + pad(d.getSeconds());
  }

  function fullDate(iso) {
    const t = parse(iso);
    if (t == null) return '';
    const d = new Date(t);
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' + hm(d) + ':' + pad(d.getSeconds());
  }

  function duration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return s + ' s';
    const m = Math.floor(s / 60);
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return r ? h + ' h ' + r + ' min' : h + ' h';
  }

  function durationLong(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const parts = [];
    if (h) parts.push(h + ' h');
    if (h || m) parts.push(m + ' min');
    parts.push(r + ' s');
    return parts.join(' ');
  }

  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const shortType = (type) => String(type || '').split(':').pop() || 'agent';
  const tildePath = (p) => String(p || '').replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~');
  const cut = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

  // mcp__plugin_chrome-devtools-mcp_chrome-devtools__new_page
  //   -> "new_page · chrome-devtools"
  function toolLabel(name) {
    const full = String(name || 'tool');
    const m = /^mcp__(.+?)__(.+)$/.exec(full);
    let text = full;
    if (m) {
      const parts = m[1].replace(/^plugin_/, '').split('_').filter(Boolean);
      let server = parts.pop() || m[1];
      if (/^mcp$/i.test(server) && parts.length) server = parts.pop();
      text = m[2] + ' · ' + server;
    }
    return { text: cut(text, 32), title: full };
  }

  function toolsList(counts, max = 6) {
    const items = Object.entries(counts || {}).map(([t, n]) => toolLabel(t).text + (n > 1 ? ' ×' + n : ''));
    const all = Object.entries(counts || {}).map(([t, n]) => t + (n > 1 ? ' ×' + n : ''));
    const text = items.slice(0, max).join(', ') + (items.length > max ? ' +' + (items.length - max) + ' more' : '');
    return { text, title: all.join(', ') };
  }

  function sessionPhase(s, now) {
    if (s.status === 'ended') return 'ended';
    if ((s.asks || []).length) return 'needs_you';
    if (s.status === 'working' || (s.agents || []).some((a) => a.status === 'working')) return 'working';
    const t = parse(s.lastAt);
    return t != null && now - t < IDLE_AFTER_MS ? 'your_turn' : 'idle';
  }

  function topPhase(phases) {
    let best = null;
    for (const p of phases) if (PHASES.includes(p) && (best == null || PHASES.indexOf(p) < PHASES.indexOf(best))) best = p;
    return best;
  }

  function projectLine(p) {
    if (!p.sessions) return 'No sessions yet';
    const urgent = [];
    if (p.needsYou) urgent.push(needWord(p.needsYou));
    if (p.working) urgent.push(p.working + ' working');
    if (p.yourTurn) urgent.push(p.yourTurn + ' your turn');
    if (urgent.length) return urgent.concat(plural(p.sessions, 'session')).join(' · ');
    const rest = [];
    if (p.idle) rest.push(p.idle + ' idle');
    if (p.ended) rest.push(p.ended + ' ended');
    return rest.join(' · ') || plural(p.sessions, 'session');
  }

  const needWord = (n) => n + (n === 1 ? ' needs you' : ' need you');
  const docTitle = (n) => (n > 0 ? '(' + n + ') Crewdeck' : 'Crewdeck');
  function waiting(since, now) {
    const t = parse(since);
    return t == null ? '' : 'waiting ' + duration(now - t);
  }

  // One line saying what is being asked. Fields may be missing (some event
  // shapes are known only from documentation), so every branch has a fallback.
  function askLine(a) {
    const x = a || {};
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    if (x.kind === 'decision') {
      const qs = Array.isArray(x.questions) ? x.questions : [];
      const first = qs[0] ? str(qs[0].question) || str(qs[0].header) : '';
      if (!first) return ASK_WORD.decision;
      return first + (qs.length > 1 ? ' (+' + plural(qs.length - 1, 'more question', 'more questions') + ')' : '');
    }
    if (x.kind === 'approval' || x.kind === 'input') {
      if (str(x.tool) && str(x.detail)) return str(x.tool) + ': ' + str(x.detail);
      if (str(x.text)) return str(x.text);
      if (str(x.tool)) return 'Use ' + str(x.tool);
      return ASK_WORD[x.kind];
    }
    if (x.kind === 'question') return str(x.text) || ASK_WORD.question;
    return 'Needs you';
  }

  // Every open item across sessions, oldest first, with its session.
  function openAsks(sessions) {
    const out = [];
    for (const s of sessions || []) {
      for (const a of s.asks || []) out.push({ ...a, sessionId: s.id, cwd: s.cwd, title: s.title });
    }
    return out.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
  }

  // The session after `currentId` with this phase; sessions arrive most
  // recent first. Wraps round; null when there is none.
  function nextSession(sessions, phase, currentId) {
    const list = sessions.filter((s) => s.phase === phase);
    if (!list.length) return null;
    const i = list.findIndex((s) => s.id === currentId);
    return list[(i + 1) % list.length];
  }

  function orderAgents(agents) {
    const by = (k, dir) => (a, b) => (a[k] < b[k] ? -dir : a[k] > b[k] ? dir : 0);
    const of = (st) => agents.filter((a) => a.status === st);
    return [
      ...of('working').sort(by('startedAt', 1)),
      ...of('stopped').sort(by('endedAt', -1)),
      ...of('done').sort(by('endedAt', -1)),
    ];
  }

  // Where an agent's bar sits on the session's time axis, as fractions of
  // the track width. The axis ends now while the session is working.
  function track(agent, session, now, live) {
    const start = parse(session.startedAt);
    const end = live ? now : parse(session.lastAt);
    const span = end - start;
    if (!(span > 0)) return { left: 0, width: 0 };
    const a0 = parse(agent.startedAt);
    const a1 = agent.endedAt ? parse(agent.endedAt) : now;
    const clamp = (x) => Math.min(1, Math.max(0, x));
    const left = clamp((a0 - start) / span);
    return { left, width: clamp((Math.min(a1, end) - a0) / span) };
  }

  // A turn runs from one prompt to the next. Newest turn first; entries
  // inside a turn stay oldest first.
  function buildTurns(timeline, agents, truncated) {
    const status = new Map((agents || []).map((a) => [a.id, a.status]));
    const turns = [];
    let cur = null;
    for (const e of timeline || []) {
      if (e.kind === 'prompt') {
        cur = { key: e.ts, prompt: e, title: e.text || '', ts: e.ts, endTs: e.ts, entries: [] };
        turns.push(cur);
        continue;
      }
      if (!cur) {
        cur = { key: 'start', prompt: null, title: truncated ? 'Earlier activity' : e.text === 'Session resumed' ? 'Session resumed' : 'Session started', ts: e.ts, endTs: e.ts, entries: [] };
        turns.push(cur);
      }
      cur.entries.push(e);
      cur.endTs = e.ts;
    }
    for (const t of turns) {
      const handed = t.entries.filter((e) => e.kind === 'handoff');
      t.agents = handed.length;
      t.stopped = handed.filter((e) => status.get(e.agentId) === 'stopped').length;
      t.toolCalls = t.entries.filter((e) => e.kind === 'tools').reduce((n, e) => n + Object.values(e.counts || {}).reduce((x, y) => x + y, 0), 0);
      t.durationMs = Math.max(0, (parse(t.endTs) || 0) - (parse(t.ts) || 0));
    }
    return turns.reverse();
  }

  // mode: 'all' | 'handoffs' | 'yours'; agentId narrows to one agent.
  function entryVisible(e, mode, agentId) {
    if (mode === 'yours') return false;
    if (agentId && e.agentId !== agentId && e.byAgentId !== agentId) return false;
    if (mode === 'handoffs') return e.kind === 'handoff' || e.kind === 'ask' || e.kind === 'resolved' || e.kind === 'agent_done' || (e.kind === 'reply' && !!e.text);
    return true;
  }

  // The second line of a session row. The caller appends ago(at) when `at`
  // is set, so that part can refresh on its own.
  function sessionMeta(s, now) {
    const word = PHASE_WORD[s.phase] || 'Idle';
    if (s.phase === 'needs_you') {
      const asks = (s.asks || []).slice().sort((a, b) => (a.since < b.since ? -1 : 1));
      const what = asks.length > 1 ? asks.length + ' open items' : ASK_WORD[(asks[0] || {}).kind] || 'Waiting for you';
      return { text: word + ' · ' + what + ' · ', at: asks[0] ? asks[0].since : s.lastAt };
    }
    if (s.phase === 'working') {
      const quiet = now - (parse(s.lastAt) || now);
      if (quiet >= QUIET_AFTER_MS) return { text: word + ' · quiet ' + duration(quiet), at: null };
      const total = (s.agents || []).length;
      const busy = (s.agents || []).filter((a) => a.status === 'working').length;
      let mid = '';
      if (busy) mid = (busy < total ? busy + ' of ' + total + ' agents' : plural(busy, 'agent')) + ' working · ';
      else if (s.lastTool) mid = 'Claude using ' + toolLabel(s.lastTool).text + ' · ';
      return { text: word + ' · ' + mid, at: s.lastAt };
    }
    if (s.phase === 'your_turn') return { text: word + ' · finished ', at: s.lastAt };
    return { text: word + ' · ', at: s.lastAt };
  }

  const api = {
    IDLE_AFTER_MS, QUIET_AFTER_MS, PHASES, PHASE_WORD, AGENT_WORD, ASK_WORD,
    needWord, docTitle, waiting, askLine, openAsks,
    ago, clock, clockSec, fullDate, duration, durationLong, plural, shortType, tildePath, cut,
    toolLabel, toolsList, sessionPhase, topPhase, projectLine, nextSession, orderAgents, track,
    buildTurns, entryVisible, sessionMeta,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CrewdeckView = api;
})(this);
