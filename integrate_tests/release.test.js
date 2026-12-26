import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

function runRelease(script, args = [], failStage = false) {
  const bin = mkdtempSync(path.join(tmpdir(), 'junit2json-release-test-'));
  try {
    copyFileSync(script, path.join(bin, 'release.sh'));
    const commands = {
      npm: 'echo "npm $*"\nif [ "$1" = stage ] && [ "$FAIL_STAGE" = 1 ]; then exit 1; fi',
      npx: 'echo "npx $*"',
      git: 'echo "git $*"',
      jq: 'echo 4.0.1',
    };
    for (const [command, body] of Object.entries(commands)) {
      const file = path.join(bin, command);
      writeFileSync(file, `#!/bin/sh\n${body}\n`);
      chmodSync(file, 0o755);
    }

    const shellPath = process.platform === 'win32'
      ? bin.replace(/^([A-Za-z]):\\/, (_, drive) => `/${drive.toLowerCase()}/`).replaceAll('\\', '/')
      : bin;
    return spawnSync('bash', [
      '-c', 'PATH="$MOCK_BIN"; export PATH; exec /bin/bash ./release.sh "$@"', 'release-test', ...args,
    ], {
      cwd: bin,
      encoding: 'utf8',
      env: {
        ...process.env,
        MOCK_BIN: shellPath,
        FAIL_STAGE: failStage ? '1' : '0',
      },
    });
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

for (const [script, args, stageCommand] of [
  ['scripts/publish.sh', ['4.0.1'], 'npm stage publish'],
  ['scripts/prepublish.sh', [], 'npm stage publish --tag=beta'],
]) {
  test(`${script} stages npm before publishing to JSR`, () => {
    const result = runRelease(script, args);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const stage = result.stdout.indexOf(`\n${stageCommand}\n`);
    const jsr = result.stdout.indexOf('\nnpx -y jsr publish\n');
    assert.ok(stage !== -1, result.stdout);
    assert.ok(jsr > stage, result.stdout);
  });

  test(`${script} stops if npm staging fails`, () => {
    const result = runRelease(script, args, true);
    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    assert.ok(result.stdout.includes(`\n${stageCommand}\n`), result.stdout);
    assert.doesNotMatch(result.stdout, /\nnpx -y jsr publish\n/);
  });
}
