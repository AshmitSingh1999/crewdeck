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
  assert.deepEqual(projects[0], { path: '/work/app', name: 'app', saved: true, sessions: 2, working: 1, lastAt: '2026-01-01T11:00:00Z' });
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
