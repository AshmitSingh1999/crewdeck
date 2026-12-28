'use strict';
const os = require('node:os');
const path = require('node:path');

// Where Crewdeck keeps its activity log. Override with CREWDECK_HOME.
function home() {
  return process.env.CREWDECK_HOME || path.join(os.homedir(), '.claude', 'crewdeck');
}
function eventsFile() {
  return path.join(home(), 'events.jsonl');
}
module.exports = { home, eventsFile };
