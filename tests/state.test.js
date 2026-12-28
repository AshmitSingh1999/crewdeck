'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildState, parseLines } = require('../scripts/state');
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
