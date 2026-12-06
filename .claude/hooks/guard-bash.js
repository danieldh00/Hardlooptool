#!/usr/bin/env node
// PreToolUse-hook voor Bash: blokkeert commando's die in deze repo/sandbox
// schade doen (zie "Harde regels" in CLAUDE.md). Exitcode 2 = geweigerd.
let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let cmd = '';
  try {
    cmd = JSON.parse(raw).tool_input.command || '';
  } catch {
    process.exit(0);
  }
  // Eén "git push"-commando, tot aan de volgende |, ; of &.
  const push = String.raw`\bgit\b[^|;&]*\spush\b[^|;&]*`;
  const rules = [
    [/\bpkill\b[^|;&]*\s(-[a-zA-Z]*f|--full\b)/, 'Geen `pkill -f`/`--full`: dat killt in de cloud-sandbox de eigen shell. Stop de testserver met `kill $(lsof -ti tcp:3200)`.'],
    // --force, --force-with-lease, -f (ook gecombineerd, bv. -uf) en +<ref>-refspecs.
    [new RegExp(push + String.raw`\s(--force\b|-[a-zA-Z]*f\b|\+\S)`), 'Geen force-push (`--force`, `-f`, `--force-with-lease` of `+<ref>`): push gewoon en los conflicten op.'],
    // master als doel: `origin master`, `HEAD:master`, `refs/heads/master`.
    [new RegExp(push + String.raw`[\s:/]master(?=[\s|;&]|$)`), 'Niet direct naar `master` pushen: dat is de productiebranch waar Supervisor van bijwerkt. Werk via een PR.'],
  ];
  for (const [re, msg] of rules) {
    if (re.test(cmd)) {
      process.stderr.write(`${msg}\n`);
      process.exit(2);
    }
  }
  process.exit(0);
});
