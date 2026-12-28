#!/usr/bin/env node
'use strict';
// Local dashboard. Serves one page on 127.0.0.1 that shows projects, their
// Claude Code sessions, which agent is working on what, and a summarised
// activity log. It can also open a new terminal session in a project folder.
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { home, eventsFile } = require('./paths');
const { buildState, buildProjects, parseLines } = require('./state');
const { launchTerminal } = require('./launch');

const PORT = Number(process.env.CREWDECK_PORT || 4317);
const MAX_BYTES = 4 * 1024 * 1024; // read at most the last 4 MB of the log
const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY = 4096;

const projectsFile = () => path.join(home(), 'projects.json');

function readSaved() {
  try {
    const list = JSON.parse(fs.readFileSync(projectsFile(), 'utf8'));
    return Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [];
  } catch { return []; }
}
function writeSaved(list) {
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(projectsFile(), JSON.stringify([...new Set(list)], null, 2));
}

// A usable project folder: an absolute path to a directory that exists.
function checkDir(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p) || p.length > 1024) return null;
  try {
    const real = fs.realpathSync(p);
    return fs.statSync(real).isDirectory() ? real : null;
  } catch { return null; }
}

function readState(now = Date.now()) {
  let text = '';
  try {
    const file = eventsFile();
    const size = fs.statSync(file).size;
    const start = Math.max(0, size - MAX_BYTES);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    text = buf.toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
  } catch { /* no log yet */ }
  const state = buildState(parseLines(text), now);
  state.sessions = state.sessions.filter((s) => now - Date.parse(s.lastAt) < WINDOW_MS);
  state.projects = buildProjects(state.sessions, readSaved(), now);
  state.generatedAt = new Date(now).toISOString();
  return state;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let tooLarge = false;
    req.on('data', (c) => {
      // Past the limit, keep draining without storing, so the client still
      // gets a proper answer instead of a dropped connection.
      if (tooLarge) return;
      raw += c;
      if (raw.length > MAX_BODY) { tooLarge = true; raw = ''; }
    });
    req.on('end', () => {
      if (tooLarge) return reject(new Error('too large'));
      try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

function createServer({ launch = launchTerminal, token = crypto.randomBytes(24).toString('hex') } = {}) {
  // One self-contained page: the shared display rules (view.js) are inlined
  // where the page asks for them, and the token goes into a meta tag.
  const view = fs.readFileSync(path.join(__dirname, 'view.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, 'dashboard.html'), 'utf8')
    .replace('/*__CREWDECK_VIEW__*/', () => view)
    .replace('__CREWDECK_TOKEN__', () => token);
  const json = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  // Anything that changes state or opens a terminal must come from this page:
  // the request has to be addressed to this machine by name and carry the
  // token that only the served page knows.
  const trusted = (req) => {
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' && host !== 'localhost') return false;
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return false;
    const given = Buffer.from(String(req.headers['x-crewdeck-token'] || ''));
    const want = Buffer.from(token);
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  };

  const server = http.createServer(async (req, res) => {
    const url = (req.url || '/').split('?')[0];
    try {
      if (req.method === 'GET' && url === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(page);
      } else if (req.method === 'GET' && url === '/api/state') {
        json(res, 200, readState());
      } else if (req.method === 'POST' && ['/api/projects', '/api/projects/remove', '/api/sessions'].includes(url)) {
        if (!trusted(req)) return json(res, 403, { error: 'Not allowed.' });
        const body = await readBody(req);
        if (url === '/api/projects/remove') {
          writeSaved(readSaved().filter((p) => p !== body.path));
          return json(res, 200, { ok: true });
        }
        const dir = checkDir(body.path);
        if (!dir) return json(res, 400, { error: "That folder doesn't exist on this machine. Give the full path, for example /Users/you/code/my-app." });
        if (url === '/api/projects') {
          writeSaved([...readSaved(), dir]);
          return json(res, 200, { ok: true, path: dir });
        }
        // New sessions open only in folders already listed as projects.
        const known = readState().projects.some((p) => p.path === dir || checkDir(p.path) === dir);
        if (!known) return json(res, 400, { error: 'Add this folder as a project first.' });
        json(res, 200, await launch(dir));
      } else if (['GET', 'POST'].includes(req.method)) {
        res.writeHead(404).end('Not found');
      } else {
        res.writeHead(405).end();
      }
    } catch {
      json(res, 400, { error: 'Bad request.' });
    }
  });
  server.crewdeckToken = token;
  return server;
}

if (require.main === module) {
  const server = createServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Crewdeck dashboard is already running: http://127.0.0.1:${PORT}`);
      process.exit(0);
    }
    console.error(`Crewdeck dashboard could not start: ${err.message}`);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Crewdeck dashboard: http://127.0.0.1:${PORT}`);
  });
}

module.exports = { createServer, readState, checkDir };
