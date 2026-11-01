#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Завершает работу без продолжения при ошибке проверки.
function fail(message) {
  console.error(message);
  process.exit(1);
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  // Читает JSON-запись и список точных запросов взаимодействия для удаления.
  let payload;
  try {
    payload = JSON.parse(input);
  } catch {
    fail('Input must be valid JSON.');
  }

  const { record, remove_prompts = [] } = payload || {};
  if (!record || record.type !== 'result' || typeof record.result !== 'string' ||
      typeof record.timestamp !== 'string' || typeof record.base_commit !== 'string' ||
      !Array.isArray(record.related_prompts) || typeof record.commit_expected !== 'boolean') {
    fail('Input record is missing required result fields.');
  }
  if (!Array.isArray(remove_prompts) || remove_prompts.some((item) =>
    !item || typeof item.timestamp !== 'string' || typeof item.session_id !== 'string')) {
    fail('remove_prompts must contain timestamp/session_id pairs.');
  }

  const root = process.cwd();
  const logPath = path.join(root, 'logs', 'agent-history.jsonl');
  const oldPath = path.join(root, 'desc', 'agent-history.jsonl');
  if (!fs.existsSync(logPath) && fs.existsSync(oldPath)) {
    fail('Current log is missing; the legacy desc/agent-history.jsonl exists. No changes made.');
  }

  // Загружает журнал и проверяет каждую непустую строку до любых изменений.
  const original = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
  const hadFinalNewline = original.endsWith('\n');
  const lines = original.split(/\r?\n/);
  const records = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].trim()) continue;
    try {
      records.push({ line: lines[i], value: JSON.parse(lines[i]) });
    } catch {
      fail(`Invalid JSON on non-empty line ${i + 1}; no changes made.`);
    }
  }

  // Удаляет только prompt-записи, однозначно указанные парой сессия/время.
  const removals = new Set(remove_prompts.map((item) => `${item.session_id}\u0000${item.timestamp}`));
  const retained = records.filter(({ value }) =>
    !(value.type === 'prompt' && removals.has(`${value.session_id}\u0000${value.timestamp}`)));
  const removedCount = records.length - retained.length;
  if (removedCount !== removals.size) {
    fail(`Expected to remove ${removals.size} exact interaction prompt(s), removed ${removedCount}; no changes made.`);
  }

  // Проверяет, что итог ссылается ровно на запросы текущего этапа.
  const latest = retained.filter(({ value }) => value.type === 'result')
    .map(({ value }) => value).sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))[0];
  const promptsAfterResult = retained.map(({ value }) => value).filter((value) =>
    value.type === 'prompt' && (!latest || String(value.timestamp) > String(latest.timestamp)));
  const stagePrompts = promptsAfterResult.filter((value) => value.base_commit === record.base_commit);
  const expected = new Set(stagePrompts.map((value) => `${value.session_id}\u0000${value.timestamp}`));
  const supplied = new Set(record.related_prompts.map((value) => `${value.session_id}\u0000${value.timestamp}`));
  if (expected.size !== supplied.size || [...expected].some((key) => !supplied.has(key))) {
    fail('related_prompts do not match prompts in the current stage after interaction records are excluded. No changes made.');
  }

  // Перезаписывает журнал без удалённых строк и добавляет проверенный итог последним.
  const serialized = JSON.stringify(record);
  JSON.parse(serialized);
  const output = retained.map(({ line }) => line).join('\n');
  const prefix = output.length ? output + (hadFinalNewline ? '\n' : '') : '';
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(logPath, prefix + serialized + '\n', 'utf8');

  const lastLine = fs.readFileSync(logPath, 'utf8').trimEnd().split(/\r?\n/).at(-1);
  const verified = JSON.parse(lastLine);
  if (JSON.stringify(verified) !== serialized) fail('Post-write verification failed.');
  console.log(JSON.stringify({ path: 'logs/agent-history.jsonl', removed_interaction_prompts: removedCount, timestamp: record.timestamp, result: record.result }));
});
