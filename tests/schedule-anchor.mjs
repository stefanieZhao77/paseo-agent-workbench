import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { localMinute, parseLocalMinute } from '../shared/schedule-anchor.ts';

const fixtures = {
  'America/Los_Angeles'() {
    const first = Date.parse('2027-11-07T08:30:00Z');
    const second = Date.parse('2027-11-07T09:30:00Z');
    assert.equal(localMinute(first), '2027-11-07T01:30');
    assert.equal(localMinute(second), '2027-11-07T01:30');
    assert.equal(parseLocalMinute(localMinute(second)), first,
      'new ambiguous local times keep the native earlier-occurrence policy');
    assert.equal(parseLocalMinute(localMinute(second), second), second,
      'resaving an existing late occurrence must preserve its instant');
    assert.equal(parseLocalMinute(localMinute(first), first), first);
    assert.equal(parseLocalMinute('2027-11-07T02:00', second),
      Date.parse('2027-11-07T10:00:00Z'), 'intentional wall-time changes still resolve normally');
    assert.ok(Number.isNaN(parseLocalMinute('2027-03-14T02:30', second)),
      'spring forward gap remains invalid');
  },
  'Europe/Berlin'() {
    const second = Date.parse('2027-10-31T01:30:00Z');
    assert.equal(localMinute(second), '2027-10-31T02:30');
    assert.equal(parseLocalMinute(localMinute(second), second), second);
    assert.ok(Number.isNaN(parseLocalMinute('2027-03-28T02:30', second)));
  },
  'Asia/Shanghai'() {
    const instant = Date.parse('2027-11-07T09:30:00Z');
    assert.equal(localMinute(instant), '2027-11-07T17:30');
    assert.equal(parseLocalMinute(localMinute(instant), instant), instant);
    assert.equal(parseLocalMinute('2027-11-07T18:00', instant),
      Date.parse('2027-11-07T10:00:00Z'));
    assert.ok(Number.isNaN(parseLocalMinute('2027-02-30T18:00', instant)));
  },
};
if (process.argv[2] === '--probe') {
  fixtures[process.env.TZ]();
} else {
  for (const TZ of Object.keys(fixtures)) {
    execFileSync(process.execPath, [process.argv[1], '--probe'], {
      env: {...process.env, TZ},
      stdio: 'inherit',
    });
  }
  console.log('Schedule edit preserves the stored instant; timezone follows the host and gaps are rejected.');
}
