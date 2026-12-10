// Names of the owner's other projects must not end up in files, commits or PR texts.
import { bashCommand, writtenTexts } from '../lib/input.mjs';
import { findProjectNames, loadProjectNames } from '../lib/project-names.mjs';

export const name = 'other-projects';

/** @param {import('../lib/input.mjs').HookInput} input */
export function check(input, env = process.env) {
  const names = loadProjectNames(input.projectDir, env);
  if (names.length === 0) return null;
  const texts = [...writtenTexts(input), bashCommand(input)];
  const found = [...new Set(texts.flatMap((text) => findProjectNames(text, names)))];
  if (found.length === 0) return null;
  return `Verwijzing naar een ander project gevonden (${found.length} naam/namen). Haal die uit de tekst; dit project staat op zichzelf en de repo is publiek.`;
}
