const { appendFileSync, mkdirSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

let input = '';

async function main() {
  for await (const chunk of process.stdin) input += chunk;

  const event = JSON.parse(input);
  const prompt = event.prompt || '';

  // Subagent hand-backs can arrive as prompt events; they are not user requests.
  if (
    /<agent-message\b/i.test(prompt) ||
    /\[Subagent hand-back\]/i.test(prompt) ||
    /Another Claude session sent a message:/i.test(prompt)
  ) {
    return;
  }

  const cwd = event.cwd || process.cwd();
  const rootResult = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });

  if (rootResult.status !== 0) {
    throw new Error(`Cannot locate repository root from ${cwd}`);
  }

  const root = rootResult.stdout.trim();
  const headResult = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  });

  const timestamp = new Date(Date.now() + 3 * 60 * 60 * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, '+03:00');
  const entry = {
    prompt: event.prompt || '',
    timestamp,
    type: 'prompt',
    session_id: event.session_id || null,
    base_commit: headResult.status === 0 ? headResult.stdout.trim() : null,
  };

  const logDirectory = path.join(root, 'logs');
  mkdirSync(logDirectory, { recursive: true });
  appendFileSync(
    path.join(logDirectory, 'agent-history.jsonl'),
    `${JSON.stringify(entry)}\n`,
    'utf8',
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
