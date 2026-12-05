import { randomUUID } from 'node:crypto';
import { Events, ChannelType, PermissionFlagsBits, MessageFlags, ButtonStyle } from 'discord.js';
import { canClose, tokenFromTopic, validateType } from './policy.js';
import { configPanel, typeModal, draftPanel, consentModal, publishedPanel,
  consentPanel, row, button } from './ui.js';
import { safeError } from './tickets.js';

const privateFlags = { flags: MessageFlags.Ephemeral };

// Drafts/consent prompts expire and are tied to the user who opened them.
// Ticket data/counters/audits live in MongoDB, never in these temporary maps.
export class Sessions {
  constructor() { this.items = new Map(); }
  put(userId, kind, data) {
    this.prune();
    for (const [key, value] of this.items) {
      if (value.userId === userId && value.kind === kind) this.items.delete(key);
    }
    const token = randomUUID();
    this.items.set(token, { userId, kind, data, expires: Date.now() + 15 * 60_000 });
    return token;
  }
  get(token, userId, kind) {
    const value = this.items.get(token);
    if (!value || value.userId !== userId || value.kind !== kind || value.expires < Date.now()) {
      throw new Error('แผงนี้หมดอายุหรือไม่ใช่ของคุณ กรุณาเปิดแผงใหม่');
    }
    return value.data;
  }
  consume(token, userId, kind) {
    const data = this.get(token, userId, kind);
    this.items.delete(token);
    return data;
  }
  prune() {
    for (const [key, value] of this.items) if (value.expires < Date.now()) this.items.delete(key);
  }
}

async function admin(interaction) {
  const member = await interaction.guild.members.fetch({ user: interaction.user.id, force: true });
  if (!member.permissions.has(PermissionFlagsBits.Administrator)) {
    throw new Error('เฉพาะผู้มีสิทธิ์ Administrator เท่านั้นที่ตั้งค่าระบบได้');
  }
  return member;
}

export function setupBot(client, store, service, guildId) {
  const sessions = new Sessions();
  const closing = new Set();
  const cleanTimer = setInterval(() => sessions.prune(), 60_000);
  cleanTimer.unref();

  async function refresh(interaction, deferred = false) {
    const payload = configPanel(await store.settings(guildId));
    if (deferred) return interaction.editReply(payload);
    return interaction.update(payload);
  }

  client.on(Events.MessageCreate, async message => {
    if (message.author.bot || message.guildId !== guildId) return;
    const command = message.content.trim().toLowerCase();
    if (!['!setpanelticket', '!ticketpublish'].includes(command)) return;
    try {
      const member = await message.guild.members.fetch({ user: message.author.id, force: true });
      if (!member.permissions.has(PermissionFlagsBits.Administrator)) {
        await message.reply({ content: 'คำสั่งนี้สำหรับ Administrator เท่านั้น', allowedMentions: { repliedUser: false } });
        return;
      }
      if (command === '!setpanelticket') {
        await message.channel.send({ content: 'แผงตั้งค่าระบบ Ticket — กดปุ่มเพื่อเปิดการตั้งค่าส่วนตัว (Administrator เท่านั้น)',
          components: [row(button('cfg:open', 'เปิดแผงตั้งค่า', ButtonStyle.Primary))], allowedMentions: { parse: [] } });
      } else {
        if (message.channel.type !== ChannelType.GuildText) throw new Error('กรุณาใช้ !ticketpublish ในช่องข้อความปกติของเซิร์ฟเวอร์');
        const settings = await store.settings(guildId);
        if (!settings.types.length) throw new Error('กรุณาเพิ่มประเภท Ticket ใน !setpanelticket ก่อน');
        for (const type of settings.types) await service.preflight(settings, type);
        await message.channel.send(publishedPanel(settings));
      }
    } catch (error) {
      console.error('Command failed:', safeError(error));
      await message.reply({ content: userError(error), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
    }
  });

  client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isButton() && !interaction.isAnySelectMenu() && !interaction.isModalSubmit()) return;
    if (!/^(cfg|ticket):/.test(interaction.customId)) return;
    try {
      if (interaction.guildId !== guildId) throw new Error('บอทนี้ใช้ได้เฉพาะเซิร์ฟเวอร์ที่กำหนดไว้');
      if (interaction.customId.startsWith('cfg:')) {
        await admin(interaction); // Recheck permission for every button, menu and modal.
        await handleConfig(interaction);
      } else await handleTicket(interaction);
    } catch (error) {
      console.error('Interaction failed:', safeError(error));
      const content = userError(error);
      if (interaction.deferred) await interaction.editReply({ content, embeds: [], components: [] }).catch(() => {});
      else if (interaction.replied) await interaction.followUp({ content, ...privateFlags }).catch(() => {});
      else await interaction.reply({ content, ...privateFlags }).catch(() => {});
    }
  });

  async function handleConfig(i) {
    const [, action, token] = i.customId.split(':');
    switch (action) {
      case 'open': {
        await i.deferReply(privateFlags);
        await i.editReply(configPanel(await store.settings(guildId)));
        break;
      }
      case 'refresh': {
        await i.deferUpdate();
        await refresh(i, true);
        break;
      }
      case 'new': await i.showModal(typeModal()); break;
      case 'newmodal': {
        const draft = { slug: i.fields.getTextInputValue('slug').trim().toLowerCase(),
          name: i.fields.getTextInputValue('name').trim(),
          description: i.fields.getTextInputValue('description').trim(), categoryId: null, existing: false };
        validateType(draft.slug, draft.name);
        const id = sessions.put(i.user.id, 'draft', draft);
        await i.reply({ ...draftPanel(id, draft), ...privateFlags });
        break;
      }
      case 'type': {
        const settings = await store.settings(guildId);
        const type = settings.types.find(t => t.slug === i.values[0]);
        if (!type) throw new Error('ประเภทนี้ถูกลบแล้ว กรุณารีเฟรชแผง');
        const draft = { ...type, existing: true };
        const id = sessions.put(i.user.id, 'draft', draft);
        await i.update(draftPanel(id, draft));
        break;
      }
      case 'fields': {
        const draft = sessions.get(token, i.user.id, 'draft');
        await i.showModal(typeModal(draft, token));
        break;
      }
      case 'fieldsmodal': {
        const draft = sessions.get(token, i.user.id, 'draft');
        const name = i.fields.getTextInputValue('name').trim();
        validateType(draft.slug, name);
        draft.name = name;
        draft.description = i.fields.getTextInputValue('description').trim();
        await i.update(draftPanel(token, draft));
        break;
      }
      case 'category': {
        const draft = sessions.get(token, i.user.id, 'draft');
        await i.deferUpdate();
        await service.category(i.values[0]);
        draft.categoryId = i.values[0];
        await i.editReply(draftPanel(token, draft));
        break;
      }
      case 'save': {
        const draft = sessions.get(token, i.user.id, 'draft');
        if (!draft.categoryId) throw new Error('กรุณาเลือกหมวดหมู่ก่อน');
        await i.deferUpdate();
        await service.category(draft.categoryId);
        const type = { slug: draft.slug, name: draft.name, description: draft.description, categoryId: draft.categoryId };
        if (draft.existing) await store.editType(guildId, type);
        else await store.addType(guildId, type);
        sessions.consume(token, i.user.id, 'draft');
        await refresh(i, true);
        break;
      }
      case 'delete': {
        sessions.get(token, i.user.id, 'draft');
        await i.update({ content: 'ยืนยันลบประเภทนี้? Ticket ที่เปิดอยู่ยังคงเดิม และเลขเดิมจะไม่ถูกนำกลับมาใช้ซ้ำ',
          embeds: [], components: [row(button(`cfg:removeconfirm:${token}`, 'ยืนยันลบประเภท', ButtonStyle.Danger),
            button('cfg:refresh', 'ยกเลิก'))] });
        break;
      }
      case 'removeconfirm': {
        const draft = sessions.consume(token, i.user.id, 'draft');
        await i.deferUpdate();
        await store.deleteType(guildId, draft.slug);
        await refresh(i, true);
        break;
      }
      case 'consent': {
        const settings = await store.settings(guildId);
        await i.showModal(consentModal(settings.consentText));
        break;
      }
      case 'consentmodal': {
        const text = i.fields.getTextInputValue('text').trim();
        if (!text) throw new Error('ข้อความยอมรับต้องไม่ว่าง');
        await i.deferUpdate();
        await store.patchSettings(guildId, { consentText: text });
        await refresh(i, true);
        break;
      }
      case 'log': {
        await i.deferUpdate();
        await service.logChannel({ logChannelId: i.values[0] });
        await store.patchSettings(guildId, { logChannelId: i.values[0] });
        await refresh(i, true);
        break;
      }
      case 'roles': {
        if (i.values.includes(guildId)) throw new Error('เลือก @everyone เป็น Role ปิด Ticket ไม่ได้');
        await i.deferUpdate();
        await store.patchSettings(guildId, { closeRoleIds: i.values });
        await refresh(i, true);
        break;
      }
      default: throw new Error('แผงนี้ใช้ไม่ได้แล้ว กรุณาใช้ !setpanelticket ใหม่');
    }
  }

  async function handleTicket(i) {
    const [, action, token] = i.customId.split(':');
    switch (action) {
      case 'select': {
        await i.deferReply(privateFlags);
        const settings = await store.settings(guildId);
        const type = settings.types.find(t => t.slug === i.values[0]);
        if (!type) throw new Error('ประเภทนี้ถูกลบแล้ว กรุณาเลือกประเภทอื่นจากแผงใหม่');
        await service.preflight(settings, type);
        const id = sessions.put(i.user.id, 'consent', { slug: type.slug, consentText: settings.consentText });
        await i.editReply(consentPanel(id, type.name, settings.consentText));
        break;
      }
      case 'cancel': {
        sessions.consume(token, i.user.id, 'consent');
        await i.update({ content: 'ยกเลิกการเปิด Ticket แล้ว', embeds: [], components: [] });
        break;
      }
      case 'agree': {
        // Consume synchronously before any await; double clicks cannot reuse a consent.
        const consent = sessions.consume(token, i.user.id, 'consent');
        const acceptedAt = new Date();
        await i.deferUpdate();
        const settings = await store.settings(guildId);
        if (consent.consentText !== settings.consentText) {
          throw new Error('ผู้ดูแลเปลี่ยนข้อความเงื่อนไขแล้ว กรุณาเลือกประเภทและอ่านเงื่อนไขใหม่');
        }
        const type = settings.types.find(t => t.slug === consent.slug);
        if (!type) throw new Error('ประเภทนี้ถูกลบแล้ว กรุณาเลือกประเภทใหม่');
        const channel = await service.create(i.user, type, settings, acceptedAt);
        await i.editReply({ content: `สร้าง Ticket แล้ว: <#${channel.id}>`, embeds: [], components: [] });
        break;
      }
      case 'close': {
        await i.deferReply(privateFlags);
        const ticket = await findTicket(i.channel);
        if (!ticket) throw new Error('ไม่พบข้อมูล Ticket ของช่องนี้');
        await checkCloser(i);
        const id = sessions.put(i.user.id, 'close', { channelId: i.channelId, ticketToken: ticket.token });
        await i.editReply({ content: 'ปิด Ticket และลบช่องพร้อมข้อความทั้งหมดถาวรใช่ไหม?',
          components: [row(button(`ticket:delete:${id}`, 'ยืนยันปิดและลบช่อง', ButtonStyle.Danger),
            button(`ticket:keep:${id}`, 'ยกเลิก'))] });
        break;
      }
      case 'keep': {
        sessions.consume(token, i.user.id, 'close');
        await i.update({ content: 'ยกเลิกการปิด Ticket แล้ว', components: [] });
        break;
      }
      case 'delete': {
        const pending = sessions.consume(token, i.user.id, 'close');
        if (pending.channelId !== i.channelId) throw new Error('ช่อง Ticket ไม่ตรงกัน');
        await i.deferUpdate();
        await checkCloser(i); // Role may have been removed after confirmation appeared.
        const ticket = await findTicket(i.channel);
        if (!ticket || ticket.token !== pending.ticketToken) throw new Error('Ticket นี้ถูกปิดแล้ว');
        if (closing.has(ticket.token)) throw new Error('กำลังปิด Ticket นี้ กรุณารอสักครู่');
        closing.add(ticket.token);
        try {
          await i.editReply({ content: 'กำลังปิด Ticket และลบช่อง…', components: [] });
          // Delete Discord first; never free a slot if channel deletion failed.
          await i.channel.delete(`Ticket closed by ${i.user.id}`);
          await store.release(ticket, 'closed', i.user.id);
        } finally { closing.delete(ticket.token); }
        break;
      }
      default: throw new Error('ปุ่มนี้ใช้ไม่ได้แล้ว กรุณาเปิดแผงใหม่');
    }
  }

  async function checkCloser(i) {
    const settings = await store.settings(guildId);
    const member = await i.guild.members.fetch({ user: i.user.id, force: true });
    if (!canClose(member, settings.closeRoleIds)) throw new Error('คุณไม่มี Role ที่ได้รับอนุญาตให้ปิด Ticket');
  }

  async function findTicket(channel) {
    const stored = await store.byChannel(guildId, channel.id);
    if (stored) return stored;
    const token = tokenFromTopic(channel?.topic);
    if (!token) return null;
    const pending = await store.byToken(guildId, token);
    return pending && !pending.channelId ? pending : null;
  }

  client.on(Events.ChannelDelete, async channel => {
    if (channel.guildId !== guildId) return;
    try {
      const ticket = await findTicket(channel);
      if (ticket && !closing.has(ticket.token)) await store.release(ticket, 'deleted');
    } catch (error) { console.error('Channel delete synchronization:', safeError(error)); }
  });
  return () => clearInterval(cleanTimer);
}

function userError(error) {
  if (error?.name === 'Error' && /[\u0E00-\u0E7F]/.test(error.message)) return error.message;
  if ([50001, 50013].includes(error?.code)) return 'บอทไม่มีสิทธิ์ที่จำเป็น กรุณาให้ผู้ดูแลตรวจสิทธิ์ในช่องและหมวดหมู่';
  if (error?.code === 10003) return 'ช่องหรือหมวดหมู่นี้ถูกลบแล้ว กรุณารีเฟรชการตั้งค่า';
  return 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่ หากเพิ่งกดเปิด Ticket ให้ตรวจว่าช่องถูกสร้างแล้วหรือยัง และแจ้งผู้ดูแลตรวจ Logs';
}
