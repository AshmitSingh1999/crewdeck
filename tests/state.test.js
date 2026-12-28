'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildState, buildProjects, parseLines } = require('../scripts/state');
const { trim } = require('../scripts/log-event');

const S = 's1';
const ev = (event, extra = {}, ts = '2026-01-01T10:00:00.000Z') => ({ ts, event, session_id: S, cwd: '/work', ...extra });

test('a hand-off shows the agent, its task and who handed it over', () => {
  const { sessions } = buildState([
    ev('SessionStart'),
    ev('UserPromptSubmit', { prompt: 'Profile Acme Traders' }),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Research Acme Traders', subagent_type: 'crewdeck:company-researcher' }),
    ev('SubagentStart', { agent_id: 'a1', agent_type: 'crewdeck:company-researcher' }),
    ev('PreToolUse', { tool_name: 'WebSearch', agent_id: 'a1', agent_type: 'crewdeck:company-researcher' }),
  ]);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].request, 'Profile Acme Traders');
  assert.equal(sessions[0].status, 'working');
  const [a] = sessions[0].agents;
  assert.deepEqual(
    { name: a.name, task: a.task, handedBy: a.handedBy, status: a.status, lastTool: a.lastTool },
    { name: 'company-researcher', task: 'Research Acme Traders', handedBy: 'chief', status: 'working', lastTool: 'WebSearch' });
});

test('finishing an agent records its summary; the session then waits for the user', () => {
  const { sessions } = buildState([
    ev('PreToolUse', { tool_name: 'Agent', description: 'Find roles', subagent_type: 'job-scout' }),
    ev('SubagentStart', { agent_id: 'a1', agent_type: 'crewdeck:job-scout' }),
    ev('SubagentStop', { agent_id: 'a1', agent_type: 'crewdeck:job-scout', summary: 'Found 6 roles' }, '2026-01-01T10:02:00.000Z'),
    ev('Stop', {}, '2026-01-01T10:02:05.000Z'),
  ]);
  const [a] = sessions[0].agents;
  assert.equal(a.status, 'done');
  assert.equal(a.summary, 'Found 6 roles');
  assert.equal(a.task, 'Find roles');
  assert.equal(a.endedAt, '2026-01-01T10:02:00.000Z');
  assert.equal(sessions[0].status, 'waiting');
});

test('two agents of the same kind running together each keep their own task', () => {
  const { sessions } = buildState([
    ev('PreToolUse', { tool_name: 'Agent', description: 'Company A', subagent_type: 'crewdeck:company-researcher' }),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Company B', subagent_type: 'crewdeck:company-researcher' }),
    ev('SubagentStart', { agent_id: 'a1', agent_type: 'crewdeck:company-researcher' }),
    ev('SubagentStart', { agent_id: 'a2', agent_type: 'crewdeck:company-researcher' }),
  ]);
  assert.deepEqual(sessions[0].agents.map((a) => a.task), ['Company A', 'Company B']);
});

test('an agent that calls another agent is shown as the one who handed over', () => {
  const { sessions } = buildState([
    ev('PreToolUse', { tool_name: 'Agent', description: 'Prep for interview', subagent_type: 'crewdeck:interview-coach' }),
    ev('SubagentStart', { agent_id: 'a1', agent_type: 'crewdeck:interview-coach' }),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Profile the company', subagent_type: 'crewdeck:company-researcher', agent_id: 'a1', agent_type: 'crewdeck:interview-coach' }),
    ev('SubagentStart', { agent_id: 'a2', agent_type: 'crewdeck:company-researcher' }),
  ]);
  assert.equal(sessions[0].agents[1].handedBy, 'interview-coach');
  assert.equal(sessions[0].agents[1].task, 'Profile the company');
});

test('ending a session marks agents still running as stopped', () => {
  const { sessions } = buildState([
    ev('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' }),
    ev('SessionEnd', { reason: 'other' }),
  ]);
  assert.equal(sessions[0].status, 'ended');
  assert.equal(sessions[0].agents[0].status, 'stopped');
  assert.equal(sessions[0].agents[0].task, '');
});

test('sessions are listed most recent first and internal fields are not exposed', () => {
  const { sessions } = buildState([
    { ts: '2026-01-01T09:00:00.000Z', event: 'SessionStart', session_id: 'old' },
    { ts: '2026-01-01T11:00:00.000Z', event: 'SessionStart', session_id: 'new' },
  ]);
  assert.deepEqual(sessions.map((s) => s.id), ['new', 'old']);
  assert.ok(!('_pending' in sessions[0]) && !('_byId' in sessions[0]));
});

test('damaged or empty log lines are skipped', () => {
  const events = parseLines('{"event":"Stop","session_id":"x","ts":"t"}\n\nnot json\n{"half":');
  assert.equal(events.length, 1);
  assert.equal(buildState([null, {}, ...events]).sessions.length, 1);
});

test('the log keeps hand-off details but not the contents of other tool calls', () => {
  const now = '2026-01-01T10:00:00.000Z';
  const bash = trim({ hook_event_name: 'PreToolUse', session_id: S, tool_name: 'Bash', tool_input: { command: 'cat secret.txt' } }, now);
  assert.equal(bash.tool_name, 'Bash');
  assert.ok(!JSON.stringify(bash).includes('secret'));
  const handoff = trim({ hook_event_name: 'PreToolUse', session_id: S, tool_name: 'Agent', tool_input: { description: 'Do it', prompt: 'long private prompt', subagent_type: 'x' } }, now);
  assert.equal(handoff.description, 'Do it');
  assert.ok(!JSON.stringify(handoff).includes('private'));
  const prompt = trim({ hook_event_name: 'UserPromptSubmit', session_id: S, prompt: 'a'.repeat(1000) }, now);
  assert.equal(prompt.prompt.length, 300);
});

test('the timeline summarises a session: prompt, hand-off, collapsed tool runs, results', () => {
  const who = { agent_id: 'a1', agent_type: 'crewdeck:job-scout' };
  const { sessions } = buildState([
    ev('SessionStart', { source: 'startup' }),
    ev('UserPromptSubmit', { prompt: 'Find roles' }),
    ev('PreToolUse', { tool_name: 'Read' }),
    ev('PreToolUse', { tool_name: 'Read' }),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Scout roles', subagent_type: 'crewdeck:job-scout' }),
    ev('SubagentStart', who),
    ev('PreToolUse', { tool_name: 'WebSearch', ...who }),
    ev('PreToolUse', { tool_name: 'WebSearch', ...who }),
    ev('PreToolUse', { tool_name: 'WebFetch', ...who }),
    ev('SubagentStop', { ...who, summary: 'Found 6 roles' }),
    ev('Stop', { summary: 'Here are six roles.' }),
  ]);
  const s = sessions[0];
  assert.deepEqual(s.timeline.map((e) => e.kind), ['start', 'prompt', 'tools', 'handoff', 'tools', 'agent_done', 'reply']);
  assert.deepEqual(s.timeline[2], { ts: s.timeline[2].ts, kind: 'tools', who: 'chief', counts: { Read: 2 } });
  assert.deepEqual(s.timeline[4].counts, { WebSearch: 2, WebFetch: 1 });
  assert.equal(s.timeline[4].who, 'job-scout');
  assert.deepEqual({ who: s.timeline[3].who, to: s.timeline[3].to, text: s.timeline[3].text }, { who: 'chief', to: 'job-scout', text: 'Scout roles' });
  assert.equal(s.lastReply, 'Here are six roles.');
  assert.deepEqual({ prompts: s.prompts, toolCalls: s.toolCalls, agentCalls: s.agents[0].toolCalls }, { prompts: 1, toolCalls: 6, agentCalls: 3 });
});

test('the timeline keeps only the most recent entries', () => {
  const events = [];
  for (let i = 0; i < 400; i++) events.push(ev('UserPromptSubmit', { prompt: 'p' + i }));
  const { sessions } = buildState(events);
  assert.equal(sessions[0].timeline.length, 150);
  assert.equal(sessions[0].timeline.at(-1).text, 'p399');
});

test('a session stays in the project it started in', () => {
  const { sessions } = buildState([
    { ts: 't1', event: 'SessionStart', session_id: 'x', cwd: '/work/app' },
    { ts: 't2', event: 'PreToolUse', session_id: 'x', cwd: '/tmp/elsewhere', tool_name: 'Bash' },
  ]);
  assert.equal(sessions[0].cwd, '/work/app');
});

test('projects group sessions by folder and include saved folders with no sessions', () => {
  const { sessions } = buildState([
    { ts: '2026-01-01T10:00:00Z', event: 'UserPromptSubmit', session_id: 'a', cwd: '/work/app', prompt: 'x' },
    { ts: '2026-01-01T11:00:00Z', event: 'Stop', session_id: 'b', cwd: '/work/app' },
    { ts: '2026-01-01T09:00:00Z', event: 'Stop', session_id: 'c', cwd: '/work/site' },
  ]);
  const projects = buildProjects(sessions, ['/work/new', '/work/app']);
  assert.deepEqual(projects.map((p) => p.name), ['app', 'site', 'new']);
  assert.deepEqual(projects[0], {
    path: '/work/app', name: 'app', saved: true, sessions: 2, needsYou: 0, working: 1, yourTurn: 0, idle: 1, ended: 0,
    phase: 'working', lastAt: '2026-01-01T11:00:00Z',
  });
  assert.deepEqual({ sessions: projects[2].sessions, saved: projects[2].saved, lastAt: projects[2].lastAt }, { sessions: 0, saved: true, lastAt: null });
});

test('notices from Claude Code itself are not shown as something the user asked', () => {
  const { sessions } = buildState([
    ev('UserPromptSubmit', { prompt: 'Build the page' }),
    ev('UserPromptSubmit', { prompt: '<task-notification> <task-id>b1</task-id> ...' }),
  ]);
  assert.equal(sessions[0].request, 'Build the page');
  assert.equal(sessions[0].prompts, 1);
  assert.deepEqual(sessions[0].timeline.map((e) => e.kind), ['prompt', 'notice']);
});

// ---- 0.3: data the redesigned page needs (design brief, section 10) ----

const T = (min) => new Date(Date.UTC(2026, 0, 1, 10, min)).toISOString();

test('D1: any prompt that starts with a tag is a notice, never the request or title', () => {
  const { sessions } = buildState([
    ev('UserPromptSubmit', { prompt: 'Draft the plan' }, T(0)),
    ev('UserPromptSubmit', { prompt: '<agent-message from="a61a">done</agent-message>' }, T(1)),
    ev('UserPromptSubmit', { prompt: '<system-reminder>x</system-reminder>' }, T(2)),
  ]);
  const s = sessions[0];
  assert.equal(s.request, 'Draft the plan');
  assert.equal(s.title, 'Draft the plan');
  assert.equal(s.prompts, 1);
  assert.deepEqual(s.timeline.map((e) => e.kind), ['prompt', 'notice', 'notice']);
  // A prompt that merely mentions a tag later on is still the user's words.
  const { sessions: [t] } = buildState([ev('UserPromptSubmit', { prompt: 'why does <div> wrap?' })]);
  assert.equal(t.title, 'why does <div> wrap?');
});

test('D2: entries by or about an agent carry its id; tool runs merge per agent, not per name', () => {
  const a1 = { agent_id: 'a1', agent_type: 'general-purpose' };
  const a2 = { agent_id: 'a2', agent_type: 'general-purpose' };
  const { sessions } = buildState([
    ev('PreToolUse', { tool_name: 'Agent', description: 'Task one', subagent_type: 'general-purpose' }),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Task two', subagent_type: 'general-purpose' }),
    ev('SubagentStart', a1), ev('SubagentStart', a2),
    ev('PreToolUse', { tool_name: 'Read', ...a1 }),
    ev('PreToolUse', { tool_name: 'Read', ...a1 }),
    ev('PreToolUse', { tool_name: 'Read', ...a2 }),
    ev('PreToolUse', { tool_name: 'Bash' }),
    ev('SubagentStop', { ...a1, summary: '' }),
  ]);
  const tl = sessions[0].timeline;
  assert.deepEqual(tl.map((e) => [e.kind, e.agentId]), [
    ['handoff', 'a1'], ['handoff', 'a2'], ['tools', 'a1'], ['tools', 'a2'], ['tools', undefined], ['agent_done', 'a1'],
  ]);
  assert.deepEqual(tl[2].counts, { Read: 2 });
  assert.ok(!('agentId' in tl[4]), 'the chief\'s own tool runs have no agent id');
});

test('D2: a hand-off made by an agent records which agent made it', () => {
  const { sessions } = buildState([
    ev('PreToolUse', { tool_name: 'Agent', description: 'Coach', subagent_type: 'interview-coach' }),
    ev('SubagentStart', { agent_id: 'a1', agent_type: 'crewdeck:interview-coach' }),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Profile', subagent_type: 'company-researcher', agent_id: 'a1', agent_type: 'crewdeck:interview-coach' }),
    ev('SubagentStart', { agent_id: 'a2', agent_type: 'crewdeck:company-researcher' }),
  ]);
  const h = sessions[0].timeline.filter((e) => e.kind === 'handoff');
  assert.equal(h[0].byAgentId, undefined);
  assert.deepEqual({ agentId: h[1].agentId, byAgentId: h[1].byAgentId }, { agentId: 'a2', byAgentId: 'a1' });
});

test('D3/D4: tool counts per agent and for the main session; agents keep their last activity time', () => {
  const a1 = { agent_id: 'a1', agent_type: 'Explore' };
  const { sessions } = buildState([
    ev('PreToolUse', { tool_name: 'Read' }, T(0)),
    ev('PreToolUse', { tool_name: 'Agent', description: 'Look', subagent_type: 'Explore' }, T(1)),
    ev('SubagentStart', a1, T(2)),
    ev('PreToolUse', { tool_name: 'WebSearch', ...a1 }, T(3)),
    ev('PreToolUse', { tool_name: 'WebSearch', ...a1 }, T(4)),
    ev('PreToolUse', { tool_name: 'Read', ...a1 }, T(5)),
  ]);
  const s = sessions[0];
  assert.deepEqual(s.tools, { Read: 1, Agent: 1 });
  assert.deepEqual(s.agents[0].tools, { WebSearch: 2, Read: 1 });
  assert.equal(s.agents[0].lastAt, T(5));
});

test('D5: an ended session keeps the reason it ended', () => {
  const { sessions } = buildState([ev('SessionStart'), ev('SessionEnd', { reason: 'prompt_input_exit' })]);
  assert.equal(sessions[0].endReason, 'prompt_input_exit');
  assert.equal(buildState([ev('SessionStart')]).sessions[0].endReason, '');
});

test('D6: the session says when older timeline entries were dropped', () => {
  assert.equal(buildState([ev('SessionStart')]).sessions[0].timelineTruncated, false);
  const events = [];
  for (let i = 0; i < 151; i++) events.push(ev('UserPromptSubmit', { prompt: 'p' + i }));
  assert.equal(buildState(events).sessions[0].timelineTruncated, true);
});

test('title: the latest real prompt; a bare slash command only when there is nothing else', () => {
  const title = (...prompts) => buildState(prompts.map((p, i) => ev('UserPromptSubmit', { prompt: p }, T(i)))).sessions[0].title;
  assert.equal(title('Build the page', '/clear'), 'Build the page');
  assert.equal(title('/compact'), '/compact');
  assert.equal(title('/crewdeck:chief Find roles'), '/crewdeck:chief Find roles');
  assert.equal(buildState([ev('SessionStart', { source: 'startup' })]).sessions[0].title, 'Session started');
  assert.equal(buildState([ev('SessionStart', { source: 'resume' })]).sessions[0].title, 'Session resumed');
});

test('phase: one honest session status (Working, Your turn, Idle, Ended)', () => {
  const now = Date.parse(T(40));
  const phaseOf = (events) => buildState(events, now).sessions[0].phase;
  // Stopped talking to the user, but a background agent is still running.
  assert.equal(phaseOf([ev('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' }, T(30)), ev('Stop', {}, T(31))]), 'working');
  assert.equal(phaseOf([ev('UserPromptSubmit', { prompt: 'x' }, T(0))]), 'working');
  assert.equal(phaseOf([ev('Stop', {}, T(20))]), 'your_turn');
  assert.equal(phaseOf([ev('Stop', {}, T(10))]), 'idle', '30 minutes or more since the last event');
  assert.equal(phaseOf([ev('SessionStart', {}, T(39)), ev('SessionEnd', {}, T(39))]), 'ended');
});

test('projects count sessions by phase and take the most urgent phase as their own', () => {
  const now = Date.parse(T(40));
  const { sessions } = buildState([
    { ts: T(39), event: 'UserPromptSubmit', session_id: 'a', cwd: '/work/app', prompt: 'x' },
    { ts: T(35), event: 'Stop', session_id: 'b', cwd: '/work/app' },
    { ts: T(1), event: 'Stop', session_id: 'c', cwd: '/work/app' },
    { ts: T(2), event: 'SessionEnd', session_id: 'd', cwd: '/work/site' },
  ], now);
  const projects = buildProjects(sessions, ['/work/new'], now);
  const pick = (p) => ({ name: p.name, phase: p.phase, working: p.working, yourTurn: p.yourTurn, idle: p.idle, ended: p.ended, sessions: p.sessions });
  assert.deepEqual(projects.map(pick), [
    { name: 'app', phase: 'working', working: 1, yourTurn: 1, idle: 1, ended: 0, sessions: 3 },
    { name: 'site', phase: 'ended', working: 0, yourTurn: 0, idle: 0, ended: 1, sessions: 1 },
    { name: 'new', phase: null, working: 0, yourTurn: 0, idle: 0, ended: 0, sessions: 0 },
  ]);
});
