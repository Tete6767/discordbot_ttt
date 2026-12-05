import { PermissionFlagsBits, OverwriteType } from 'discord.js';

export const MAX_OPEN = 5;
export const MAX_TYPES = 25;
export const DEFAULT_CONSENT = 'โปรดอ่านกฎการสั่งซื้อก่อนเปิด Ticket\nแจ้งรายละเอียดที่ต้องการและรอทีมงานตอบกลับ\nกด “ยอมรับและเปิด Ticket” เพื่อยอมรับกฎข้างต้น';

export function validateType(slug, name) {
  if (!/^[a-z0-9][a-z0-9-]{0,29}$/.test(slug)) {
    throw new Error('รหัสประเภทต้องเป็น a-z, 0-9 หรือ - ยาว 1–30 ตัว และเริ่มด้วยตัวอักษรหรือตัวเลข');
  }
  if (!name.trim() || name.length > 80) throw new Error('ชื่อประเภทต้องยาว 1–80 ตัวอักษร');
}

export function ticketName(slug, number) {
  return `${slug}-${String(number).padStart(3, '0')}`;
}

export function canClose(member, roleIds) {
  return roleIds.some(id => member.roles.cache.has(id));
}

export function visibleRoleIds(channel) {
  // Resolve effective channel permissions, including Administrator and denies,
  // instead of treating every overwrite as an access grant.
  return channel.guild.roles.cache
    .filter(role => role.id !== channel.guild.id
      && channel.permissionsFor(role)?.has(PermissionFlagsBits.ViewChannel))
    .map(role => role.id);
}

// Preserve all inherited category overwrites; add member access without granting
// SendMessages etc. to the owner (those remain determined by category/roles).
export function ticketOverwrites(category, ownerId, botId) {
  const everyone = category.permissionOverwrites.cache.get(category.guild.id);
  if (!everyone?.deny.has(PermissionFlagsBits.ViewChannel)
      || everyone.allow.has(PermissionFlagsBits.ViewChannel)) {
    throw new Error('หมวดหมู่ต้องปฏิเสธ View Channel สำหรับ @everyone ก่อน เพื่อให้ Ticket เป็นส่วนตัว');
  }
  const overwrites = category.permissionOverwrites.cache.map(p => ({
    id: p.id, type: p.type, allow: p.allow.bitfield, deny: p.deny.bitfield,
  }));
  function grant(id, flags) {
    const existing = overwrites.find(p => p.id === id);
    const allow = flags.reduce((value, flag) => value | flag, 0n);
    if (existing) {
      existing.allow |= allow;
      existing.deny &= ~allow;
    } else {
      overwrites.push({ id, type: OverwriteType.Member, allow, deny: 0n });
    }
  }
  grant(ownerId, [PermissionFlagsBits.ViewChannel]);
  grant(botId, [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles]);
  return overwrites;
}

export function topicFor(ticket) {
  return `ttt-ticket:${ticket.token} | owner:${ticket.ownerId} | type:${ticket.typeSlug} | #${ticket.number}`;
}

export function tokenFromTopic(topic) {
  return /^ttt-ticket:([a-f0-9-]{36})\b/.exec(topic ?? '')?.[1] ?? null;
}
