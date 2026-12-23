import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const compose = [
  'compose',
  '-p',
  'kanban-board-' + process.pid,
  '-f',
  'compose.e2e.yml',
];
// The checked-in test settings match compose.e2e.yml. Never inherit development DB URLs.
const env = {
  ...process.env,
  ...parseEnv(readFileSync(resolve(root, 'backend/.env.e2e.example'), 'utf8')),
  E2E_ENV: 'true',
};
if (
  new URL(env.DATABASE_URL).host !== 'localhost:5433' ||
  new URL(env.DATABASE_URL).pathname !== '/kanban_e2e' ||
  env.REDIS_URL !== 'redis://localhost:6380'
) {
  throw new Error('看板 E2E 只能使用 compose.e2e.yml 的測試資料庫');
}

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(' ')} 執行失敗`);
}

const cli = process.env.npm_execpath;
const pnpm = (...args) =>
  /\.[cm]?js$/.test(cli)
    ? run(process.execPath, [cli, ...args])
    : run(cli, args);
try {
  // Reserve the E2E ports before rebuilding anything shared by board test runs.
  run('docker', [...compose, 'up', '-d', '--wait', '--wait-timeout', '60']);
  pnpm('prisma:generate');
  pnpm('build:contracts');
  pnpm('--filter', 'backend', 'exec', 'nest', 'build', '--path', 'tsconfig.board-e2e.json');
  pnpm('--filter', 'backend', 'db:e2e:migrate');
  run(
    process.execPath,
    [
      'node_modules/@playwright/test/cli.js',
      'test',
      '--config=playwright.board.config.ts',
      ...process.argv.slice(2),
    ],
    resolve(root, 'frontend'),
  );
} finally {
  run('docker', [...compose, 'down', '--volumes']);
}
