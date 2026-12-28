'use strict';
// 0.4 "Needs you": what the logger keeps, how open items are raised and
// cleared, and how the page words them. Every name and text here is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const { trim, askedQuestion } = require('../scripts/log-event');
const { buildState, buildProjects } = require('../scripts/state');
const V = require('../scripts/view');

const NOW = '2026-01-01T10:00:00.000Z';
const S = 'sess-1';
const T = (min, sec = 0) => new Date(Date.UTC(2026, 0, 1, 10, min, sec)).toISOString();
const ev = (event, extra = {}, ts = T(0)) => ({ ts, event, session_id: S, cwd: '/work/app', ...extra });
const ask = (questions, extra = {}, ts) => ev('PreToolUse', { tool_name: 'AskUserQuestion', questions, ...extra }, ts);
const Q1 = [{ question: 'Which database should the app use?', header: 'Database', options: ['Postgres', 'SQLite'] }];
const state = (events, now = Date.parse(T(5))) => buildState(events, now).sessions[0];

// ---------- the logger keeps the minimum ----------

test('logger: AskUserQuestion keeps question, header and option labels only, clipped and capped', () => {
  const long = 'x'.repeat(400);
  const questions = Array.from({ length: 5 }, (_, i) => ({
    question: i === 0 ? long : 'Question ' + i + '?', header: 'H' + i, multiSelect: true,
    options: Array.from({ length: 5 }, (_, j) => ({ label: j === 0 ? long : 'Option ' + j, description: 'private detail ' + j })),
  }));
  const e = trim({ hook_event_name: 'PreToolUse', session_id: S, tool_name: 'AskUserQuestion', tool_input: { questions } }, NOW);
  assert.equal(e.questions.length, 4);
  assert.equal(e.questions[0].question.length, 300);
  assert.equal(e.questions[0].header, 'H0');
  assert.equal(e.questions[0].options.length, 4);
  assert.equal(e.questions[0].options[0].length, 300);
  assert.deepEqual(e.questions[1].options.slice(1), ['Option 1', 'Option 2', 'Option 3']);
  assert.ok(!JSON.stringify(e).includes('private detail'), 'option descriptions are not logged');
  assert.ok(!JSON.stringify(e).includes('multiSelect'));
});

test('logger: AskUserQuestion with odd or missing input does not throw', () => {
  for (const tool_input of [undefined, null, {}, { questions: 'nope' }, { questions: [null, 7, { options: 'x' }, { question: 3, options: [null, { label: 5 }, 'Plain'] }] }]) {
    const e = trim({ hook_event_name: 'PreToolUse', session_id: S, tool_name: 'AskUserQuestion', tool_input }, NOW);
    assert.ok(Array.isArray(e.questions));
    for (const q of e.questions) assert.ok(Array.isArray(q.options));
  }
});

test('logger: PostToolUse and PostToolUseFailure keep the tool name only', () => {
  for (const name of ['PostToolUse', 'PostToolUseFailure']) {
    const e = trim({ hook_event_name: name, session_id: S, tool_name: 'AskUserQuestion', tool_input: { questions: Q1 }, tool_response: { answers: 'my secret answer' }, error: 'secret error' }, NOW);
    assert.equal(e.tool_name, 'AskUserQuestion');
    assert.ok(!JSON.stringify(e).includes('secret'));
    assert.ok(!('questions' in e));
  }
});

test('logger: a permission request keeps the tool, a Bash command start or a file path, nothing else', () => {
  const bash = trim({ hook_event_name: 'PermissionRequest', session_id: S, tool_name: 'Bash', tool_input: { command: 'npm run deploy ' + 'y'.repeat(300), description: 'secret purpose' } }, NOW);
  assert.equal(bash.tool_name, 'Bash');
  assert.equal(bash.detail.length, 120);
  assert.ok(bash.detail.startsWith('npm run deploy'));
  assert.ok(!JSON.stringify(bash).includes('secret'));
  const edit = trim({ hook_event_name: 'PermissionRequest', session_id: S, tool_name: 'Edit', tool_input: { file_path: '/work/app/src/main.js', old_string: 'secret old', new_string: 'secret new' } }, NOW);
  assert.equal(edit.detail, '/work/app/src/main.js');
  assert.ok(!JSON.stringify(edit).includes('secret'));
  const nb = trim({ hook_event_name: 'PermissionRequest', session_id: S, tool_name: 'NotebookEdit', tool_input: { notebook_path: '/work/app/n.ipynb', new_source: 'secret' } }, NOW);
  assert.equal(nb.detail, '/work/app/n.ipynb');
  const web = trim({ hook_event_name: 'PermissionRequest', session_id: S, tool_name: 'WebFetch', tool_input: { url: 'https://secret.example', prompt: 'secret' } }, NOW);
  assert.equal(web.tool_name, 'WebFetch');
  assert.ok(!('detail' in web) || web.detail === undefined);
  assert.ok(!JSON.stringify(web).includes('secret'));
  // Missing fields never throw.
  const bare = trim({ hook_event_name: 'PermissionRequest', session_id: S }, NOW);
  assert.equal(bare.event, 'PermissionRequest');
  trim({ hook_event_name: 'PermissionRequest', session_id: S, tool_name: 'Bash', tool_input: null }, NOW);
  trim({ hook_event_name: 'PermissionRequest', session_id: S, tool_name: 'Bash', tool_input: { command: 42 } }, NOW);
});

test('logger: a notification keeps its type and the first 300 characters of its message', () => {
  const n = trim({ hook_event_name: 'Notification', session_id: S, notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash ' + 'z'.repeat(400), title: 'x' }, NOW);
  assert.equal(n.notification_type, 'permission_prompt');
  assert.equal(n.message.length, 300);
  const bare = trim({ hook_event_name: 'Notification', session_id: S }, NOW);
  assert.equal(bare.notification_type, undefined);
  assert.equal(bare.message, undefined);
});

test('logger: Stop keeps the final paragraph as the question only when the message ends with a question mark', () => {
  const stop = (msg) => trim({ hook_event_name: 'Stop', session_id: S, last_assistant_message: msg }, NOW);
  assert.equal(stop('I made the change.\n\nShall I also update the tests?').question, 'Shall I also update the tests?');
  assert.equal(stop('Done. Everything passes.').question, undefined);
  assert.equal(stop('First part.\n  \nWant me to push it?**  ').question, 'Want me to push it?**');
  assert.equal(stop('Pick one:\n\n**Option A or option B?**').question, '**Option A or option B?**');
  assert.equal(stop('Which do you prefer ("short" or "long")?"').question, 'Which do you prefer ("short" or "long")?"');
  assert.equal(stop('Shall I go ahead? )]}').question, 'Shall I go ahead? )]}');
  // A long final paragraph keeps its end, where the question is.
  const long = stop('a'.repeat(500) + ' so, ready to merge?').question;
  assert.equal(long.length, 300);
  assert.ok(long.endsWith('ready to merge?'));
  // The summary is unchanged.
  assert.equal(stop('Shall I go ahead?').summary, 'Shall I go ahead?');
});

test('question detection edge cases', () => {
  assert.equal(askedQuestion('Here is the code:\n\n```js\nconst ok = a ?\n```'), null, 'a code block ending in ? is not a question');
  assert.equal(askedQuestion('```\nwhat?\n```'), null);
  assert.equal(askedQuestion('Run `ls -la?`'), null, 'inline code is not a question');
  assert.equal(askedQuestion('Docs are at https://example.com/search?'), null, 'a URL ending in ? is not a question');
  assert.equal(askedQuestion('See <https://example.com/x?>'), null);
  assert.equal(askedQuestion('See www.example.com/q?'), null);
  assert.equal(askedQuestion(''), null);
  assert.equal(askedQuestion('   \n\n  '), null);
  assert.equal(askedQuestion('?'), null, 'a lone mark carries no question');
  assert.equal(askedQuestion(undefined), null);
  assert.equal(askedQuestion(42), null);
  assert.equal(askedQuestion('Is https://example.com the right link?'), 'Is https://example.com the right link?');
  assert.equal(askedQuestion('Line one\nShould I continue?'), 'Line one Should I continue?', 'one paragraph, whitespace collapsed');
  assert.equal(askedQuestion('Para.\n\n\n\nOK to proceed？'), null, 'only the ASCII question mark counts');
});

// ---------- state: raised and cleared ----------

test('a decision (AskUserQuestion) is open until the tool returns, and the log records ask and answer', () => {
  const opened = state([ev('UserPromptSubmit', { prompt: 'Set up storage' }), ask(Q1, {}, T(1))]);
  assert.equal(opened.phase, 'needs_you');
  assert.equal(opened.asks.length, 1);
  assert.deepEqual(
    { kind: opened.asks[0].kind, since: opened.asks[0].since, questions: opened.asks[0].questions, agent: opened.asks[0].agent },
    { kind: 'decision', since: T(1), questions: Q1, agent: '' });
  const closed = state([ev('UserPromptSubmit', { prompt: 'Set up storage' }), ask(Q1, {}, T(1)), ev('PostToolUse', { tool_name: 'AskUserQuestion' }, T(2))]);
  assert.deepEqual(closed.asks, []);
  assert.equal(closed.phase, 'working');
  const tl = closed.timeline.filter((e) => e.kind === 'ask' || e.kind === 'resolved');
  assert.deepEqual(tl.map((e) => [e.kind, e.askKind, e.text]), [
    ['ask', 'decision', 'Which database should the app use?'],
    ['resolved', 'decision', 'You answered'],
  ]);
  // An AskUserQuestion call is still counted as a tool call.
  assert.equal(closed.toolCalls, 1);
});

test('a decision is also cleared by a failure of the tool, a prompt, a stop or the end of the session', () => {
  for (const [closer, word] of [
    [ev('PostToolUseFailure', { tool_name: 'AskUserQuestion' }, T(2)), 'Resolved'],
    [ev('UserPromptSubmit', { prompt: 'never mind' }, T(2)), 'Resolved'],
    [ev('Stop', {}, T(2)), 'Resolved'],
    [ev('SessionEnd', { reason: 'other' }, T(2)), 'Resolved'],
  ]) {
    const s = state([ask(Q1, {}, T(1)), closer]);
    assert.deepEqual(s.asks, [], closer.event);
    assert.equal(s.timeline.find((e) => e.kind === 'resolved').text, word);
  }
  // Another tool's PostToolUse does not close it.
  assert.equal(state([ask(Q1, {}, T(1)), ev('PostToolUse', { tool_name: 'Bash' }, T(2))]).asks.length, 1);
});

test('a permission request is open until the next event from the same thread', () => {
  const s = state([ev('UserPromptSubmit', { prompt: 'Ship it' }), ev('PermissionRequest', { tool_name: 'Bash', detail: 'npm run deploy' }, T(1))]);
  assert.equal(s.phase, 'needs_you');
  assert.deepEqual({ kind: s.asks[0].kind, tool: s.asks[0].tool, detail: s.asks[0].detail }, { kind: 'approval', tool: 'Bash', detail: 'npm run deploy' });
  const after = state([ev('PermissionRequest', { tool_name: 'Bash', detail: 'npm run deploy' }, T(1)), ev('PreToolUse', { tool_name: 'Read' }, T(2))]);
  assert.deepEqual(after.asks, []);
  assert.equal(after.timeline.find((e) => e.kind === 'resolved').text, 'Resolved');
  for (const closer of [ev('Stop', {}, T(2)), ev('UserPromptSubmit', { prompt: 'go' }, T(2)), ev('SessionEnd', {}, T(2))]) {
    assert.deepEqual(state([ev('PermissionRequest', { tool_name: 'Edit' }, T(1)), closer]).asks, [], closer.event);
  }
});

test('the permission_prompt notification that follows a request does not open a second item', () => {
  const s = state([
    ev('PermissionRequest', { tool_name: 'Bash', detail: 'rm -rf build' }, T(1)),
    ev('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }, T(1, 6)),
  ]);
  assert.equal(s.asks.length, 1);
  assert.equal(s.asks[0].detail, 'rm -rf build');
  assert.equal(s.phase, 'needs_you');
});

test('notifications: permission_prompt and elicitation_dialog need you; idle_prompt does not', () => {
  const perm = state([ev('Stop', {}, T(0)), ev('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Write' }, T(1))]);
  assert.deepEqual({ kind: perm.asks[0].kind, text: perm.asks[0].text }, { kind: 'approval', text: 'Claude needs your permission to use Write' });
  const input = state([ev('Notification', { notification_type: 'elicitation_dialog', message: 'An MCP server wants your login' }, T(1))]);
  assert.equal(input.asks[0].kind, 'input');
  const idle = state([ev('Stop', {}, T(0)), ev('Notification', { notification_type: 'idle_prompt', message: 'Claude is waiting for your input' }, T(1))]);
  assert.deepEqual(idle.asks, []);
  assert.equal(idle.phase, 'your_turn');
  assert.equal(idle.lastAt, T(0), 'an idle reminder is not activity');
  // Missing fields: no throw, and a generic item for the documented "needs you" types only.
  const bare = state([ev('Notification', {}, T(1)), ev('Notification', { notification_type: 'permission_prompt' }, T(2))]);
  assert.equal(bare.asks.length, 1);
  assert.equal(bare.asks[0].text, '');
  // The notification itself does not clear the item it is about.
  assert.equal(state([ev('PermissionRequest', { tool_name: 'Bash' }, T(1)), ev('Notification', { notification_type: 'idle_prompt' }, T(2))]).asks.length, 1);
});

test('a reply that ends with a question is open until your next prompt', () => {
  const asked = [ev('UserPromptSubmit', { prompt: 'Fix the bug' }, T(0)), ev('Stop', { summary: 'Fixed.', question: 'Shall I also add a test?' }, T(1))];
  const s = state(asked);
  assert.equal(s.phase, 'needs_you');
  assert.deepEqual({ kind: s.asks[0].kind, text: s.asks[0].text }, { kind: 'question', text: 'Shall I also add a test?' });
  // A notice from Claude Code is not your answer.
  assert.equal(state([...asked, ev('UserPromptSubmit', { prompt: '<task-notification>x</task-notification>' }, T(2))]).asks.length, 1);
  const answered = state([...asked, ev('UserPromptSubmit', { prompt: 'yes please' }, T(2))]);
  assert.deepEqual(answered.asks, []);
  assert.equal(answered.timeline.find((e) => e.kind === 'resolved').text, 'You answered');
  assert.deepEqual(state([...asked, ev('SessionEnd', {}, T(2))]).asks, []);
  // A plain reply asks nothing; a later stop replaces an earlier question.
  assert.deepEqual(state([ev('Stop', { summary: 'Done.' }, T(1))]).asks, []);
  const twice = state([...asked, ev('UserPromptSubmit', { prompt: '<task-notification>x</task-notification>' }, T(2)), ev('Stop', { question: 'Merge now?' }, T(3))]);
  assert.deepEqual(twice.asks.map((a) => a.text), ['Merge now?']);
});

test('items raised inside an agent name the agent and its task', () => {
  const who = { agent_id: 'a1', agent_type: 'crewdeck:job-scout' };
  const base = [
    ev('UserPromptSubmit', { prompt: 'Find roles' }, T(0)),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Scout backend roles', subagent_type: 'crewdeck:job-scout' }, T(0)),
    ev('SubagentStart', who, T(0)),
  ];
  const s = state([...base, ask(Q1, who, T(1))]);
  assert.deepEqual({ agentId: s.asks[0].agentId, agent: s.asks[0].agent, task: s.asks[0].task }, { agentId: 'a1', agent: 'job-scout', task: 'Scout backend roles' });
  assert.equal(s.timeline.find((e) => e.kind === 'ask').agentId, 'a1');
  // An agent's approval is cleared by that agent's next event, not by the main thread's tool calls.
  const perm = [...base, ev('PermissionRequest', { tool_name: 'WebFetch', ...who }, T(1))];
  assert.equal(state([...perm, ev('PreToolUse', { tool_name: 'Read' }, T(2))]).asks.length, 1);
  assert.deepEqual(state([...perm, ev('PreToolUse', { tool_name: 'WebFetch', ...who }, T(2))]).asks, []);
  assert.deepEqual(state([...perm, ev('SubagentStop', who, T(2))]).asks, []);
  // A main-thread approval is not cleared by an agent's tool calls.
  assert.equal(state([...base, ev('PermissionRequest', { tool_name: 'Bash' }, T(1)), ev('PreToolUse', { tool_name: 'Read', ...who }, T(2))]).asks.length, 1);
  // An agent nobody saw start still gets its type as a name.
  const stray = state([ev('PermissionRequest', { tool_name: 'Bash', agent_id: 'zz', agent_type: 'Explore' }, T(1))]);
  assert.deepEqual({ agent: stray.asks[0].agent, task: stray.asks[0].task }, { agent: 'Explore', task: '' });
});

test('Needs you outranks Working and Your turn; projects count open items', () => {
  const now = Date.parse(T(10));
  const { sessions } = buildState([
    { ts: T(1), event: 'SubagentStart', session_id: 'a', cwd: '/work/app', agent_id: 'x1', agent_type: 'Explore' },
    { ts: T(2), event: 'PermissionRequest', session_id: 'a', cwd: '/work/app', tool_name: 'Bash' },
    { ts: T(3), event: 'Stop', session_id: 'b', cwd: '/work/app', question: 'Deploy now?' },
    { ts: T(4), event: 'UserPromptSubmit', session_id: 'c', cwd: '/work/app', prompt: 'x' },
    { ts: T(5), event: 'Stop', session_id: 'd', cwd: '/work/site' },
  ], now);
  const phase = Object.fromEntries(sessions.map((s) => [s.id, s.phase]));
  assert.deepEqual(phase, { a: 'needs_you', b: 'needs_you', c: 'working', d: 'your_turn' });
  const projects = buildProjects(sessions, [], now);
  const pick = (p) => ({ name: p.name, phase: p.phase, needsYou: p.needsYou, working: p.working, yourTurn: p.yourTurn, sessions: p.sessions });
  assert.deepEqual(projects.map(pick), [
    { name: 'site', phase: 'your_turn', needsYou: 0, working: 0, yourTurn: 1, sessions: 1 },
    { name: 'app', phase: 'needs_you', needsYou: 2, working: 1, yourTurn: 0, sessions: 3 },
  ]);
  assert.equal(V.topPhase(['working', 'needs_you', 'your_turn']), 'needs_you');
  assert.equal(V.sessionPhase({ status: 'working', asks: [{}], agents: [] }, now), 'needs_you');
  assert.equal(V.sessionPhase({ status: 'ended', asks: [{}], agents: [] }, now), 'ended');
});

// ---------- view helpers ----------

test('view: phase words and the line that says what is asked', () => {
  assert.equal(V.PHASES[0], 'needs_you');
  assert.equal(V.PHASE_WORD.needs_you, 'Needs you');
  assert.deepEqual(V.ASK_WORD, { decision: 'Waiting on a decision', approval: 'Needs your approval', input: 'Needs your input', question: 'Asked you a question' });
  assert.equal(V.askLine({ kind: 'decision', questions: Q1 }), 'Which database should the app use?');
  assert.equal(V.askLine({ kind: 'decision', questions: [{ question: '', header: 'Database', options: [] }] }), 'Database');
  assert.equal(V.askLine({ kind: 'decision', questions: [] }), 'Waiting on a decision');
  assert.equal(V.askLine({ kind: 'decision', questions: [{ question: 'A?' }, { question: 'B?' }] }), 'A? (+1 more question)');
  assert.equal(V.askLine({ kind: 'approval', tool: 'Bash', detail: 'npm run deploy' }), 'Bash: npm run deploy');
  assert.equal(V.askLine({ kind: 'approval', tool: 'WebFetch' }), 'Use WebFetch');
  assert.equal(V.askLine({ kind: 'approval', text: 'Claude needs your permission to use Write' }), 'Claude needs your permission to use Write');
  assert.equal(V.askLine({ kind: 'approval' }), 'Needs your approval');
  assert.equal(V.askLine({ kind: 'input' }), 'Needs your input');
  assert.equal(V.askLine({ kind: 'question', text: 'Merge now?' }), 'Merge now?');
  assert.equal(V.askLine({}), 'Needs you');
});

test('view: the inbox lists open items across sessions, oldest first, with their session', () => {
  const sessions = [
    { id: 's2', cwd: '/work/site', title: 'Newer', asks: [{ id: 'k2', kind: 'question', since: T(4), text: 'B?' }] },
    { id: 's1', cwd: '/work/app', title: 'Older', asks: [{ id: 'k1', kind: 'approval', since: T(1) }, { id: 'k3', kind: 'decision', since: T(5), questions: [] }] },
    { id: 's3', cwd: '/work/app', title: 'Quiet', asks: [] },
    { id: 's4', cwd: '/work/app', title: 'Old data' },
  ];
  const items = V.openAsks(sessions);
  assert.deepEqual(items.map((x) => [x.id, x.sessionId, x.cwd, x.title]), [
    ['k1', 's1', '/work/app', 'Older'], ['k2', 's2', '/work/site', 'Newer'], ['k3', 's1', '/work/app', 'Older'],
  ]);
  assert.deepEqual(V.openAsks([]), []);
});

test('view: counts, waiting time, session meta, project line and the tab title', () => {
  const now = Date.parse(T(10));
  assert.equal(V.needWord(1), '1 needs you');
  assert.equal(V.needWord(3), '3 need you');
  assert.equal(V.waiting(T(6), now), 'waiting 4 min');
  assert.equal(V.waiting('', now), '');
  assert.equal(V.docTitle(0), 'Crewdeck');
  assert.equal(V.docTitle(2), '(2) Crewdeck');
  assert.deepEqual(V.sessionMeta({ phase: 'needs_you', lastAt: T(9), asks: [{ kind: 'approval', since: T(6) }] }, now),
    { text: 'Needs you · Needs your approval · ', at: T(6) });
  assert.deepEqual(V.sessionMeta({ phase: 'needs_you', lastAt: T(9), asks: [{ kind: 'approval', since: T(6) }, { kind: 'question', since: T(3) }] }, now),
    { text: 'Needs you · 2 open items · ', at: T(3) });
  const p = (o) => ({ sessions: 0, needsYou: 0, working: 0, yourTurn: 0, idle: 0, ended: 0, ...o });
  assert.equal(V.projectLine(p({ sessions: 3, needsYou: 2, working: 1 })), '2 need you · 1 working · 3 sessions');
  assert.equal(V.projectLine(p({ sessions: 1, needsYou: 1 })), '1 needs you · 1 session');
});
