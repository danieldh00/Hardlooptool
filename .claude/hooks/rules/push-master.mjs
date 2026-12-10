// Nothing goes to master except through a pull request.
import { bashCommand } from '../lib/input.mjs';
import { git } from '../lib/repo.mjs';
import { gitSubcommand, simpleCommands } from '../lib/shell.mjs';

export const name = 'push-master';

const PROTECTED = /^(?:\+?(?:[^:]*:)?(?:refs\/heads\/)?(?:master|main))$/;

/** @param {import('../lib/input.mjs').HookInput} input */
export function check(input) {
  for (const tokens of simpleCommands(bashCommand(input))) {
    const cmd = gitSubcommand(tokens);
    if (cmd === null || cmd.sub !== 'push') continue;

    const flags = cmd.args.filter((a) => a.startsWith('-'));
    if (flags.includes('--all') || flags.includes('--mirror')) {
      return '`git push --all/--mirror` is geblokkeerd: dat duwt ook master. Push alleen je eigen branch.';
    }
    const positional = cmd.args.filter((a) => !a.startsWith('-'));
    const refspecs = positional.slice(1);
    if (refspecs.some((ref) => PROTECTED.test(ref))) {
      return 'Pushen naar master is geblokkeerd. Push je eigen branch en open een PR.';
    }
    if (refspecs.length === 0 && git(['rev-parse', '--abbrev-ref', 'HEAD'], input.cwd) === 'master') {
      return 'Je staat op master: `git push` zonder refspec is geblokkeerd. Maak een branch en open een PR.';
    }
  }
  return null;
}
