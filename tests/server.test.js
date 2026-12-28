'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'crewdeck-srv-')));
process.env.CREWDECK_HOME = path.join(tmp, 'home');
const { createServer } = require('../scripts/dashboard');
const { manualCommand, launchTerminal } = require('../scripts/launch');

const project = path.join(tmp, "my project's folder");
fs.mkdirSync(project);

async function withServer(fn) {
  const launched = [];
  const server = createServer({ token: 'secret-token', launch: async (dir) => { launched.push(dir); return { opened: true, command: manualCommand(dir) }; } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body, headers = { 'x-crewdeck-token': 'secret-token' }) =>
    fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try { await fn({ base, post, launched }); } finally { server.close(); }
}

test('the page carries the token; requests without it cannot add projects or open terminals', async () => {
  await withServer(async ({ base, post, launched }) => {
    assert.match(await (await fetch(base + '/')).text(), /content="secret-token"/);
    for (const headers of [{}, { 'x-crewdeck-token': 'wrong' }, { 'x-crewdeck-token': 'secret-token', origin: 'https://evil.example' }]) {
      assert.equal((await post('/api/projects', { path: project }, headers)).status, 403);
      assert.equal((await post('/api/sessions', { path: project }, headers)).status, 403);
    }
    assert.deepEqual(launched, []);
    assert.equal((await (await fetch(base + '/api/state')).json()).projects.length, 0);
  });
});

test('a new session opens only in a folder that exists and is a listed project', async () => {
  await withServer(async ({ base, post, launched }) => {
    assert.equal((await post('/api/sessions', { path: project })).status, 400, 'not a project yet');
    assert.equal((await post('/api/projects', { path: path.join(tmp, 'missing') })).status, 400);
    assert.equal((await post('/api/projects', { path: 'relative/path' })).status, 400);
    assert.equal((await post('/api/projects', { path: __filename })).status, 400, 'a file is not a folder');
    assert.equal((await post('/api/projects', { path: project })).status, 200);
    const state = await (await fetch(base + '/api/state')).json();
    assert.deepEqual(state.projects.map((p) => p.path), [project]);
    const r = await (await post('/api/sessions', { path: project })).json();
    assert.equal(r.opened, true);
    assert.deepEqual(launched, [project]);
    assert.equal((await post('/api/projects/remove', { path: project })).status, 200);
    assert.equal((await post('/api/sessions', { path: project })).status, 400);
  });
});

test('bad bodies are refused', async () => {
  await withServer(async ({ base }) => {
    const send = (body) => fetch(base + '/api/projects', { method: 'POST', headers: { 'x-crewdeck-token': 'secret-token' }, body });
    assert.equal((await send('not json')).status, 400);
    assert.equal((await send(JSON.stringify({ path: '/' + 'a'.repeat(5000) }))).status, 400);
    assert.equal((await fetch(base + '/api/state', { method: 'DELETE' })).status, 405);
  });
});

test('the fallback command quotes awkward folder names; other platforms get the command instead of a terminal', async () => {
  assert.equal(manualCommand("/a/it's here"), "cd '/a/it'\\''s here' && claude");
  const r = await launchTerminal('/some/dir', 'linux');
  assert.equal(r.opened, false);
  assert.equal(r.command, "cd '/some/dir' && claude");
});
