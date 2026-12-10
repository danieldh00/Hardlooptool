// `pkill -f` matches full command lines and can kill the editor, the agent or the database by accident.
import { bashCommand } from '../lib/input.mjs';
import { simpleCommands } from '../lib/shell.mjs';

export const name = 'pkill-f';

/** @param {import('../lib/input.mjs').HookInput} input */
export function check(input) {
  for (const tokens of simpleCommands(bashCommand(input))) {
    if (tokens[0] !== 'pkill') continue;
    const full = tokens.slice(1).some((t) => t === '--full' || /^-[A-Za-z]*f[A-Za-z]*$/.test(t));
    if (full) {
      return '`pkill -f` is geblokkeerd: het matcht volledige commandoregels en raakt makkelijk het verkeerde proces. Stop een proces via zijn PID of de servertaak.';
    }
  }
  return null;
}
