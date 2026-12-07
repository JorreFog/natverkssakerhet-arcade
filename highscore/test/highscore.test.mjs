// Tester för highscore-kontrollen och add-score.mjs. Kör:  node --test highscore/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate, keepBest, courseOf, KEEP_PER_DIFF } from '../validate.mjs';

const ADD = join(dirname(fileURLToPath(import.meta.url)), '..', 'add-score.mjs');
let n = 0;
const ok = (o = {}) => ({ id: 'testid' + String(++n).padStart(4, '0'), name: 'TESTARE', diff: 'hard', reason: 'done', score: 3000, right: 41, wrong: 9, coins: 2, time: 1500, best: 6, ...o });

test('saknat course blir natverk (gamla klienter)', () => {
  const v = validate(ok());
  assert.equal(v.ok, true);
  assert.equal(v.entry.course, 'natverk');
});
test('krypto och natverk godkänns och följer med', () => {
  assert.equal(validate(ok({ course: 'krypto' })).entry.course, 'krypto');
  assert.equal(validate(ok({ course: 'natverk' })).entry.course, 'natverk');
});
test('okänd eller fel typ av kurs stoppas', () => {
  for (const course of ['matte', '', 'KRYPTO', 1, null, ['krypto'], { a: 1 }]) {
    const v = validate(ok({ course }));
    if (course === null) { assert.equal(v.ok, true, 'null = saknas = natverk'); continue; }
    assert.deepEqual([v.ok, v.error], [false, 'okänd kurs'], JSON.stringify(course));
  }
});
test('övriga regler gäller fortfarande', () => {
  assert.equal(validate(ok({ course: 'krypto', right: 51 })).ok, false);
  assert.equal(validate(ok({ course: 'krypto', diff: 'superhard' })).ok, false);
});
test('keepBest räknar per kurs + nivå, gamla poster utan course = natverk', () => {
  const list = [];
  for (let i = 0; i < 5; i++) list.push({ id: 'o' + i, diff: 'hard', score: 1000 + i * 10, right: 10, time: 100, ts: i });   // gamla, utan course
  for (let i = 0; i < 5; i++) list.push({ id: 'k' + i, course: 'krypto', diff: 'hard', score: 5000 + i * 10, right: 30, time: 100, ts: i });
  const kept = keepBest(list, 3);
  assert.equal(kept.filter(s => courseOf(s) === 'natverk').length, 3, 'krypto får inte tränga undan natverk');
  assert.equal(kept.filter(s => s.course === 'krypto').length, 3);
  assert.ok(kept.filter(s => !('course' in s)).length === 3, 'gamla poster skrivs inte om');
  assert.deepEqual(kept.filter(s => courseOf(s) === 'natverk').map(s => s.id), ['o4', 'o3', 'o2']);
});

function runAdd(file, entry) {
  return spawnSync(process.execPath, [ADD, file], { env: { ...process.env, ENTRY: JSON.stringify(entry) }, encoding: 'utf8' });
}
test('add-score.mjs: lägger till med course, behåller gamla poster, håller per kurs + nivå', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hs-test-'));
  try {
    const file = join(dir, 'scores.json');
    // en gammal lista som den ser ut på grenen highscores i dag: inget course-fält
    const old = Array.from({ length: KEEP_PER_DIFF }, (_, i) => ({ id: 'old' + String(i).padStart(5, '0'), name: 'GAMMAL', diff: 'hard', reason: 'done', score: 4000 - i * 10, right: 40, wrong: 10, coins: 0, time: 2000, best: 5, date: '2026-11-11', ts: i }));
    writeFileSync(file, JSON.stringify(old));
    let r = runAdd(file, ok({ course: 'krypto', score: 100, right: 2, wrong: 10, reason: 'out', best: 2 }));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /krypto hard/);
    let list = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(list.length, KEEP_PER_DIFF + 1, 'krypto-posten trängs inte undan av 100 natverk-poster');
    assert.equal(list.find(s => s.course === 'krypto').score, 100);
    assert.equal(list.filter(s => !('course' in s)).length, KEEP_PER_DIFF, 'gamla poster orörda');
    // en ny natverk-post med låg poäng trängs ut (natverk/hard är full)
    r = runAdd(file, ok({ course: 'natverk', score: 100, right: 2, wrong: 10, reason: 'out', best: 2 }));
    assert.equal(r.status, 0, r.stderr);
    list = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(list.length, KEEP_PER_DIFF + 1);
    // en gammal klient utan course hamnar i natverk
    r = runAdd(file, ok({ score: 7000, right: 50, wrong: 0, best: 50, time: 3000 }));
    assert.equal(r.status, 0, r.stderr);
    list = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(list[0].course, 'natverk'); assert.equal(list[0].score, 7000);
    // ogiltig kurs stoppas med kod 1, listan orörd
    const before = readFileSync(file, 'utf8');
    r = runAdd(file, ok({ course: 'matte' }));
    assert.equal(r.status, 1); assert.match(r.stderr, /okänd kurs/);
    assert.equal(readFileSync(file, 'utf8'), before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
