#!/usr/bin/env node
// PreToolUse guard: runs every rule in rules/ against the pending tool call.
// Exit code 2 blocks the call and shows the reason to Claude. Each rule has its own test in __tests__/.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseHookInput } from './lib/input.mjs';
import * as appliedMigrations from './rules/applied-migrations.mjs';
import * as otherProjects from './rules/other-projects.mjs';
import * as pkill from './rules/pkill.mjs';
import * as pushMaster from './rules/push-master.mjs';
import * as serverCommands from './rules/server-commands.mjs';
import * as versionFiles from './rules/version-files.mjs';

export const RULES = [pkill, pushMaster, versionFiles, appliedMigrations, otherProjects, serverCommands];

/**
 * @param {import('./lib/input.mjs').HookInput} input
 * @returns {{ rule: string, reason: string } | null}
 */
export function evaluate(input) {
  for (const rule of RULES) {
    const reason = rule.check(input);
    if (reason !== null) return { rule: rule.name, reason };
  }
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const verdict = evaluate(parseHookInput(readFileSync(0, 'utf8')));
  if (verdict !== null) {
    process.stderr.write(`Geblokkeerd door vangrail ${verdict.rule}: ${verdict.reason}\n`);
    process.exit(2);
  }
}
