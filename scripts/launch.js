'use strict';
// Opens a normal Claude Code session in a terminal window, in a given folder.
// The folder path is passed as an argument, never pasted into a command line,
// so a strange folder name cannot run anything.
const { execFile } = require('node:child_process');

const APPLESCRIPT = [
  'on run argv',
  '  tell application "Terminal"',
  '    activate',
  '    do script "cd " & quoted form of (item 1 of argv) & " && claude"',
  '  end tell',
  'end run',
].join('\n');

const shellQuote = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
const manualCommand = (dir) => `cd ${shellQuote(dir)} && claude`;

function launchTerminal(dir, platform = process.platform) {
  return new Promise((resolve) => {
    if (platform !== 'darwin') {
      resolve({ opened: false, command: manualCommand(dir), reason: 'Opening a terminal is only automated on macOS for now.' });
      return;
    }
    execFile('osascript', ['-e', APPLESCRIPT, dir], { timeout: 15000 }, (err) => {
      if (err) resolve({ opened: false, command: manualCommand(dir), reason: 'macOS did not allow opening Terminal.' });
      else resolve({ opened: true, command: manualCommand(dir) });
    });
  });
}

module.exports = { launchTerminal, manualCommand, APPLESCRIPT };
