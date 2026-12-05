import test from 'node:test';
import assert from 'node:assert/strict';
import { auditEmbed, configPanel, consentModal, consentPanel, draftPanel, publishedPanel,
  typeModal, welcome } from '../src/ui.js';

const token = '11111111-2222-4333-8444-555555555555';
const types = Array.from({ length: 25 }, (_, i) => ({
  slug: `product-${i}`, name: 'ก'.repeat(80), description: 'ข'.repeat(100),
  categoryId: String(1000000000000000000n + BigInt(i)),
}));
const settings = { types, consentText: 'ค'.repeat(3500), logChannelId: '123456789012345678',
  closeRoleIds: Array.from({ length: 25 }, (_, i) => String(2000000000000000000n + BigInt(i))) };

// Serialization invokes discord.js's actual builder validation rather than
// merely inspecting internal data that Discord would later reject.
function serializeMessage(payload) {
  const result = { ...payload,
    embeds: payload.embeds?.map(embed => embed.toJSON()),
    components: payload.components?.map(component => component.toJSON()),
  };
  assert.ok((result.components?.length ?? 0) <= 5);
  return result;
}

test('maximum-size admin panel serializes within Discord component/embed limits', () => {
  const payload = serializeMessage(configPanel(settings));
  assert.equal(payload.components[0].components[0].options.length, 25);
  assert.equal(payload.components.at(-1).components[0].default_values.length, 25);
  for (const field of payload.embeds[0].fields) assert.ok(field.value.length <= 1024);
});

test('empty admin configuration serializes before any setup exists', () => {
  assert.doesNotThrow(() => serializeMessage(configPanel({ types: [], consentText: 'rules',
    logChannelId: null, closeRoleIds: [] })));
});

test('new/edit type modals and consent modal serialize with maximum input lengths', () => {
  assert.equal(typeModal().toJSON().components.length, 3);
  assert.equal(typeModal(types[0], token).toJSON().components.length, 2);
  assert.equal(consentModal(settings.consentText).toJSON().components[0].components[0].value.length, 3500);
});

test('draft category picker and edit buttons serialize for both new/existing types', () => {
  for (const existing of [false, true]) {
    const payload = serializeMessage(draftPanel(token, { ...types[0], existing }));
    assert.equal(payload.components[0].components[0].default_values[0].id, types[0].categoryId);
    assert.equal(payload.components[1].components.length, existing ? 4 : 3);
  }
  assert.doesNotThrow(() => serializeMessage(draftPanel(token, { ...types[0], categoryId: null })));
});

test('public menu and private consent serialize at maximum configured size', () => {
  const menu = serializeMessage(publishedPanel(settings));
  assert.equal(menu.components[0].components[0].options.length, 25);
  const consent = serializeMessage(consentPanel(token, types[0].name, settings.consentText));
  assert.equal(consent.embeds[0].description, settings.consentText);
  assert.equal(consent.components[0].components[0].custom_id, `ticket:agree:${token}`);
});

test('welcome and audit preserve owner, accepted text, timestamp, and channel link', () => {
  const ticket = { token, ownerId: '123456789012345678', guildId: '223456789012345678',
    typeName: types[0].name, typeSlug: types[0].slug, number: 1000,
    username: 'tester', consentText: settings.consentText,
    acceptedAt: new Date('2026-12-05T00:00:00Z'), createdAt: new Date('2026-12-05T00:00:01Z') };
  const greeting = serializeMessage(welcome(ticket));
  assert.deepEqual(greeting.allowedMentions.users, [ticket.ownerId]);
  assert.match(greeting.embeds[0].title, /1000/);
  const audit = auditEmbed(ticket, '323456789012345678').toJSON();
  assert.equal(audit.description, ticket.consentText);
  assert.ok(audit.fields.some(f => f.value.includes(ticket.ownerId)));
  assert.ok(audit.fields.some(f => f.value.includes('https://discord.com/channels/')));
  assert.ok(audit.fields.some(f => f.value === token));
  assert.equal(audit.timestamp, ticket.createdAt.toISOString());
});
