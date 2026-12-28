'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crewdeck-'));
process.env.CREWDECK_HOME = tmp;
const { createServer } = require('../scripts/dashboard');
const hook = path.join(__dirname, '..', 'scripts', 'log-event.js');
const send = (obj) => spawnSync('node', [hook], { input: typeof obj === 'string' ? obj : JSON.stringify(obj), env: { ...process.env, CREWDECK_HOME: tmp } });

test('hook events written by the logger show up in the dashboard API', async () => {
  const r1 = send({ hook_event_name: 'PreToolUse', session_id: 's9', cwd: '/w', tool_name: 'Agent', tool_input: { description: 'Scout roles', subagent_type: 'crewdeck:job-scout' } });
  assert.equal(r1.status, 0);
  assert.equal(r1.stdout.toString(), '', 'the logger must print nothing');
  send({ hook_event_name: 'SubagentStart', session_id: 's9', cwd: '/w', agent_id: 'a1', agent_type: 'crewdeck:job-scout' });

  const server = createServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const state = await (await fetch(base + '/api/state')).json();
    assert.equal(state.sessions.length, 1);
    assert.equal(state.sessions[0].agents[0].name, 'job-scout');
    assert.equal(state.sessions[0].agents[0].task, 'Scout roles');
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Crewdeck/);
    assert.equal((await fetch(base + '/nope')).status, 404);
    assert.equal((await fetch(base + '/api/state', { method: 'POST' })).status, 405);
  } finally {
    server.close();
  }
});

test('the logger ignores bad input without failing or printing', () => {
  for (const bad of ['', 'not json', '{}', '{"hook_event_name":"Stop"}']) {
    const r = send(bad);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.toString() + r.stderr.toString(), '');
  }
  const lines = fs.readFileSync(path.join(tmp, 'events.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
});
