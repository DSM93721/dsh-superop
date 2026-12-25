import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionLedger, checkCondition } from '../../lib/rel/commitments.js';

test('commitments: bind -> guard deny -> verify -> stale -> resubmit -> persisted submit', () => {
  const root = mkdtempSync(join(tmpdir(), 'rel-ledger-test-'));
  try {
    const file = join(root, 'answer.txt');
    const ledgerFile = join(root, 'ledger.json');
    let now = 1000;
    const ledger = new SessionLedger({ id: 's-test', workspaceRoot: root, filePath: ledgerFile, now: () => now });
    const bound = ledger.bind([{ kind: 'file_contains', path: 'answer.txt', text: 'REL_OK', label: 'final artifact' }]);
    assert.equal(bound.ok, true);
    assert.equal(bound.bound[0].id, 'c1');
    assert.deepEqual(bound.bound[0].scope, ['present', 'rel_submit']);
    assert.equal(ledger.guard('rel_submit').code, 'REL_VERIFY_REQUIRED');
    assert.equal(ledger.guard('read'), null);

    let v = ledger.verify();
    assert.equal(v.ok, false);
    assert.equal(v.code, 'REL_VERIFY_FAILED');
    writeFileSync(file, 'prefix REL_OK suffix');
    v = ledger.verify();
    assert.equal(v.ok, true);
    assert.equal(ledger.guard('present'), null);
    assert.equal(ledger.guard('rel_submit'), null);

    writeFileSync(file, 'prefix changed');
    assert.equal(ledger.guard('present').code, 'REL_VERIFY_STALE');
    let sub = ledger.submit();
    assert.equal(sub.ok, false);
    assert.equal(sub.code, 'REL_SUBMIT_BLOCKED');
    assert.equal(ledger.commitments[0].status, 'open');

    writeFileSync(file, 'REL_OK again');
    assert.equal(ledger.verify().ok, true);
    now = 2000;
    sub = ledger.submit();
    assert.equal(sub.ok, true);
    assert.equal(sub.code, 'REL_SUBMITTED');
    assert.equal(ledger.submitted, true);
    assert.throws(() => ledger.bind([{ kind: 'file_exists', path: 'answer.txt' }]), /REL_ALREADY_SUBMITTED/);

    const reloaded = new SessionLedger({ id: 's-test', workspaceRoot: root, filePath: ledgerFile, now: () => 3000 });
    assert.equal(reloaded.loadedFromDisk, true);
    assert.equal(reloaded.submitted, true);
    assert.equal(reloaded.commitments[0].status, 'verified');
    assert.equal(reloaded.snapshot().evidenceCount >= 4, true);
    for (const c of reloaded.snapshot().commitments) {
      for (const [k, v] of Object.entries(c)) assert.notEqual(v, undefined, `snapshot field ${k} must not be undefined`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('commitments: path containment, schema bounds, empty submit, reserved scope', () => {
  const root = mkdtempSync(join(tmpdir(), 'rel-ledger-test-'));
  try {
    writeFileSync(join(root, 'a.txt'), 'x');
    const ledger = new SessionLedger({ id: 's2', workspaceRoot: root });
    assert.throws(() => ledger.bind([{ kind: 'file_exists', path: '../escape.txt' }]), /REL_PATH_ESCAPES_WORKSPACE/);
    assert.throws(() => ledger.bind([{ kind: 'file_exists', path: 'C:\\abs.txt' }]), /REL_PATH_MUST_BE_RELATIVE/);
    assert.throws(() => ledger.bind([{ kind: 'file_exists', path: 'a.txt', scope: ['rel_verify'] }]), /REL_SCOPE_CANNOT_GATE_CONTROL_TOOL/);
    assert.throws(() => ledger.bind([{ kind: 'file_contains', path: 'a.txt' }]), /REL_FIELDS_REQUIRED/);
    assert.equal(ledger.submit().code, 'REL_NO_COMMITMENTS');
    assert.equal(checkCondition(root, { kind: 'file_exists', path: 'missing.txt' }).ok, false);
    assert.equal(checkCondition(root, { kind: 'file_exists', path: 'a.txt' }).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('metric_min commitment reads the current REL counters and gates submission', () => {
  const root = mkdtempSync(join(tmpdir(), 'rel-ledger-test-'));
  try {
    let calls = 0;
    const ledger = new SessionLedger({
      id: 's-metric', workspaceRoot: root,
      getMetrics: () => ({ rel: { metricsCalls: calls } }),
    });
    const bound = ledger.bind([{ kind: 'metric_min', metric: 'metricsCalls', min: 1, scope: ['rel_submit'] }]);
    assert.equal(bound.ok, true);
    assert.equal(bound.bound[0].metric, 'metricsCalls');
    assert.equal(ledger.verify().ok, false);
    calls = 1;
    const verified = ledger.verify();
    assert.equal(verified.ok, true);
    assert.equal(ledger.guard('rel_submit'), null);
    const submitted = ledger.submit();
    assert.equal(submitted.ok, true);
    assert.equal(ledger.commitments[0].status, 'verified');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ledger save leaves no temp files and survives repeated atomic replaces', () => {
  const root = mkdtempSync(join(tmpdir(), 'rel-ledger-tmp-'));
  try {
    writeFileSync(join(root, 'a.txt'), 'x');
    const file = join(root, 'ledger.json');
    const ledger = new SessionLedger({ id: 's-tmp', workspaceRoot: root, filePath: file });
    ledger.bind([{ kind: 'file_exists', path: 'a.txt' }]);
    for (let i = 0; i < 20; i++) ledger.save();
    assert.deepEqual(readdirSync(root).filter((n) => n.endsWith('.tmp')), []);
    assert.equal(new SessionLedger({ id: 's-tmp', workspaceRoot: root, filePath: file }).loadedFromDisk, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
