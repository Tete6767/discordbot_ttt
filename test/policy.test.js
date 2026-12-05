import test from 'node:test';
import assert from 'node:assert/strict';
import { Collection, OverwriteType, PermissionsBitField, PermissionFlagsBits as P } from 'discord.js';
import { canClose, ticketName, ticketOverwrites, tokenFromTopic, topicFor, validateType } from '../src/policy.js';

const overwrite = (id, allow = [], deny = [], type = OverwriteType.Role) => ({
  id, type, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny),
});
const category = (...extra) => ({ guild: { id: 'guild' }, permissionOverwrites: {
  cache: new Collection([overwrite('guild', [], [P.ViewChannel]), ...extra].map(p => [p.id, p])),
} });

test('ticket names use independent sequence values and expand after 999', () => {
  assert.equal(ticketName('product-a', 1), 'product-a-001');
  assert.equal(ticketName('product-b', 1), 'product-b-001');
  assert.equal(ticketName('product-a', 1000), 'product-a-1000');
});

test('type identifiers reject ambiguous or unsafe channel-name input', () => {
  for (const slug of ['', 'UPPER', '-leading', 'two words', 'a/b', 'a'.repeat(31), 'สินค้า']) {
    assert.throws(() => validateType(slug, 'ประเภท A'));
  }
  assert.throws(() => validateType('valid', '   '));
  assert.throws(() => validateType('valid', 'x'.repeat(81)));
  assert.doesNotThrow(() => validateType('product-a', 'สินค้า A'));
});

test('overwrites preserve category roles and members, and grant owner only ViewChannel', () => {
  const staff = overwrite('staff', [P.ViewChannel, P.SendMessages], [P.ManageMessages]);
  const unrelated = overwrite('other-member', [P.AttachFiles], [P.SendMessages], OverwriteType.Member);
  const input = category(staff, unrelated);
  const result = ticketOverwrites(input, 'owner', 'bot');
  assert.deepEqual(result.find(p => p.id === 'staff'), {
    id: 'staff', type: staff.type, allow: staff.allow.bitfield, deny: staff.deny.bitfield,
  });
  assert.deepEqual(result.find(p => p.id === 'other-member'), {
    id: unrelated.id, type: unrelated.type, allow: unrelated.allow.bitfield, deny: unrelated.deny.bitfield,
  });
  assert.deepEqual(result.find(p => p.id === 'owner'), {
    id: 'owner', type: OverwriteType.Member, allow: P.ViewChannel, deny: 0n,
  });
  const bot = result.find(p => p.id === 'bot');
  assert.ok((bot.allow & P.ViewChannel) !== 0n);
  assert.ok((bot.allow & P.SendMessages) !== 0n);
  assert.ok((bot.allow & P.ManageChannels) !== 0n);
  assert.ok((bot.allow & P.ManageRoles) !== 0n);
  assert.equal(input.permissionOverwrites.cache.size, 3, 'must not mutate category');
});

test('existing owner overwrite keeps other allows/denies while clearing ViewChannel deny', () => {
  const input = category(overwrite('owner', [P.AttachFiles], [P.ViewChannel, P.SendMessages], OverwriteType.Member));
  const before = input.permissionOverwrites.cache.get('owner');
  const owner = ticketOverwrites(input, 'owner', 'bot').find(p => p.id === 'owner');
  assert.equal(owner.allow, P.AttachFiles | P.ViewChannel);
  assert.equal(owner.deny, P.SendMessages);
  assert.equal(before.deny.bitfield, P.ViewChannel | P.SendMessages, 'source overwrite stays unchanged');
});

test('private tickets require an explicit @everyone ViewChannel deny', () => {
  const input = category();
  input.permissionOverwrites.cache.clear();
  assert.throws(() => ticketOverwrites(input, 'owner', 'bot'), /@everyone/);
  input.permissionOverwrites.cache.set('guild', overwrite('guild'));
  assert.throws(() => ticketOverwrites(input, 'owner', 'bot'), /@everyone/);
  input.permissionOverwrites.cache.set('guild', overwrite('guild', [P.ViewChannel], [P.ViewChannel]));
  assert.throws(() => ticketOverwrites(input, 'owner', 'bot'), /@everyone/);
});

test('only configured closing roles can close; ownership or Administrator alone grants no permission', () => {
  const member = (roles, admin = false) => ({
    permissions: new PermissionsBitField(admin ? [P.Administrator] : []),
    roles: { cache: new Collection(roles.map(id => [id, { id }])) },
  });
  assert.equal(canClose(member(['staff']), ['staff']), true);
  assert.equal(canClose(member([], true), ['staff']), false);
  assert.equal(canClose(member(['staff'], true), ['staff']), true);
  assert.equal(canClose(member(['owner']), ['staff']), false);
  assert.equal(canClose(member([]), []), false);
});

test('recovery marker round-trips and ignores ordinary channel topics', () => {
  const ticket = { token: '11111111-2222-4333-8444-555555555555', ownerId: 'owner', typeSlug: 'product-a', number: 7 };
  assert.equal(tokenFromTopic(topicFor(ticket)), ticket.token);
  assert.equal(tokenFromTopic(null), null);
  assert.equal(tokenFromTopic('a normal topic'), null);
  assert.equal(tokenFromTopic('prefix ' + topicFor(ticket)), null);
});
