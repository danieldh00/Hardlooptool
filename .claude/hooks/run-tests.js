#!/usr/bin/env node
// PostToolUse-hook: na een wijziging in hardlopen/ de unit- en API-tests
// draaien. Bij een fout gaat de uitvoer (exitcode 2) terug naar Claude.
const { spawnSync } = require('child_process');
const path = require('path');

let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let file = '';
  try {
    const input = JSON.parse(raw);
    file = (input.tool_input && (input.tool_input.file_path || input.tool_input.notebook_path)) || '';
  } catch {
    process.exit(0);
  }
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const rel = path.relative(root, path.resolve(root, file)).split(path.sep).join('/');
  if (!/^hardlopen\/(backend\/(src|test)\/|frontend\/)/.test(rel)) process.exit(0);
  if (!/\.(js|json|html)$/.test(rel)) process.exit(0);

  const res = spawnSync('npm', ['test', '--silent'], {
    cwd: path.join(root, 'hardlopen', 'backend'),
    encoding: 'utf8',
    timeout: 120000,
  });
  if (res.status === 0) process.exit(0);
  const out = `${res.stdout || ''}${res.stderr || ''}`;
  const lines = out.split('\n');
  // 'not ok'-regels plus de foutmelding die erna komt (die staat soms op de
  // regel na 'error: |-').
  const failures = lines.filter((l, i) => /^not ok|^error:|^# (pass|fail)/.test(l.trim()) || /^error: \|-/.test((lines[i - 1] || '').trim()));
  process.stderr.write(`Tests falen na wijziging in ${rel}:\n${failures.slice(0, 40).join('\n') || out.slice(-3000)}\n`);
  process.exit(2);
});
