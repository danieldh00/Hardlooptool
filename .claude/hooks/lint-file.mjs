#!/usr/bin/env node
// PostToolUse: lints the file Claude just edited. ESLint for frontend code (reports, exit 2 on errors so
// Claude fixes them), Pint for backend PHP (formats in place). Silently skips when tools are not installed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { editedFile, parseHookInput } from './lib/input.mjs';

/**
 * Decides which linter applies to a file. Exported for tests.
 * @param {string} file absolute path
 * @param {string} projectDir
 * @returns {{ tool: 'eslint' | 'pint', cwd: string, bin: string, args: string[] } | null}
 */
export function linterFor(file, projectDir) {
  const rel = relative(projectDir, file).split('\\').join('/');
  if (rel.startsWith('frontend/') && ['.ts', '.tsx', '.vue', '.js', '.mjs', '.cjs'].includes(extname(file))) {
    const cwd = join(projectDir, 'frontend');
    return { tool: 'eslint', cwd, bin: join(cwd, 'node_modules', '.bin', 'eslint'), args: ['--max-warnings=0', '--no-warn-ignored', file] };
  }
  if (rel.startsWith('backend/') && extname(file) === '.php') {
    const cwd = join(projectDir, 'backend');
    return { tool: 'pint', cwd, bin: join(cwd, 'vendor', 'bin', 'pint'), args: ['--quiet', file] };
  }
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const input = parseHookInput(readFileSync(0, 'utf8'));
  const file = editedFile(input);
  const linter = file === null ? null : linterFor(file, input.projectDir);
  if (linter === null || !existsSync(linter.bin) || file === null || !existsSync(file)) process.exit(0);

  const result = spawnSync(linter.bin, linter.args, { cwd: linter.cwd, encoding: 'utf8' });
  if (result.status !== 0) {
    process.stderr.write(`${linter.tool} meldt problemen in ${file}:\n${result.stdout}${result.stderr}\n`);
    process.exit(2);
  }
}
