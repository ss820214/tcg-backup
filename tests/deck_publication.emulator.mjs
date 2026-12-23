// Integration test, localhost only. Use an isolated Firestore emulator with
// the repo's decks rules. Emulate the Web SDK surface for server queries.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import * as policy from '../public/deck_publication.js';
const projectId = 'demo-deck-test';
const endpoint = 'http://127.0.0.1:8388/v1/';
const root = endpoint + 'projects/' + projectId + '/databases/(default)/documents';
const db = { app: { options: { projectId } } };
const source = (await readFile(new URL('../public/deck_write.js', import.meta.url), 'utf8'))
  .replace(/import [^;]+;/g, '')
  .replace('export async function writeDeck', 'async function writeDeck');
const json64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
const prefix = randomUUID();
function client(who) {
  const uid = prefix + who;
  const now = Math.floor(Date.now() / 1000);
  const token =
    json64({ alg: 'none', typ: 'JWT' }) +
    '.' +
    json64({
      sub: uid,
      user_id: uid,
      iat: now,
      exp: now + 3600,
      auth_time: now,
      aud: projectId,
      iss: 'https://securetoken.google.com/' + projectId,
      firebase: { sign_in_provider: 'anonymous' },
    }) +
    '.';
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const user = { uid, getIdToken: async () => token };
  const sdk = {
    ...policy,
    ensureSignedIn: async () => user,
    collection: () => ({}),
    doc: () => ({ id: randomUUID() }),
    query: (_, q) => q,
    where: (...args) => args,
    fetch: (url, init) => {
      assert.ok(url.startsWith('https://firestore.googleapis.com/v1/'));
      return fetch(endpoint + url.split('/v1/')[1], init);
    },
    getDocsFromServer: async (filter) => {
      assert.deepEqual(filter, ['visibility', '==', 'public']);
      const res = await fetch(root + ':runQuery', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'decks' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'visibility' },
                op: 'EQUAL',
                value: { stringValue: 'public' },
              },
            },
          },
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const docs = (await res.json())
        .filter((r) => r.document)
        .map(({ document: d }) => ({
          id: d.name.split('/').pop(),
          data: () =>
            Object.fromEntries(
              Object.entries(d.fields).map(([k, v]) => [
                k,
                v.mapValue ? { a: 1 } : v.integerValue ? Number(v.integerValue) : v.stringValue,
              ]),
            ),
        }));
      return { docs };
    },
  };
  const write = Function(...Object.keys(sdk), source + '\nreturn writeDeck;')(...Object.values(sdk));
  const patch = (id, title, visibility = 'public') =>
    write(db, id, { title: prefix + title, visibility });
  return {
    uid,
    patch,
    remove: (id) => write(db, id, null),
    add: (title) =>
      write(db, '', {
        ownerUid: uid,
        deck: { a: 1 },
        docType: 'deck',
        visibility: 'public',
        title: prefix + title,
      }),
  };
}
const a = client('A'),
  b = client('B');
const races = async (ops) => {
  const results = await Promise.allSettled(ops);
  assert.equal(
    results.filter((r) => r.status === 'fulfilled').length,
    1,
    JSON.stringify(results.map((r) => r.reason?.message)),
  );
  return results.findIndex((r) => r.status === 'fulfilled');
};
const winner = await races([a.add('Name'), b.add('Ｎ Ａ Ｍ Ｅ')]);
const [p, q] = winner === 0 ? [b, a] : [a, b];
const first = await p.add('First');
await p.add('Second');
await races([p.add('Third'), p.add('Fourth')]);
await assert.rejects(p.add('Fifth'), /3件/);
await p.patch(first.id, 'First');
await p.patch(first.id, 'Changed');
await assert.rejects(q.patch(first.id, 'Other'));
await assert.rejects(q.add('Changed'), /同じ名前/);
const reused = await q.add('First');
await p.patch(first.id, 'Changed', 'unlisted');
await q.add('Changed');
await q.remove(reused.id);
await p.patch(first.id, 'First');
await p.remove(first.id);
await q.add('First');
console.log('PASS concurrent name and last slot, quota, edit, rename, owner, unlist, delete and reuse');
