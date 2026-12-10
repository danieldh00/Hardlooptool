// A migration that is already on master has run somewhere: changing it splits the schema history.
import { bashCommand, editedFile } from '../lib/input.mjs';
import { existsOnMaster, repoRelative } from '../lib/repo.mjs';
import { gitSubcommand, redirectTargets, simpleCommands } from '../lib/shell.mjs';

export const name = 'applied-migrations';

const MIGRATION = /(?:^|\/)database\/migrations\/[^/\s]+\.php$/;
const WRITERS = new Set(['rm', 'mv', 'cp', 'tee', 'truncate', 'sed', 'perl', 'ln', 'dd', 'patch']);

/** @param {string} path @param {string} cwd */
function isAppliedMigration(path, cwd) {
  if (!MIGRATION.test(path)) return false;
  const rel = repoRelative(path, cwd);
  return rel !== null && existsOnMaster(rel, cwd);
}

/** @param {string} path */
function message(path) {
  return `${path} staat al op master en mag niet meer wijzigen. Maak een nieuwe migratie met het volgende nummer (skill /nieuwe-migratie).`;
}

/** @param {import('../lib/input.mjs').HookInput} input */
export function check(input) {
  const file = editedFile(input);
  if (file !== null && isAppliedMigration(file, input.cwd)) return message(file);

  const command = bashCommand(input);
  if (command === '') return null;
  for (const target of redirectTargets(command)) {
    if (isAppliedMigration(target, input.cwd)) return message(target);
  }
  for (const tokens of simpleCommands(command)) {
    const gitCmd = gitSubcommand(tokens);
    const writes = WRITERS.has(tokens[0] ?? '') || (gitCmd !== null && ['rm', 'mv'].includes(gitCmd.sub));
    if (!writes) continue;
    const hit = tokens.slice(1).find((t) => !t.startsWith('-') && isAppliedMigration(t, input.cwd));
    if (hit !== undefined) return message(hit);
  }
  return null;
}
