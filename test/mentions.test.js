import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, Collection, Guild, TextChannel, PermissionFlagsBits as P } from 'discord.js';
import { visibleRoleIds } from '../src/policy.js';
import { TicketService } from '../src/tickets.js';

const ids = { guild: '100000000000000001', staff: '100000000000000002',
  admin: '100000000000000003', hidden: '100000000000000004',
  denied: '100000000000000005', channel: '100000000000000009' };

test('role mentions use Discord effective permissions including admin and explicit denial', () => {
  const client = new Client({ intents: [] });
  const guild = new Guild(client, { id: ids.guild, roles: [
    { id: ids.guild, name: '@everyone', permissions: String(P.ViewChannel) },
    { id: ids.staff, name: 'staff', permissions: '0' },
    { id: ids.admin, name: 'admin', permissions: String(P.Administrator) },
    { id: ids.hidden, name: 'hidden', permissions: '0' },
    { id: ids.denied, name: 'denied', permissions: String(P.ViewChannel) },
  ] });
  const channel = new TextChannel(guild, { id: ids.channel, type: 0, permission_overwrites: [
    { id: ids.guild, type: 0, allow: '0', deny: String(P.ViewChannel) },
    { id: ids.staff, type: 0, allow: String(P.ViewChannel), deny: '0' },
    { id: ids.denied, type: 0, allow: '0', deny: String(P.ViewChannel) },
    // Administrator bypasses channel denies, so this role must still be tagged.
    { id: ids.admin, type: 0, allow: '0', deny: String(P.ViewChannel) },
  ] }, client);
  assert.deepEqual(visibleRoleIds(channel), [ids.staff, ids.admin]);
  client.destroy();
});

function greetingFixture(roleIds, existing = false) {
  const sent = [];
  let fetches = 0;
  const guild = { id: ids.guild, client: { user: { id: 'bot' } }, roles: {
    cache: new Collection(roleIds.map(id => [id, { id }])),
    async fetch() { fetches++; },
  } };
  const messages = new Collection();
  if (existing) messages.set('message', { author: { id: 'bot' }, components: [
    { components: [{ customId: 'ticket:close' }] },
  ] });
  const channel = { guild, permissionsFor: () => ({ has: () => true }),
    messages: { async fetch() { return messages; } },
    async send(payload) { sent.push(payload); },
  };
  const ticket = { ownerId: '200000000000000001', typeName: 'สินค้า A', number: 1 };
  const service = new TicketService({}, guild);
  return { sent, ticket, channel, service, fetches: () => fetches };
}

test('new ticket mentions owner and all visible roles with an explicit allowlist', async () => {
  const roles = [ids.staff, ids.admin];
  const f = greetingFixture(roles);
  await f.service.ensureWelcome(f.ticket, f.channel);
  assert.equal(f.fetches(), 1);
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].content, `<@${f.ticket.ownerId}> <@&${ids.staff}> <@&${ids.admin}>`);
  assert.deepEqual(f.sent[0].allowedMentions,
    { parse: [], users: [f.ticket.ownerId], roles, repliedUser: false });
});

test('large role lists are split within Discord limits and no role is omitted', async () => {
  const roles = Array.from({ length: 250 }, (_, i) => String(3000000000000000000n + BigInt(i)));
  const f = greetingFixture(roles);
  await f.service.ensureWelcome(f.ticket, f.channel);
  assert.equal(f.sent.length, 4);
  assert.deepEqual(f.sent.flatMap(m => m.allowedMentions.roles), roles);
  for (const message of f.sent) {
    assert.ok(message.content.length <= 2000);
    assert.ok(message.allowedMentions.roles.length <= 100);
    assert.deepEqual(message.allowedMentions.parse, []);
  }
  assert.equal(f.sent.filter(m => m.content.includes(`<@${f.ticket.ownerId}>`)).length, 1);
});

test('restart reconciliation does not ping roles again for an existing welcome', async () => {
  const f = greetingFixture([ids.staff], true);
  await f.service.ensureWelcome(f.ticket, f.channel);
  assert.equal(f.sent.length, 0);
  assert.equal(f.fetches(), 0);
});
