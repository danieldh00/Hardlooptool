// Names of the owner's other projects must never leak into this (public) repository.
// The list itself is private: it comes from the OTHER_PROJECT_NAMES env var (comma or newline separated,
// a repository secret in CI) or from the git-ignored file .claude/other-projects.local.txt.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @param {string} projectDir
 * @param {NodeJS.ProcessEnv} env
 * @returns {string[]}
 */
export function loadProjectNames(projectDir, env = process.env) {
  const sources = [env.OTHER_PROJECT_NAMES ?? ''];
  const localFile = join(projectDir, '.claude', 'other-projects.local.txt');
  if (existsSync(localFile)) sources.push(readFileSync(localFile, 'utf8'));
  return [
    ...new Set(
      sources
        .join('\n')
        .split(/[,\n]/)
        .map((name) => name.trim())
        .filter((name) => name !== '' && !name.startsWith('#')),
    ),
  ];
}

/**
 * Returns the names that occur in the text as whole words, case-insensitive.
 * @param {string} text
 * @param {string[]} names
 * @returns {string[]}
 */
export function findProjectNames(text, names) {
  return names.filter((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(text);
  });
}
