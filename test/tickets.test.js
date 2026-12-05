import test from 'node:test';
import assert from 'node:assert/strict';
import { Collection, PermissionsBitField, PermissionFlagsBits as P, OverwriteType } from 'discord.js';
import { TicketService, safeError } from '../src/tickets.js';

function fixture() {
  const calls = [];
  const channel = { id: 'channel' };
  const category = { id: 'category', guild: { id: 'guild' }, permissionOverwrites: {
    cache: new Collection([['guild', { id: 'guild', type: OverwriteType.Role,
      allow: new PermissionsBitField(), deny: new PermissionsBitField([P.ViewChannel]) }]]),
  } };
  const ticket = { _id: 'slot', token: '11111111-2222-4333-8444-555555555555',
    guildId: 'guild', ownerId: 'user', typeSlug: 'a', typeName: 'A',
    consentText: 'rules', acceptedAt: new Date(), createdAt: new Date() };
  const store = {
    async reserve() { calls.push('reserve'); return ticket; },
    async nextNumber() { calls.push('number'); return 1; },
    async setNumber(t, number) { calls.push('setNumber'); t.number = number; },
    async recordConsent() { calls.push('consent'); },
    async markOpen() { calls.push('open'); },
    async release() { calls.push('release'); },
  };
  const guild = { id: 'guild', client: { user: { id: 'bot' } }, channels: {
    async create() { calls.push('create'); return channel; },
  } };
  const service = new TicketService(store, guild);
  service.preflight = async () => category;
  service.ensureWelcome = async () => { calls.push('welcome'); };
  service.ensureLog = async () => { calls.push('log'); };
  const create = () => service.create({ id: 'user', username: 'tester' }, { slug: 'a', name: 'A' },
    { consentText: 'rules' }, new Date());
  return { calls, channel, store, guild, service, create };
}

test('creation records consent before contacting Discord, then finalizes channel and log', async () => {
  const f = fixture();
  assert.equal(await f.create(), f.channel);
  assert.deepEqual(f.calls, ['reserve', 'number', 'setNumber', 'consent', 'create', 'open', 'welcome', 'log']);
});

test('preflight failure does not reserve quota or consume a sequence number', async () => {
  const f = fixture();
  f.service.preflight = async () => { throw new Error('invalid configuration'); };
  await assert.rejects(f.create(), /invalid configuration/);
  assert.deepEqual(f.calls, []);
});

test('consent persistence failure prevents channel creation and releases reserved slot', async () => {
  const f = fixture();
  f.store.recordConsent = async () => { throw new Error('database down'); };
  await assert.rejects(f.create(), /database down/);
  assert.equal(f.calls.includes('create'), false);
  assert.equal(f.calls.at(-1), 'release');
});

test('definitive Discord rejection frees quota', async () => {
  const f = fixture();
  f.guild.channels.create = async () => { throw Object.assign(new Error('forbidden'), { status: 403 }); };
  await assert.rejects(f.create(), /forbidden/);
  assert.equal(f.calls.at(-1), 'release');
});

for (const [label, error] of [
  ['network timeout', new Error('timed out')],
  ['Discord server failure', Object.assign(new Error('server failure'), { status: 503 })],
  ['rate limit', Object.assign(new Error('rate limited'), { status: 429 })],
]) {
  test(`${label} retains reservation because Discord might have created the channel`, async () => {
    const f = fixture();
    f.guild.channels.create = async () => { throw error; };
    await assert.rejects(f.create(), e => e === error);
    assert.equal(f.calls.includes('release'), false);
  });
}

test('finalization failure returns the existing channel and keeps reservation for recovery', async t => {
  t.mock.method(console, 'error', () => {});
  const f = fixture();
  f.store.markOpen = async () => { throw new Error('database unavailable after channel creation'); };
  assert.equal(await f.create(), f.channel);
  assert.equal(f.calls.includes('release'), false);
});

test('safe logging excludes request body, credentials, and exception messages', () => {
  const error = Object.assign(new Error('mongodb://user:secret@host'), {
    name: 'MongoServerError', code: 123, status: 500, requestBody: { token: 'secret' },
  });
  assert.deepEqual(safeError(error), { name: 'MongoServerError', code: 123, status: 500 });
  assert.equal(JSON.stringify(safeError(error)).includes('secret'), false);
});

function recoveryFixture({ state = 'creating', channelId = null, ageMs = 0, audit = null } = {}) {
  const calls = [];
  const ticket = { _id: 'slot', token: '11111111-2222-4333-8444-555555555555', guildId: 'guild',
    ownerId: 'user', typeSlug: 'a', number: 1, state, channelId,
    createdAt: new Date(Date.now() - ageMs) };
  const channels = new Collection();
  const store = {
    async allTickets() { calls.push('snapshot'); return [ticket]; },
    async settings() { return {}; },
    async audit() { return audit; },
    async markOpen(t, id) { calls.push('open'); t.channelId = id; t.state = 'open'; return true; },
    async release(t, status) { calls.push(`release:${status}`); },
  };
  const guild = { id: 'guild', channels: {
    async fetch(id) {
      calls.push(id ? 'fetchOne' : 'fetchAll');
      return id ? null : channels;
    },
  } };
  const service = new TicketService(store, guild);
  service.ensureWelcome = async () => { calls.push('welcome'); };
  service.ensureLog = async () => { calls.push('log'); };
  return { ticket, calls, channels, store, guild, service };
}

test('recovery reconnects a channel created before its MongoDB finalization', async () => {
  const f = recoveryFixture();
  f.channels.set('channel', { id: 'channel', topic: `ttt-ticket:${f.ticket.token} | owner:user` });
  await f.service.reconcile();
  assert.equal(f.ticket.channelId, 'channel');
  assert.deepEqual(f.calls, ['snapshot', 'fetchAll', 'open', 'welcome', 'log']);
});

test('recovery repairs audit after ticket row was already marked open', async () => {
  const f = recoveryFixture({ state: 'open', channelId: 'channel', audit: { status: 'creating' } });
  f.channels.set('channel', { id: 'channel' });
  await f.service.reconcile();
  assert.equal(f.calls.includes('open'), true);
  assert.equal(f.calls.includes('log'), true);
});

test('new ambiguous creation keeps its slot; old abandoned creation eventually frees it', async () => {
  const recent = recoveryFixture({ ageMs: 1000 });
  await recent.service.reconcile();
  assert.equal(recent.calls.some(c => c.startsWith('release:')), false);
  const stale = recoveryFixture({ ageMs: 11 * 60_000 });
  await stale.service.reconcile();
  assert.equal(stale.calls.includes('release:failed'), true);
});

test('recovery skips a locally in-flight creation even when its old snapshot appears stale', async () => {
  const f = recoveryFixture({ ageMs: 11 * 60_000 });
  f.service.inFlight.add(f.ticket.token);
  await f.service.reconcile();
  assert.equal(f.calls.some(c => c.startsWith('release:')), false);
});

test('a missing open channel frees its slot only after a definitive Discord lookup', async () => {
  const f = recoveryFixture({ state: 'open', channelId: 'gone' });
  await f.service.reconcile();
  assert.deepEqual(f.calls, ['snapshot', 'fetchAll', 'fetchOne', 'release:deleted']);
});

test('temporary Discord lookup failure never frees an open ticket slot', async t => {
  t.mock.method(console, 'error', () => {});
  const f = recoveryFixture({ state: 'open', channelId: 'channel' });
  f.guild.channels.fetch = async id => {
    if (id) throw new Error('temporary network failure');
    return f.channels;
  };
  await f.service.reconcile();
  assert.equal(f.calls.some(c => c.startsWith('release:')), false);
});
