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
export function defaultPaperAvatar(botId){
  if (!botId || botId === summonLeadId) return { ...summonPaperAvatar };
  const known = {
    'bot-engineer': 5, 'bot-components': 0, 'bot-qa': 6,
    lumi: 0, 'bot-lumi': 0, 'bot-entry': 0,
    'bot-chatroom': 1, 'bot-manager': 8, 'bot-memory': 1,
  };
  let value=5381;for(const c of String(botId))value=(Math.imul(value,33)^c.codePointAt(0))>>>0;
  const palette = known[botId] ?? (value % paperTemplates.length);
  return normalizePaperAvatar({ ...paperTemplates[palette], shape: defaultPaperShape });
}
