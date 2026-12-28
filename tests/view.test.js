'use strict';
// Pure display helpers shared by the server and the page (scripts/view.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../scripts/view');

// Local times, so the tests pass in any time zone.
const at = (d, h, m, s = 0) => new Date(2026, 11, d, h, m, s).getTime();
const iso = (ms) => new Date(ms).toISOString();
const NOW = at(28, 15, 48); // Monday 28 Dec 2026, 15:48

test('relative times follow the content rules', () => {
  assert.equal(V.ago(iso(NOW - 4000), NOW), 'just now');
  assert.equal(V.ago(iso(NOW + 5000), NOW), 'just now', 'a clock slightly ahead is not "in the future"');
  assert.equal(V.ago(iso(NOW - 12000), NOW), '12 s ago');
  assert.equal(V.ago(iso(NOW - 4 * 60000 - 30000), NOW), '4 min ago');
  assert.equal(V.ago(iso(at(28, 13, 40)), NOW), '2 h ago');
  assert.equal(V.ago(iso(at(27, 18, 4)), NOW), 'yesterday 18:04');
  assert.equal(V.ago(iso(at(24, 18, 4)), NOW), 'Thu 18:04');
  assert.equal(V.ago(iso(at(1, 9, 0)), NOW), '1 Dec 09:00');
  assert.equal(V.ago('', NOW), '');
});

test('clock times: HH:MM today, otherwise with the day; full date for tooltips', () => {
  assert.equal(V.clock(iso(at(28, 9, 5)), NOW), '09:05');
  assert.equal(V.clock(iso(at(27, 18, 4)), NOW), 'Sun 18:04');
  assert.equal(V.fullDate(iso(at(28, 15, 47, 12))), 'Mon 28 Dec 2026, 15:47:12');
  assert.equal(V.clockSec(iso(at(28, 15, 36, 4))), '15:36:04');
});

test('durations: short and long forms', () => {
  assert.equal(V.duration(45000), '45 s');
  assert.equal(V.duration(7 * 60000 + 38000), '7 min');
  assert.equal(V.duration(72 * 60000), '1 h 12 min');
  assert.equal(V.duration(120 * 60000), '2 h');
  assert.equal(V.duration(-5), '0 s');
  assert.equal(V.durationLong(7 * 60000 + 38000), '7 min 38 s');
  assert.equal(V.durationLong(45000), '45 s');
  assert.equal(V.durationLong(3600000 + 12 * 60000 + 5000), '1 h 12 min 5 s');
});

test('counts use the singular for one', () => {
  assert.equal(V.plural(1, 'agent'), '1 agent');
  assert.equal(V.plural(3, 'agent'), '3 agents');
  assert.equal(V.plural(2, 'tool call'), '2 tool calls');
});

test('tool names: MCP tools are shortened to tool · server; long names are cut', () => {
  assert.deepEqual(V.toolLabel('mcp__plugin_chrome-devtools-mcp_chrome-devtools__new_page'),
    { text: 'new_page · chrome-devtools', title: 'mcp__plugin_chrome-devtools-mcp_chrome-devtools__new_page' });
  assert.equal(V.toolLabel('mcp__github__create_issue').text, 'create_issue · github');
  assert.equal(V.toolLabel('Bash').text, 'Bash');
  const long = V.toolLabel('mcp__x__' + 'a'.repeat(40));
  assert.equal(long.text.length, 32);
  assert.ok(long.text.endsWith('…'));
});

test('tool lists: counts, shortened names, and "+N more" past six', () => {
  assert.equal(V.toolsList({ Read: 1, Bash: 1, WebFetch: 3 }).text, 'Read, Bash, WebFetch ×3');
  const many = V.toolsList({ A: 1, B: 1, C: 1, D: 1, E: 1, F: 1, G: 2, H: 1 });
  assert.equal(many.text, 'A, B, C, D, E, F +2 more');
  assert.equal(many.title, 'A, B, C, D, E, F, G ×2, H');
  assert.equal(V.toolsList({}).text, '');
});

test('agent type shows the part after the last colon', () => {
  assert.equal(V.shortType('crewdeck:job-scout'), 'job-scout');
  assert.equal(V.shortType('general-purpose'), 'general-purpose');
  assert.equal(V.shortType(''), 'agent');
});

test('home folders are shown as ~', () => {
  assert.equal(V.tildePath('/Users/someone/code/app'), '~/code/app');
  assert.equal(V.tildePath('/home/someone'), '~');
  assert.equal(V.tildePath('/srv/app'), '/srv/app');
});

test('session phase derivation and ranking', () => {
  const s = (status, lastAt, agents = []) => ({ status, lastAt: iso(lastAt), agents });
  assert.equal(V.sessionPhase(s('waiting', NOW, [{ status: 'working' }]), NOW), 'working');
  assert.equal(V.sessionPhase(s('waiting', NOW - 29 * 60000), NOW), 'your_turn');
  assert.equal(V.sessionPhase(s('waiting', NOW - 30 * 60000), NOW), 'idle');
  assert.equal(V.sessionPhase(s('ended', NOW), NOW), 'ended');
  assert.equal(V.topPhase(['idle', 'your_turn', 'ended']), 'your_turn');
  assert.equal(V.topPhase([]), null);
});

test('project counts line', () => {
  const p = (o) => ({ sessions: 0, working: 0, yourTurn: 0, idle: 0, ended: 0, ...o });
  assert.equal(V.projectLine(p({ sessions: 3, working: 1, yourTurn: 1, idle: 1 })), '1 working · 1 your turn · 3 sessions');
  assert.equal(V.projectLine(p({ sessions: 2, ended: 2 })), '2 ended');
  assert.equal(V.projectLine(p({ sessions: 3, idle: 1, ended: 2 })), '1 idle · 2 ended');
  assert.equal(V.projectLine(p({})), 'No sessions yet');
});

test('the next session for a status cycles in order of last activity', () => {
  const list = [{ id: 'a', phase: 'working' }, { id: 'b', phase: 'idle' }, { id: 'c', phase: 'working' }];
  assert.equal(V.nextSession(list, 'working', null).id, 'a');
  assert.equal(V.nextSession(list, 'working', 'a').id, 'c');
  assert.equal(V.nextSession(list, 'working', 'c').id, 'a');
  assert.equal(V.nextSession(list, 'working', 'b').id, 'a');
  assert.equal(V.nextSession(list, 'your_turn', 'a'), null);
});

test('agents are grouped: working (oldest first), stopped, then done (newest finish first)', () => {
  const ag = (id, status, startedAt, endedAt = null) => ({ id, status, startedAt: iso(startedAt), endedAt: endedAt && iso(endedAt) });
  const out = V.orderAgents([
    ag('d1', 'done', NOW - 50, NOW - 40), ag('w2', 'working', NOW - 20), ag('s1', 'stopped', NOW - 60, NOW - 1),
    ag('w1', 'working', NOW - 30), ag('d2', 'done', NOW - 45, NOW - 10),
  ]);
  assert.deepEqual(out.map((a) => a.id), ['w1', 'w2', 's1', 'd2', 'd1']);
});

test('track bars are placed on the session time axis', () => {
  const session = { startedAt: iso(NOW - 100000), lastAt: iso(NOW - 20000) };
  const done = V.track({ status: 'done', startedAt: iso(NOW - 75000), endedAt: iso(NOW - 50000) }, session, NOW, false);
  assert.deepEqual(done, { left: 0.3125, width: 0.3125 });
  const working = V.track({ status: 'working', startedAt: iso(NOW - 50000), endedAt: null }, session, NOW, true);
  assert.equal(working.left + working.width, 1, 'a working bar reaches the right edge');
  assert.deepEqual(V.track({ status: 'done', startedAt: iso(NOW), endedAt: iso(NOW) }, { startedAt: iso(NOW), lastAt: iso(NOW) }, NOW, false), { left: 0, width: 0 });
});

test('turns: one per prompt, newest first, each with a short summary', () => {
  const t = (min) => iso(at(28, 15, min));
  const timeline = [
    { ts: t(0), kind: 'start', who: 'session', text: 'Session started' },
    { ts: t(1), kind: 'prompt', who: 'you', text: 'First' },
    { ts: t(1), kind: 'tools', who: 'chief', counts: { Read: 2 } },
    { ts: t(2), kind: 'handoff', who: 'chief', to: 'x', text: 'T', agentId: 'a1' },
    { ts: t(3), kind: 'tools', who: 'x', counts: { Bash: 3 }, agentId: 'a1' },
    { ts: t(5), kind: 'agent_done', who: 'x', text: '', agentId: 'a1' },
    { ts: t(6), kind: 'prompt', who: 'you', text: 'Second' },
    { ts: t(6), kind: 'notice', who: 'session', text: 'A background task reported back' },
  ];
  const turns = V.buildTurns(timeline, [{ id: 'a1', status: 'done' }]);
  assert.deepEqual(turns.map((x) => x.title), ['Second', 'First', 'Session started']);
  assert.deepEqual(turns.map((x) => x.key), [t(6), t(1), 'start']);
  const first = turns[1];
  assert.deepEqual({ agents: first.agents, toolCalls: first.toolCalls, stopped: first.stopped, ms: first.durationMs },
    { agents: 1, toolCalls: 5, stopped: 0, ms: 4 * 60000 });
  assert.deepEqual(first.entries.map((e) => e.kind), ['tools', 'handoff', 'tools', 'agent_done']);
  assert.equal(turns[0].prompt.text, 'Second');
  assert.equal(turns[2].prompt, null);
  assert.deepEqual(V.buildTurns([], []), []);
  const stopped = V.buildTurns([{ ts: t(1), kind: 'prompt', text: 'x' }, { ts: t(2), kind: 'handoff', agentId: 'z' }], [{ id: 'z', status: 'stopped' }]);
  assert.equal(stopped[0].stopped, 1);
  // When older entries were dropped, the leading turn did not start the session.
  const cut = V.buildTurns([{ ts: t(1), kind: 'tools', counts: { Read: 1 } }], [], true);
  assert.equal(cut[0].title, 'Earlier activity');
});

test('activity filters', () => {
  const e = (kind, extra = {}) => ({ kind, ts: 't', ...extra });
  assert.equal(V.entryVisible(e('tools'), 'all', null), true);
  assert.equal(V.entryVisible(e('tools'), 'handoffs', null), false);
  assert.equal(V.entryVisible(e('handoff'), 'handoffs', null), true);
  assert.equal(V.entryVisible(e('reply', { text: '' }), 'handoffs', null), false, 'empty replies are dropped');
  assert.equal(V.entryVisible(e('reply', { text: 'Done.' }), 'handoffs', null), true);
  assert.equal(V.entryVisible(e('tools', { agentId: 'a1' }), 'all', 'a1'), true);
  assert.equal(V.entryVisible(e('tools', { agentId: 'a2' }), 'all', 'a1'), false);
  assert.equal(V.entryVisible(e('handoff', { agentId: 'a2', byAgentId: 'a1' }), 'all', 'a1'), true);
  assert.equal(V.entryVisible(e('tools'), 'yours', null), false);
});

test('session meta line by phase', () => {
  const base = { lastAt: iso(NOW - 4000), lastTool: '', agents: [] };
  assert.deepEqual(V.sessionMeta({ ...base, phase: 'working', agents: [{ status: 'working' }, { status: 'done' }] }, NOW),
    { text: 'Working · 1 of 2 agents working · ', at: base.lastAt });
  assert.deepEqual(V.sessionMeta({ ...base, phase: 'working', agents: [{ status: 'working' }, { status: 'working' }] }, NOW),
    { text: 'Working · 2 agents working · ', at: base.lastAt });
  assert.deepEqual(V.sessionMeta({ ...base, phase: 'working', lastTool: 'mcp__github__create_issue' }, NOW),
    { text: 'Working · Claude using create_issue · github · ', at: base.lastAt });
  assert.deepEqual(V.sessionMeta({ ...base, phase: 'working', lastAt: iso(NOW - 12 * 60000) }, NOW),
    { text: 'Working · quiet 12 min', at: null });
  assert.deepEqual(V.sessionMeta({ ...base, phase: 'your_turn' }, NOW), { text: 'Your turn · finished ', at: base.lastAt });
  assert.deepEqual(V.sessionMeta({ ...base, phase: 'idle' }, NOW), { text: 'Idle · ', at: base.lastAt });
  assert.deepEqual(V.sessionMeta({ ...base, phase: 'ended' }, NOW), { text: 'Ended · ', at: base.lastAt });
});
