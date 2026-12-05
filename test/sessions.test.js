import test from 'node:test';
import assert from 'node:assert/strict';
import { Sessions } from '../src/bot.js';

test('consent is bound to its user and session kind', () => {
  const sessions = new Sessions();
  const data = { slug: 'a', consentText: 'accepted rules' };
  const token = sessions.put('user', 'consent', data);
  assert.throws(() => sessions.consume(token, 'other-user', 'consent'));
  assert.throws(() => sessions.consume(token, 'user', 'draft'));
  assert.equal(sessions.get(token, 'user', 'consent'), data, 'failed access must not consume owner session');
});

test('consumed consent cannot be reused by double-clicking', () => {
  const sessions = new Sessions();
  const token = sessions.put('user', 'consent', { slug: 'a' });
  assert.deepEqual(sessions.consume(token, 'user', 'consent'), { slug: 'a' });
  assert.throws(() => sessions.consume(token, 'user', 'consent'));
});

test('opening a newer consent invalidates only that user and kind', () => {
  const sessions = new Sessions();
  const old = sessions.put('user', 'consent', { slug: 'a' });
  const draft = sessions.put('user', 'draft', { slug: 'a' });
  const other = sessions.put('other-user', 'consent', { slug: 'a' });
  const current = sessions.put('user', 'consent', { slug: 'b' });
  assert.throws(() => sessions.get(old, 'user', 'consent'));
  assert.equal(sessions.get(current, 'user', 'consent').slug, 'b');
  assert.equal(sessions.get(draft, 'user', 'draft').slug, 'a');
  assert.equal(sessions.get(other, 'other-user', 'consent').slug, 'a');
});

test('expired sessions are denied and pruned', () => {
  const sessions = new Sessions();
  const expired = sessions.put('user', 'consent', { slug: 'a' });
  const active = sessions.put('other-user', 'consent', { slug: 'b' });
  sessions.items.get(expired).expires = Date.now() - 1;
  assert.throws(() => sessions.get(expired, 'user', 'consent'));
  sessions.prune();
  assert.equal(sessions.items.has(expired), false);
  assert.equal(sessions.get(active, 'other-user', 'consent').slug, 'b');
});
