#!/usr/bin/env node
'use strict';
// Local dashboard. Serves one page on 127.0.0.1 that shows which agent is
// working on what, read from the activity log the hooks write.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { eventsFile } = require('./paths');
const { buildState, parseLines } = require('./state');

const PORT = Number(process.env.CREWDECK_PORT || 4317);
const MAX_BYTES = 4 * 1024 * 1024; // read at most the last 4 MB of the log
const WINDOW_MS = 24 * 60 * 60 * 1000;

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
  const state = buildState(parseLines(text));
  state.sessions = state.sessions.filter((s) => now - Date.parse(s.lastAt) < WINDOW_MS);
  state.generatedAt = new Date(now).toISOString();
  return state;
}

function createServer() {
  const page = fs.readFileSync(path.join(__dirname, 'dashboard.html'));
  return http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    if (url === '/api/state') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(readState()));
    } else if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(page);
    } else {
      res.writeHead(404).end('Not found');
    }
  });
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

module.exports = { createServer, readState };
