// Cross-platform runner for the fast PR smoke suite. Inline KEY=value npm-script
// assignments are not portable to Windows cmd.exe, so the two QA modes are set here.
const { spawnSync } = require('child_process');

const cli = require.resolve('@playwright/test/cli');
const smokeSpecs = [
  'tests/instrument.spec.js',
  'tests/onboarding.spec.js',
  'tests/reward.spec.js',
  'tests/tibo-techniques.spec.js',
  'tests/audio-loading.spec.js',
];

function runPlaywright(args, env) {
  const result = spawnSync(process.execPath, [cli, 'test', ...args], {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status == null ? 1 : result.status);
}

runPlaywright(smokeSpecs, { QA_HTTP: '1' });
runPlaywright(['tests/audio-loading.spec.js', '-g', 'file URL'], { QA_HTTP: '' });
