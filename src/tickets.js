import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { ticketName, ticketOverwrites, topicFor, tokenFromTopic, visibleRoleIds } from './policy.js';
import { welcome, auditEmbed } from './ui.js';

export class TicketService {
  constructor(store, guild) {
    this.store = store;
    this.guild = guild;
    this.reconciling = false;
    this.inFlight = new Set();
  }

  async category(categoryId, ownerId = this.guild.client.user.id) {
    const category = await this.guild.channels.fetch(categoryId);
    if (!category || category.type !== ChannelType.GuildCategory) throw new Error('ไม่พบหมวดหมู่ที่ตั้งไว้ กรุณาให้ผู้ดูแลแก้ไข');
    const bot = await this.guild.members.fetchMe();
    if (!category.permissionsFor(bot)?.has([
      PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles,
    ])) throw new Error('บอทต้องมี View Channel, Manage Channels และ Manage Roles ในหมวดหมู่นี้');
    ticketOverwrites(category, ownerId, bot.id);
    return category;
  }

  async logChannel(settings) {
    if (!settings.logChannelId) throw new Error('ผู้ดูแลยังไม่ได้เลือกช่องบันทึก');
    const channel = await this.guild.channels.fetch(settings.logChannelId);
    const bot = await this.guild.members.fetchMe();
    if (!channel || channel.type !== ChannelType.GuildText || !channel.permissionsFor(bot)?.has([
      PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory,
    ])) throw new Error('ช่องบันทึกใช้ไม่ได้ บอทต้องมี View Channel, Send Messages, Embed Links และ Read Message History');
    return channel;
  }

  async preflight(settings, type) {
    if (!settings.closeRoleIds.length) throw new Error('ผู้ดูแลต้องเลือก Role ที่ปิด Ticket ได้ก่อน');
    await this.guild.roles.fetch();
    if (!settings.closeRoleIds.some(id => this.guild.roles.cache.has(id))) {
      throw new Error('Role ที่ปิด Ticket ถูกลบแล้ว กรุณาตั้งค่าใหม่');
    }
    const category = await this.category(type.categoryId);
    await this.logChannel(settings);
    return category;
  }

  async create(user, type, settings, acceptedAt) {
    const category = await this.preflight(settings, type);
    const ticket = await this.store.reserve({ guildId: this.guild.id, ownerId: user.id,
      username: user.tag || user.username, typeSlug: type.slug, typeName: type.name,
      consentText: settings.consentText, acceptedAt });
    this.inFlight.add(ticket.token);
    let channel;
    let attemptedCreate = false;
    try {
      await this.store.setNumber(ticket, await this.store.nextNumber(this.guild.id, type.slug));
      await this.store.recordConsent(ticket);
      const overwrites = ticketOverwrites(category, user.id, this.guild.client.user.id);
      attemptedCreate = true;
      channel = await this.guild.channels.create({ name: ticketName(type.slug, ticket.number),
        type: ChannelType.GuildText, parent: category.id, topic: topicFor(ticket),
        permissionOverwrites: overwrites, reason: `TTT Ticket ${ticket.token}` });
      if (await this.store.markOpen(ticket, channel.id) === false) return channel;
      await this.ensureWelcome(ticket, channel);
      await this.ensureLog(ticket, settings);
      return channel;
    } catch (error) {
      // A timeout after Discord accepted a channel creation is ambiguous. Keep
      // the slot; reconciliation finds its unique topic rather than duplicating.
      if (!attemptedCreate || (!channel && Number(error.status) >= 400 && Number(error.status) < 500
          && Number(error.status) !== 429)) {
        await this.store.release(ticket, 'failed').catch(() => {});
      }
      if (channel) {
        console.error('Ticket created; finalization pending:', ticket.token, safeError(error));
        return channel; // Reconciliation will retry missing DB/UI/log writes.
      }
      throw error;
    } finally { this.inFlight.delete(ticket.token); }
  }

  async ensureWelcome(ticket, channel) {
    // Inspect the oldest messages (not latest) so restart recovery does not
    // repost the button after a long conversation.
    const messages = await channel.messages.fetch({ after: '0', limit: 20 });
    if (messages.some(m => m.author.id === this.guild.client.user.id && m.components.some(
      r => r.components.some(c => c.customId === 'ticket:close')))) return;
    await this.guild.roles.fetch();
    const roleIds = visibleRoleIds(channel);
    // 70 snowflake mentions fit both Discord's 2,000-character message limit
    // and its 100-role allowed_mentions limit, including the owner mention.
    await channel.send(welcome(ticket, roleIds.slice(0, 70)));
    for (let offset = 70; offset < roleIds.length; offset += 70) {
      const batch = roleIds.slice(offset, offset + 70);
      await channel.send({ content: batch.map(id => `<@&${id}>`).join(' '),
        allowedMentions: { parse: [], users: [], roles: batch, repliedUser: false } });
    }
  }

  async ensureLog(ticket, settings) {
    const audit = await this.store.audit(ticket.token);
    if (audit?.status !== 'open') return;
    if (audit?.logMessageId) return;
    const log = await this.logChannel(settings);
    // A successful send followed by failed MongoDB write is retried without
    // duplicating recent logs. MongoDB remains the canonical consent record.
    const recent = await log.messages.fetch({ limit: 100 });
    let message = recent.find(m => m.author.id === this.guild.client.user.id
      && m.embeds.some(e => e.fields.some(f => f.name === 'รหัสบันทึก' && f.value === ticket.token)));
    message ??= await log.send({ embeds: [auditEmbed(ticket, ticket.channelId)], allowedMentions: { parse: [] } });
    await this.store.setLogMessage(ticket, log.id, message.id);
  }

  async reconcile() {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      // Snapshot reservations first, so a channel created while fetching the
      // channel list cannot be misclassified as an externally deleted ticket.
      const tickets = await this.store.allTickets(this.guild.id);
      const channels = await this.guild.channels.fetch();
      const settings = await this.store.settings(this.guild.id);
      for (const ticket of tickets) {
        if (this.inFlight.has(ticket.token)) continue;
        try {
          let channel = (ticket.channelId && channels.get(ticket.channelId))
            || (!ticket.channelId && channels.find(c => c && tokenFromTopic(c.topic) === ticket.token));
          if (!channel && ticket.channelId) {
            try { channel = await this.guild.channels.fetch(ticket.channelId, { force: true }); }
            catch (error) { if (error.code !== 10003) throw error; }
          }
          if (channel) {
            const audit = await this.store.audit(ticket.token);
            if (ticket.state !== 'open' || audit?.status !== 'open' || !audit?.channelUrl) {
              if (await this.store.markOpen(ticket, channel.id) === false) continue;
            }
            await this.ensureWelcome(ticket, channel);
            await this.ensureLog(ticket, settings);
          } else if (ticket.state === 'open' || Date.now() - new Date(ticket.createdAt).getTime() > 10 * 60_000) {
            await this.store.release(ticket, ticket.state === 'open' ? 'deleted' : 'failed');
          }
        } catch (error) { console.error('Reconcile ticket:', ticket.token, safeError(error)); }
      }
    } finally { this.reconciling = false; }
  }
}

export function safeError(error) {
  // Do not serialize Discord request objects, environment values or DB URIs.
  return { name: error?.name, code: error?.code, status: error?.status };
}
