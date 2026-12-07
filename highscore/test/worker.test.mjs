// Workern ska skicka vidare course till GitHub (repository_dispatch). Ingen riktig GitHub/Cloudflare:
// fetch byts mot en attrapp som bara spelar in anropet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/src/index.mjs';

const env = { GH_TOKEN: 'falsk-token', REPO: 'test/test', BRANCH: 'highscores', ALLOWED_ORIGINS: 'https://exempel.test' };
const entry = { id: 'workertest01', name: 'TESTARE', diff: 'hard', reason: 'done', score: 3000, right: 41, wrong: 9, coins: 2, time: 1500, best: 6 };

async function post(body) {
  const calls = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response(null, { status: 204 }); };
  try {
    const r = await worker.fetch(new Request('https://w.test/scores', { method: 'POST', headers: { Origin: 'https://exempel.test', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, {});
    return { status: r.status, json: await r.json(), calls };
  } finally { globalThis.fetch = real; }
}

test('workern skickar course=krypto vidare', async () => {
  const r = await post({ ...entry, course: 'krypto' });
  assert.equal(r.status, 202);
  assert.equal(r.calls.length, 1);
  assert.match(r.calls[0].url, /\/repos\/test\/test\/dispatches$/);
  assert.equal(r.calls[0].body.client_payload.entry.course, 'krypto');
});
test('workern: utan course (gammal klient) blir natverk', async () => {
  const r = await post(entry);
  assert.equal(r.status, 202);
  assert.equal(r.calls[0].body.client_payload.entry.course, 'natverk');
});
test('workern stoppar okänd kurs utan att anropa GitHub', async () => {
  const r = await post({ ...entry, course: 'matte' });
  assert.equal(r.status, 400); assert.equal(r.json.error, 'okänd kurs'); assert.equal(r.calls.length, 0);
});
