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
  const rules = [
    [/\bpkill\b[^|;&]*\s-[a-zA-Z]*f/, 'Geen `pkill -f`: dat killt in de cloud-sandbox de eigen shell. Stop de testserver met `kill $(lsof -ti tcp:3200)`.'],
    [/\bgit\s+push\b[^|;&]*(--force\b|\s-f\b)[^|;&]*\bmaster\b|\bgit\s+push\b[^|;&]*\bmaster\b[^|;&]*(--force\b|\s-f\b)/, 'Geen force-push naar `master`: dat is de productiebranch waar Supervisor van bijwerkt.'],
  ];
  for (const [re, msg] of rules) {
    if (re.test(cmd)) {
      process.stderr.write(`${msg}\n`);
      process.exit(2);
    }
  }
  process.exit(0);
});
