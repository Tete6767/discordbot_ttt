import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.js';

// Shared unique _id collections model two processes using the same database.
function memoryDb() {
  const collections = new Map();
  return { collection(name) {
    if (!collections.has(name)) {
      const rows = new Map();
      collections.set(name, { rows,
        async insertOne(doc) {
          if (rows.has(doc._id)) throw Object.assign(new Error('duplicate _id'), { code: 11000 });
          rows.set(doc._id, structuredClone(doc));
        },
        async updateOne(filter, update, options = {}) {
          const existing = rows.get(filter._id);
          if (!existing && options.upsert) rows.set(filter._id, { _id: filter._id, ...structuredClone(update.$setOnInsert) });
          const doc = rows.get(filter._id);
          const matches = Boolean(doc) && (!filter.token || filter.token === doc.token)
            && !(filter.status?.$nin ?? []).includes(doc.status);
          if (matches) Object.assign(doc, structuredClone(update.$set ?? {}));
          return { matchedCount: matches ? 1 : 0 };
        },
        async deleteOne(filter) {
          const doc = rows.get(filter._id);
          if (doc && (!filter.token || filter.token === doc.token)) rows.delete(filter._id);
        },
        async findOneAndUpdate(filter, update) {
          const doc = rows.get(filter._id);
          doc.value += update.$inc.value;
          return structuredClone(doc);
        },
      });
    }
    return collections.get(name);
  } };
}

const details = (extra = {}) => ({ guildId: 'g', ownerId: 'u', username: 'tester', typeSlug: 'a',
  typeName: 'ประเภท A', consentText: 'accepted rules', acceptedAt: new Date(), ...extra });

test('parallel reservations across processes and types enforce exactly five slots per owner', async () => {
  const db = memoryDb();
  const stores = [new Store(db), new Store(db)];
  const results = await Promise.allSettled(Array.from({ length: 30 }, (_, i) =>
    stores[i % 2].reserve(details({ typeSlug: i % 2 ? 'a' : 'b' }))));
  const successful = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  assert.equal(successful.length, 5);
  assert.equal(new Set(successful.map(t => t._id)).size, 5);
  assert.equal(new Set(successful.map(t => t.token)).size, 5);
  assert.equal(db.collection('tickets').rows.size, 5);
  for (const rejected of results.filter(r => r.status === 'rejected')) assert.match(rejected.reason.message, /5/);
  await assert.doesNotReject(stores[0].reserve(details({ ownerId: 'someone-else' })));
});

test('closing frees one slot; a delayed release cannot delete the replacement ticket', async () => {
  const db = memoryDb();
  const store = new Store(db);
  const tickets = await Promise.all(Array.from({ length: 5 }, () => store.reserve(details())));
  await store.release(tickets[0], 'closed', 'staff');
  const replacement = await store.reserve(details({ typeSlug: 'b' }));
  assert.equal(replacement._id, tickets[0]._id);
  assert.notEqual(replacement.token, tickets[0].token);
  await store.release(tickets[0], 'closed', 'staff');
  assert.equal(db.collection('tickets').rows.get(replacement._id).token, replacement.token);
  await assert.rejects(store.reserve(details()), /5/);
});

test('database failures are propagated rather than misreported as ticket quota', async () => {
  const db = memoryDb();
  const outage = new Error('database unavailable');
  db.collection('tickets').insertOne = async () => { throw outage; };
  await assert.rejects(new Store(db).reserve(details()), error => error === outage);
});

test('audit failure retains the slot for recovery instead of silently freeing it', async () => {
  const db = memoryDb();
  const store = new Store(db);
  const ticket = await store.reserve(details());
  db.collection('audit_logs').updateOne = async () => { throw new Error('audit unavailable'); };
  await assert.rejects(store.release(ticket, 'closed'), /audit unavailable/);
  assert.equal(db.collection('tickets').rows.has(ticket._id), true);
});

test('number allocation is independent by type and does not reset when a ticket closes', async () => {
  const db = memoryDb();
  const store = new Store(db);
  const numbers = await Promise.all(Array.from({ length: 20 }, () => store.nextNumber('g', 'a')));
  assert.deepEqual([...numbers].sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(await store.nextNumber('g', 'b'), 1);
  const ticket = await store.reserve(details());
  await store.release(ticket, 'closed');
  assert.equal(await new Store(db).nextNumber('g', 'a'), 21);
});

test('a stale finalization cannot reopen a closed ticket whose reservation was removed', async () => {
  const db = memoryDb();
  const store = new Store(db);
  const ticket = await store.reserve(details());
  await store.setNumber(ticket, 1);
  await store.recordConsent(ticket);
  await store.release(ticket, 'closed', 'staff');
  assert.equal(await store.markOpen(ticket, 'old-channel'), false);
  assert.equal(db.collection('audit_logs').rows.get(ticket.token).status, 'closed');
  assert.equal(db.collection('tickets').rows.has(ticket._id), false);
});

test('terminal audit status cannot be overwritten by a delayed finalization', async () => {
  for (const status of ['closed', 'deleted', 'failed']) {
    const db = memoryDb();
    const store = new Store(db);
    const ticket = await store.reserve(details());
    await store.recordConsent(ticket);
    db.collection('audit_logs').rows.get(ticket.token).status = status;
    assert.equal(await store.markOpen(ticket, 'channel'), false);
    assert.equal(db.collection('audit_logs').rows.get(ticket.token).status, status);
  }
});

test('stale finalization cannot overwrite a new reservation reusing the same slot', async () => {
  const db = memoryDb();
  const store = new Store(db);
  const old = await store.reserve(details());
  await store.recordConsent(old);
  await store.release(old, 'closed', 'staff');
  const current = await store.reserve(details());
  assert.equal(current._id, old._id);
  assert.equal(await store.markOpen(old, 'old-channel'), false);
  const row = db.collection('tickets').rows.get(current._id);
  assert.equal(row.token, current.token);
  assert.equal(row.state, 'creating');
  assert.equal(row.channelId, null);
});
