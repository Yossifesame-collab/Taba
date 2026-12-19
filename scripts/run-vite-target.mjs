import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

const [, , target, ...viteArgs] = process.argv;

if (!target || !['taba-test', 'prod'].includes(target)) {
  console.error('Usage: node scripts/run-vite-target.mjs <taba-test|prod> [vite args...]');
  process.exit(1);
}

const env = { ...process.env };
if (target === 'taba-test') {
  env.VITE_FIREBASE_TARGET = 'taba-test';
  console.log('[Firebase Target] TEST -> project=taba-test-6bcd9, db=(default)');
} else {
  delete env.VITE_FIREBASE_TARGET;
  console.log(
    '[Firebase Target] PROD -> data-project=gen-lang-client-0548729228, db=ai-studio-taba-af6fc20e-1ec4-43c8-b865-229663efe550'
  );
}

const child = spawn(process.execPath, [viteBin, ...viteArgs], {
  cwd: rootDir,
  env,
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
