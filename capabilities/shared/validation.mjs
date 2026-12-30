import { resolve, relative, isAbsolute, sep } from 'node:path';
import { paperShapes, paperTemplates, resolvePaperAvatar } from './avatar-style.mjs';
export const fail = (message,status=400) => { throw Object.assign(new Error(message), { status }); };
export const required = (value,name='value',limit=16000) => { const text = String(value ?? '').trim(); if (!text || text.length > limit) fail(`${name} must contain 1–${limit} characters`); return text; };
export const safeId = value => { if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(String(value)) || ['.','..'].includes(value)) fail('Invalid managed identity'); return value; };
export const within = (root,path) => { const rel = relative(resolve(root),resolve(path)); return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`); };
export const pick = (value,keys) => Object.fromEntries(keys.filter(key => value[key] !== undefined).map(key => [key,value[key]]));
export const now = () => new Date().toISOString();
function resolveAvatarColor(raw) {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  const lower = trimmed.toLowerCase();
  const tpl = paperTemplates.find(item => item.id === lower || item.name === trimmed);
  return tpl ? tpl.color : trimmed;
}
export function avatarPatchOf(value) {
  if (typeof value === 'string') value = { color: value };
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('头像设置必须是对象或色板名/十六进制色值');
  if (value.image != null) fail('Bot 仅支持纸片头像，请选择造型和颜色');
  const patch = {};
  if (value.shape !== undefined) {
    if (!paperShapes.some(item => item.id === value.shape)) fail('头像形状无效');
    patch.shape = value.shape;
  }
  if (value.color !== undefined) {
    const color = resolveAvatarColor(value.color);
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) fail('头像颜色无效');
    patch.color = color;
  }
  for (const key of ['secondary', 'ink', 'paper']) {
    const field = value[key];
    if (field === undefined) continue;
    if (typeof field !== 'string' || !/^#[0-9a-f]{6}$/i.test(field)) fail('头像配色无效');
    patch[key] = field.toUpperCase();
  }
  return Object.keys(patch).length ? patch : undefined;
}
export function avatarOf(value, previous = {}, botId) {
  const patch = avatarPatchOf(value);
  return patch && resolvePaperAvatar(botId, previous, patch);
}
