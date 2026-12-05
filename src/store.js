import { randomUUID } from 'node:crypto';
import { MAX_OPEN, MAX_TYPES, DEFAULT_CONSENT } from './policy.js';

export class Store {
  constructor(db) {
    this.db = db;
    this.configs = db.collection('settings');
    this.counters = db.collection('counters');
    this.tickets = db.collection('tickets');
    this.audits = db.collection('audit_logs');
  }

  async init(guildId) {
    await this.tickets.createIndex({ token: 1 }, { unique: true });
    await this.tickets.createIndex({ guildId: 1, ownerId: 1 });
    await this.audits.createIndex({ guildId: 1, createdAt: -1 });
    await this.configs.updateOne({ _id: guildId }, { $setOnInsert: {
      consentText: DEFAULT_CONSENT, closeRoleIds: [], logChannelId: null, types: [],
    } }, { upsert: true });
  }

  settings(guildId) { return this.configs.findOne({ _id: guildId }); }
  async patchSettings(guildId, fields) {
    await this.configs.updateOne({ _id: guildId }, { $set: fields });
  }
  async addType(guildId, type) {
    const result = await this.configs.updateOne({ _id: guildId,
      'types.slug': { $ne: type.slug }, [`types.${MAX_TYPES - 1}`]: { $exists: false },
    }, { $push: { types: type } });
    if (!result.matchedCount) throw new Error('รหัสประเภทซ้ำ หรือครบ 25 ประเภทแล้ว');
  }
  async editType(guildId, type) {
    const result = await this.configs.updateOne({ _id: guildId, 'types.slug': type.slug },
      { $set: { 'types.$': type } });
    if (!result.matchedCount) throw new Error('ไม่พบประเภทนี้ กรุณาเปิดแผงใหม่');
  }
  async deleteType(guildId, slug) {
    // Never delete counters: restoring a slug continues the same sequence.
    await this.configs.updateOne({ _id: guildId }, { $pull: { types: { slug } } });
  }
  async nextNumber(guildId, slug) {
    // Seed separately so concurrent first allocations do not race on upsert.
    try {
      await this.counters.updateOne({ _id: `${guildId}:${slug}` },
        { $setOnInsert: { value: 0 } }, { upsert: true });
    } catch (error) { if (error.code !== 11000) throw error; }
    const counter = await this.counters.findOneAndUpdate({ _id: `${guildId}:${slug}` },
      { $inc: { value: 1 } }, { returnDocument: 'after' });
    return counter.value;
  }
  async reserve({ guildId, ownerId, username, typeSlug, typeName, consentText, acceptedAt }) {
    // Exactly five durable slots per owner, enforced by MongoDB's unique _id.
    // Works across concurrent clicks/processes without a count-then-insert race.
    for (let slot = 0; slot < MAX_OPEN; slot++) {
      const ticket = { _id: `${guildId}:${ownerId}:${slot}`, guildId, ownerId, username,
        typeSlug, typeName, consentText, acceptedAt, token: randomUUID(),
        state: 'creating', createdAt: new Date(), channelId: null };
      try { await this.tickets.insertOne(ticket); return ticket; }
      catch (error) { if (error.code !== 11000) throw error; }
    }
    throw new Error('คุณมี Ticket เปิดอยู่หรือกำลังสร้างครบ 5 ใบแล้ว กรุณาให้ทีมงานปิดอย่างน้อย 1 ใบก่อน');
  }
  async setNumber(ticket, number) {
    await this.tickets.updateOne({ _id: ticket._id, token: ticket.token }, { $set: { number } });
    ticket.number = number;
  }
  async recordConsent(ticket) {
    await this.audits.updateOne({ _id: ticket.token }, { $setOnInsert: {
      guildId: ticket.guildId, ownerId: ticket.ownerId, username: ticket.username,
      typeSlug: ticket.typeSlug, typeName: ticket.typeName, number: ticket.number,
      consentText: ticket.consentText, acceptedAt: ticket.acceptedAt,
      createdAt: ticket.createdAt, status: 'creating',
    } }, { upsert: true });
  }
  async markOpen(ticket, channelId) {
    const result = await this.tickets.updateOne({ _id: ticket._id, token: ticket.token }, {
      $set: { channelId, state: 'open' },
    });
    if (!result.matchedCount) return false;
    await this.recordConsent(ticket);
    const auditResult = await this.audits.updateOne({ _id: ticket.token,
      status: { $nin: ['closed', 'deleted', 'failed'] },
    }, {
      $set: { channelId, status: 'open', channelUrl: `https://discord.com/channels/${ticket.guildId}/${channelId}` },
    });
    if (!auditResult.matchedCount) return false;
    ticket.channelId = channelId;
    ticket.state = 'open';
    return true;
  }
  async release(ticket, status, closedBy = null) {
    // Update audit first. A failure leaves the slot reserved for reconciliation.
    await this.audits.updateOne({ _id: ticket.token }, {
      $set: { status, closedBy, closedAt: new Date() },
    });
    await this.tickets.deleteOne({ _id: ticket._id, token: ticket.token });
  }
  async setLogMessage(ticket, logChannelId, logMessageId) {
    await this.audits.updateOne({ _id: ticket.token }, { $set: { logChannelId, logMessageId } });
  }
  audit(token) { return this.audits.findOne({ _id: token }); }
  byChannel(guildId, channelId) { return this.tickets.findOne({ guildId, channelId }); }
  byToken(guildId, token) { return this.tickets.findOne({ guildId, token }); }
  allTickets(guildId) { return this.tickets.find({ guildId }).toArray(); }
}
