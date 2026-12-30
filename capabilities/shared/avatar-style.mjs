import { summonLeadId } from '../bot-management/roles.mjs';

// Shared paper avatar identities. Animation geometry is supplied by Bloub (MIT).
export const defaultPaperShape = 'nuage';
export const summonPaperAvatar = Object.freeze({
  shape: defaultPaperShape, color: '#68BBEB', secondary: '#E1E5E9', ink: '#414955', paper: '#F7F8FA',
});
export const paperShapes = [
  ['cercle','圆形'],['galet','卵石'],['squircle','圆角方形'],['capsule','胶囊'],
  ['triangle','三角形'],['hexagone','六边形'],['nuage','云朵'],['goutte','水滴'],
].map(([id,label])=>({id,label}));
export const paperTemplates = [
  ['olive','橄榄绿','#7D824B'],['sage','鼠尾草','#648468'],['clay','陶土红','#B2634F'],
  ['apricot','杏褐色','#BC8053'],['ochre','赭石黄','#A87932'],['mist','雾蓝','#597C91'],
  ['violet','灰紫','#867399'],['rose','豆沙粉','#AF7286'],['graphite','石墨蓝','#4D5C69'],
  ['kraft','牛皮棕','#927057'],['stone','暖石灰','#898B80'],['natural','原色纸','#DED1B2'],
].map(([id,name,color])=>({id,name,color,secondary:'#E6DDC8',ink:'#414A3C',paper:'#FFFBF0'}));
const validHex=(value,fallback)=>typeof value==='string'&&/^#[\da-f]{6}$/i.test(value)?value.toUpperCase():fallback;
export function paperShape(shape) {
  return paperShapes.some(item => item.id === shape) ? shape : defaultPaperShape;
}
export function normalizePaperAvatar(value = {}) {
  const color = validHex(value.color, summonPaperAvatar.color);
  const blue = color === summonPaperAvatar.color;
  return {
    shape: paperShape(value.shape),
    color,
    secondary: validHex(value.secondary, blue ? summonPaperAvatar.secondary : '#E6DDC8'),
    ink: validHex(value.ink, blue ? summonPaperAvatar.ink : '#414A3C'),
    paper: validHex(value.paper, blue ? summonPaperAvatar.paper : '#FFFBF0'),
  };
}
const botPresets = new Map([
  ['bot-engineer', ['squircle', 5]], ['bot-components', ['hexagone', 0]], ['bot-qa', ['nuage', 6]],
  ['lumi', ['cercle', 0]], ['bot-lumi', ['cercle', 0]], ['bot-entry', ['cercle', 0]],
  ['bot-chatroom', ['capsule', 1]], ['bot-manager', ['hexagone', 8]], ['bot-memory', ['galet', 1]],
]);

function ordinaryCloudColor(color) {
  return color.toUpperCase() === summonPaperAvatar.color ? '#597C91' : color;
}

export function defaultPaperAvatar(botId) {
  if (!botId || botId === summonLeadId) return { ...summonPaperAvatar };
  let h = 5381;
  for (const ch of String(botId)) h = (Math.imul(h, 33) ^ ch.codePointAt(0)) >>> 0;
  const [shape, palette] = botPresets.get(botId) ?? [paperShapes[h % paperShapes.length].id, h % paperTemplates.length];
  const template = paperTemplates[palette];
  const color = shape === 'nuage' ? ordinaryCloudColor(template.color) : template.color;
  return normalizePaperAvatar({ ...template, shape, color });
}

export function resolvePaperAvatar(botId, stored, patch) {
  const base = defaultPaperAvatar(botId);
  if (!stored && !patch) return base;
  const fields = { ...stored, ...patch };
  const avatar = normalizePaperAvatar({
    ...base, ...fields, shape: fields.shape ?? base.shape, color: validHex(fields.color, base.color),
  });
  if (!botId || botId === summonLeadId || avatar.shape !== 'nuage' || avatar.color !== summonPaperAvatar.color) return avatar;

  // An existing explicit pair is kept on read. New assignments must resolve the collision.
  const explicitBlue = validHex(fields.color) === summonPaperAvatar.color;
  if (!patch && fields.shape === 'nuage' && explicitBlue) return avatar;
  if (patch?.shape && patch?.color) return base;
  if (patch?.color || (explicitBlue && fields.shape !== 'nuage')) {
    return { ...avatar, shape: base.shape === 'nuage' ? 'cercle' : base.shape };
  }
  return { ...avatar, color: ordinaryCloudColor(base.color) };
}
