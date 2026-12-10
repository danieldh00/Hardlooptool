#!/usr/bin/env node
// Guards that tracked files, commit messages and the PR title/body contain no names of other projects.
// Names come from OTHER_PROJECT_NAMES (repository secret) or .claude/other-projects.local.txt.
// Usage: node scripts/check-project-names.mjs [<base-ref>]   (commits in <base-ref>..HEAD are checked)
// PR_TITLE and PR_BODY are read from the environment when set (CI).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { findProjectNames, loadProjectNames } from '../.claude/hooks/lib/project-names.mjs';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const names = loadProjectNames(root);
if (names.length === 0) {
  console.log('Namencheck overgeslagen: OTHER_PROJECT_NAMES is niet gezet (zie docs/GITHUB-INSTELLINGEN.md).');
  process.exit(0);
}

/** @type {string[]} */
const hits = [];
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
for (const file of files) {
  let text;
  try {
    text = readFileSync(`${root}/${file}`, 'utf8');
  } catch {
    continue; // submodule or unreadable entry
  }
  if (text.includes('\0')) continue; // binary
  if (findProjectNames(text, names).length > 0 || findProjectNames(file, names).length > 0) hits.push(`bestand ${file}`);
}

const base = process.argv[2];
if (base !== undefined) {
  const log = execFileSync('git', ['log', '--format=%H%x00%B%x01', `${base}..HEAD`], { cwd: root, encoding: 'utf8' });
  for (const entry of log.split('\x01')) {
    const [sha, message = ''] = entry.trim().split('\0');
    if (sha && findProjectNames(message, names).length > 0) hits.push(`commit ${sha.slice(0, 12)}`);
  }
}
for (const key of ['PR_TITLE', 'PR_BODY']) {
  if (findProjectNames(process.env[key] ?? '', names).length > 0) hits.push(key === 'PR_TITLE' ? 'PR-titel' : 'PR-tekst');
}

if (hits.length > 0) {
  // Never print the names themselves: CI logs of a public repository are public.
  console.error(`Namen van andere projecten gevonden in:\n- ${hits.join('\n- ')}`);
  process.exit(1);
}
console.log(`Namencheck geslaagd (${files.length} bestanden).`);
