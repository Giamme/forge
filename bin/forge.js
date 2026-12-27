#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const forgeScript = path.join(root, 'forge');

function isWindowsBashStub(candidate) {
  const low = candidate.replace(/\//g, '\\').toLowerCase();
  return low.includes('\\system32\\bash.exe') || low.includes('\\syswow64\\bash.exe') || low.includes('\\windowsapps\\');
}

function findBash() {
  if (process.platform !== 'win32') {
    return fs.existsSync('/bin/bash') ? '/bin/bash' : 'bash';
  }
  for (const key of ['FORGE_BASH', 'BASH']) {
    const val = (process.env[key] || '').trim();
    if (val && fs.existsSync(val) && !isWindowsBashStub(val)) {
      return val;
    }
  }
  const candidates = [];
  const besideGit = [];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, 'bash.exe');
    if (fs.existsSync(p) && !isWindowsBashStub(p)) {
      candidates.push(p);
    }
    // Git for Windows puts only its folder cmd on PATH, which has no bash, and it can be on any drive.
    if (fs.existsSync(path.join(dir, 'git.exe'))) {
      for (const up of ['..', path.join('..', '..')]) {
        besideGit.push(path.join(dir, up, 'bin', 'bash.exe'), path.join(dir, up, 'usr', 'bin', 'bash.exe'));
      }
    }
  }
  candidates.push(...besideGit);
  for (const envRoot of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LocalAppData]) {
    if (!envRoot) continue;
    candidates.push(path.join(envRoot, 'Git', 'bin', 'bash.exe'));
    candidates.push(path.join(envRoot, 'Git', 'usr', 'bin', 'bash.exe'));
    candidates.push(path.join(envRoot, 'Programs', 'Git', 'bin', 'bash.exe'));
  }
  candidates.push('C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe');
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  console.error('forge: Git Bash (bash.exe) not found. Install Git for Windows or set FORGE_BASH.');
  process.exit(127);
}

// What Git Bash ends with on Windows when it could not start itself, so before it read a script: 256 after a line on why, and
// Windows' own number when one of its libraries could not start, without a word. A script of forge's ends with neither.
const NOT_STARTED = [256, 0xC0000142];

const bash = findBash();
const child = spawn(bash, [forgeScript, ...process.argv.slice(2)], {
  stdio: 'inherit',
  windowsHide: false,
});

const handlers = new Map();
function listen(sig, fn) {
  try {
    process.on(sig, fn);
    handlers.set(sig, fn);
  } catch (_err) {
    // Signal not supported on this platform.
  }
}
// Ctrl-C already reaches bash: the terminal sends it to the whole foreground process group, and a
// Windows console to every process attached to it. Passing it on would deliver it twice on macOS
// and Linux, and on Windows child.kill() always ends the process at once, before forge can clean
// up. So node only stays alive through it and leaves it to bash.
listen('SIGINT', () => {});
// SIGTERM and SIGHUP can reach node alone (a kill of its pid), so they are passed on.
for (const sig of ['SIGTERM', 'SIGHUP']) {
  listen(sig, () => {
    try {
      child.kill(sig);
    } catch (_err) {
      // Child may already have exited.
    }
  });
}

function cleanupSignals() {
  for (const [sig, fn] of handlers.entries()) {
    process.removeListener(sig, fn);
  }
}

child.on('error', (err) => {
  cleanupSignals();
  console.error(`forge: failed to launch ${bash}: ${err.message}`);
  process.exit(127);
});

child.on('exit', (code, signal) => {
  cleanupSignals();
  if (signal) {
    try {
      process.kill(process.pid, signal);
      return;
    } catch (_err) {
      process.exit(128);
    }
  }
  let ends = code == null ? 1 : code;
  if (process.platform === 'win32' && NOT_STARTED.includes(code)) {
    console.error("forge: Git Bash could not start, and forge needs it. Codex's sandbox on Windows does not let it: " +
      'run this outside of the sandbox.');
  } else if (process.platform === 'win32' && ends > 0 && ends % 256 === 0 && ends < 65 * 256) {
    // A signal ended bash, Ctrl-C say: it tells Windows the signal times 256, which Git Bash's prompt takes for a success.
    ends = 128 + ends / 256;
  }
  process.exit(ends);
});
