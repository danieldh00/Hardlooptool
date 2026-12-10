// Versions are git tags (vX.Y.Z) plus GitHub Releases, made only by the release workflow from changes/ fragments.
// There is no VERSION or CHANGELOG.md file; creating one by hand is blocked too.
import { basename } from 'node:path';
import { bashCommand, editedFile } from '../lib/input.mjs';
import { repoRelative } from '../lib/repo.mjs';
import { gitSubcommand, redirectTargets, simpleCommands } from '../lib/shell.mjs';

export const name = 'version-files';

const GENERATED = new Set(['VERSION', 'CHANGELOG.md']);
const MESSAGE =
  'Versies (tags vX.Y.Z, GitHub Releases) maakt alleen de release-workflow; er is geen VERSION of CHANGELOG.md. Voeg een fragment toe in changes/<naam>.md met `bump: patch|minor|major`.';

/** @param {string} path @param {string} cwd */
function isGenerated(path, cwd) {
  const rel = repoRelative(path, cwd);
  return rel !== null ? GENERATED.has(rel) : GENERATED.has(basename(path)) && !path.includes('/');
}

const WRITERS = new Set(['rm', 'mv', 'cp', 'tee', 'truncate', 'touch', 'sed', 'perl', 'ln', 'dd']);

/**
 * `git tag` writes unless it only lists (`git tag`, `-l`, `--list`, `--contains`, ...).
 * @param {string[]} args
 */
function isTagWrite(args) {
  if (args.length === 0) return false;
  const listing = ['-l', '--list', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '-n', '--column', '--sort', '-v', '--verify'];
  if (args.some((a) => listing.includes(a) || a.startsWith('--sort=') || a.startsWith('--format='))) return false;
  return true;
}

/** @param {import('../lib/input.mjs').HookInput} input */
export function check(input) {
  const file = editedFile(input);
  if (file !== null && isGenerated(file, input.cwd)) return MESSAGE;

  const command = bashCommand(input);
  if (command === '') return null;
  if (redirectTargets(command).some((target) => isGenerated(target, input.cwd))) return MESSAGE;

  for (const tokens of simpleCommands(command)) {
    if (tokens[0] === 'npm' && tokens[1] === 'version') return '`npm version` is geblokkeerd. ' + MESSAGE;
    if (tokens[0] === 'composer' && tokens[1] === 'config' && tokens[2] === 'version') return MESSAGE;
    if (tokens[0] === 'gh' && tokens[1] === 'release' && ['create', 'edit', 'delete', 'upload'].includes(tokens[2] ?? '')) {
      return MESSAGE;
    }
    if (tokens[0] === 'gh' && tokens[1] === 'api' && tokens.some((t) => /\/(?:releases|git\/refs\/tags|git\/tags)\b/.test(t))) {
      const method = tokens.find((t, i) => tokens[i - 1] === '-X' || tokens[i - 1] === '--method') ?? '';
      const hasFields = tokens.some((t) => /^(?:-f|-F|--field|--raw-field|--input)$/.test(t));
      if (method.toUpperCase() !== 'GET' && (method !== '' || hasFields)) return MESSAGE;
    }
    const gitCmd = gitSubcommand(tokens);
    if (gitCmd !== null && gitCmd.sub === 'tag' && isTagWrite(gitCmd.args)) return MESSAGE;
    if (gitCmd !== null && gitCmd.sub === 'push' && gitCmd.args.some((a) => a === '--tags' || a === '--follow-tags' || /(?:^|:)(?:refs\/tags\/)?v\d/.test(a))) {
      return MESSAGE;
    }
    const writes = WRITERS.has(tokens[0] ?? '') || (gitCmd !== null && ['rm', 'mv'].includes(gitCmd.sub));
    if (writes && tokens.slice(1).some((t) => !t.startsWith('-') && isGenerated(t, input.cwd))) return MESSAGE;
  }
  return null;
}
