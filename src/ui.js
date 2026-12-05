import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder,
  ChannelType, EmbedBuilder, ModalBuilder, RoleSelectMenuBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';

export const row = (...components) => new ActionRowBuilder().addComponents(...components);
export const button = (id, label, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

export function configPanel(settings) {
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('ตั้งค่าระบบ Ticket')
    .setDescription('เฉพาะ Administrator • บันทึกการตั้งค่าทันทีเมื่อเลือกช่อง/Role\nแก้ประเภทหรือกฎแล้ว ให้ใช้ !ticketpublish อีกครั้งเพื่ออัปเดตเมนูที่สมาชิกเห็น')
    .addFields(
      { name: `ประเภท (${settings.types.length}/25)`, value: (settings.types.slice(0, 8).map(t => `• ${t.name.slice(0, 35)} → <#${t.categoryId}>`).join('\n') || 'ยังไม่มีประเภท')
        + (settings.types.length > 8 ? '\nเลือกดูประเภททั้งหมดได้จากเมนูด้านล่าง' : '') },
      { name: 'ช่องบันทึก', value: settings.logChannelId ? `<#${settings.logChannelId}>` : 'ยังไม่ได้ตั้งค่า', inline: true },
      { name: 'Role ที่ปิด Ticket ได้', value: settings.closeRoleIds.map(id => `<@&${id}>`).join(' ') || 'ยังไม่ได้ตั้งค่า', inline: true },
      { name: 'ข้อความยอมรับ (ตัวอย่าง)', value: settings.consentText.slice(0, 900) },
    );
  const components = [];
  if (settings.types.length) components.push(row(new StringSelectMenuBuilder()
    .setCustomId('cfg:type').setPlaceholder('เลือกประเภทเพื่อแก้ไขหรือลบ')
    .addOptions(settings.types.map(t => ({ label: t.name, value: t.slug })))));
  components.push(row(button('cfg:new', 'เพิ่มประเภท', ButtonStyle.Primary),
    button('cfg:consent', 'แก้ข้อความยอมรับ'), button('cfg:refresh', 'รีเฟรช')));
  const log = new ChannelSelectMenuBuilder().setCustomId('cfg:log')
    .setPlaceholder('เลือกช่องบันทึกการยอมรับและการสร้าง').addChannelTypes(ChannelType.GuildText);
  if (settings.logChannelId) log.setDefaultChannels(settings.logChannelId);
  components.push(row(log));
  const roles = new RoleSelectMenuBuilder().setCustomId('cfg:roles')
    .setPlaceholder('เลือก Role ที่ปิด Ticket ได้ (ต้องเห็นหมวดหมู่ด้วย)').setMinValues(0).setMaxValues(25);
  if (settings.closeRoleIds.length) roles.setDefaultRoles(...settings.closeRoleIds);
  components.push(row(roles));
  return { content: '', embeds: [embed], components };
}

function input(id, label, value, max, style = TextInputStyle.Short, required = true) {
  const field = new TextInputBuilder().setCustomId(id).setLabel(label)
    .setStyle(style).setRequired(required).setMaxLength(max);
  if (value) field.setValue(value);
  return row(field);
}

export function typeModal(type = null, token = null) {
  const modal = new ModalBuilder().setCustomId(token ? `cfg:fieldsmodal:${token}` : 'cfg:newmodal')
    .setTitle(type ? 'แก้ไขประเภท Ticket' : 'เพิ่มประเภท Ticket');
  if (!type) modal.addComponents(input('slug', 'รหัสถาวร a-z, 0-9, - เช่น product-a', '', 30));
  modal.addComponents(input('name', 'ชื่อที่สมาชิกเห็น', type?.name, 80),
    input('description', 'คำอธิบายสั้นในเมนู (ไม่บังคับ)', type?.description, 100, TextInputStyle.Short, false));
  return modal;
}

export function draftPanel(token, draft) {
  const category = new ChannelSelectMenuBuilder().setCustomId(`cfg:category:${token}`)
    .setPlaceholder('เลือกหมวดหมู่สำหรับสร้างช่อง Ticket').addChannelTypes(ChannelType.GuildCategory);
  if (draft.categoryId) category.setDefaultChannels(draft.categoryId);
  const buttons = [button(`cfg:fields:${token}`, 'แก้ชื่อ/คำอธิบาย'),
    button(`cfg:save:${token}`, 'บันทึกประเภท', ButtonStyle.Success)];
  if (draft.existing) buttons.push(button(`cfg:delete:${token}`, 'ลบประเภท', ButtonStyle.Danger));
  buttons.push(button('cfg:refresh', 'กลับ'));
  return { content: '', embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(draft.name)
    .setDescription(`รหัส: ${draft.slug}\n${draft.description || 'ไม่มีคำอธิบาย'}\nหมวดหมู่: ${draft.categoryId ? `<#${draft.categoryId}>` : 'ยังไม่เลือก'}\nเลือกหมวดหมู่แล้วกดบันทึก`)],
  components: [row(category), row(...buttons)] };
}

export function consentModal(text) {
  return new ModalBuilder().setCustomId('cfg:consentmodal').setTitle('ข้อความยอมรับร่วมกันทุกประเภท')
    .addComponents(input('text', 'กฎหรือเงื่อนไขก่อนเปิด Ticket', text, 3500, TextInputStyle.Paragraph));
}

export function publishedPanel(settings) {
  return { embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle('เปิด Ticket ติดต่อทีมงาน')
    .setDescription('เลือกประเภทจากเมนูด้านล่าง แล้วอ่านและยอมรับเงื่อนไข\nเปิดพร้อมกันได้สูงสุดคนละ 5 Ticket รวมทุกประเภท')],
  components: [row(new StringSelectMenuBuilder().setCustomId('ticket:select')
    .setPlaceholder('เลือกประเภท Ticket').addOptions(settings.types.map(t => ({
      label: t.name, value: t.slug, ...(t.description ? { description: t.description } : {}),
    }))))], allowedMentions: { parse: [] } };
}

export function consentPanel(token, typeName, text) {
  return { embeds: [new EmbedBuilder().setColor(0xfee75c).setTitle(`เงื่อนไข: ${typeName}`)
    .setDescription(text)], components: [row(button(`ticket:agree:${token}`, 'ยอมรับและเปิด Ticket', ButtonStyle.Success),
    button(`ticket:cancel:${token}`, 'ยกเลิก'))] };
}

export function welcome(ticket, roleIds = []) {
  return { content: [`<@${ticket.ownerId}>`, ...roleIds.map(id => `<@&${id}>`)].join(' '), embeds: [new EmbedBuilder().setColor(0x57f287)
    .setTitle(`${ticket.typeName} #${String(ticket.number).padStart(3, '0')}`)
    .setDescription('แจ้งรายละเอียดที่ต้องการได้ในช่องนี้\nปิด Ticket ผ่านปุ่มได้เฉพาะ Role ที่ตั้งค่าไว้\nเมื่อยืนยันปิด ช่องและข้อความจะถูกลบถาวร')],
  components: [row(button('ticket:close', 'ปิด Ticket', ButtonStyle.Danger))],
  allowedMentions: { parse: [], users: [ticket.ownerId], roles: roleIds, repliedUser: false } };
}

export function auditEmbed(ticket, channelId) {
  return new EmbedBuilder().setColor(0x57f287).setTitle('ยอมรับเงื่อนไขและสร้าง Ticket')
    .setDescription(ticket.consentText)
    .addFields({ name: 'ผู้ใช้', value: `${ticket.username}\nID: ${ticket.ownerId}` },
      { name: 'ประเภท / เลข', value: `${ticket.typeName} (${ticket.typeSlug}) / ${ticket.number}` },
      { name: 'เวลายอมรับ', value: `<t:${Math.floor(new Date(ticket.acceptedAt).getTime() / 1000)}:F>` },
      { name: 'ช่อง Ticket', value: `<#${channelId}>\nhttps://discord.com/channels/${ticket.guildId}/${channelId}` },
      { name: 'รหัสบันทึก', value: ticket.token })
    .setTimestamp(new Date(ticket.createdAt));
}
