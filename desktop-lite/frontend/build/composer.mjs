import { replaceExactOnce } from './transform.mjs';

// Visual warning banner & placeholder for unrestorable hubCrossReply in app/composer.js.
export function warnDraft(code, label) {
  let out = "import { isBrokenCrossReply } from './state.js';\n" + code;
  const swap = (step, target, replacement) => {
    out = replaceExactOnce(out, label, step, target, replacement);
  };
  swap('detect-broken-reply', '    const cr = ui.hubCrossReply;',
    '    const cr = ui.hubCrossReply, broken = isBrokenCrossReply(cr);');
  swap('composer-cross-room-quote-broken-state', 'is-reply is-cross-room">',
    'is-reply is-cross-room${broken ? " is-broken" : ""}"${broken ? \' role="alert"\' : ""}>');
  swap('reply-badge', "t('web.composer.cross_reply_badge')",
    "t(broken ? 'web.lite.invalid' : 'web.composer.cross_reply_badge')");
  swap('reply-description', '${esc(cr.preview)}', '${esc(broken ? t("web.lite.broken") : cr.preview)}');
  swap('composer-cross-room-placeholder', "? t('web.composer.placeholder_cross_reply',",
    "? isBrokenCrossReply(ui.hubCrossReply) ? t('web.lite.broken') : t('web.composer.placeholder_cross_reply',");
  return out;
}

const guardCrossReplySubmitAndPinNodeLite = [
  '  const room = roomById(form.dataset.roomId);',
  '  if (room && isSummonHubRoom(room) && ui.hubCrossReply && isBrokenCrossReply(ui.hubCrossReply)) {',
  '    throw new Error(t("web.lite.broken"));',
  '  }',
  '  if (!room || sendBusy(room.id)) return;',
  '  const pinnedNodeId = activeNodeId();',
  "  const editor = $('#message-input', form);",
  '  const { text, mentionIds } = readComposerEditor(editor);',
  '  const attachments = attachmentDrafts(room.id), references = ui.draftReferences[composerKey(room.id, pinnedNodeId)] || [];',
  '  if (!text.trim() && !attachments.length && !references.length) return;',
  '  reportComposingSignal(room.id, false);',
  '  closeComposerMentionPopover();',
  '  if (isSummonHubRoom(room) && ui.hubCrossReply) {',
  '    const target = ui.hubCrossReply;',
  '    if (isBrokenCrossReply(target)) {',
  '      throw new Error(t("web.lite.broken"));',
  '    }',
  '    const crossPayload = crossRoomReplyPayload(target, text, references, attachments);',
  '    const sendKey = composerKey(room.id, pinnedNodeId);',
  '    ui.sendingRooms.add(sendKey);',
  '    render();',
  '    try {',
  "      await api(roomPath(target.roomId) + '/messages', 'POST', crossPayload, { nodeId: pinnedNodeId });",
  '      for (const item of attachments) if (item.preview) URL.revokeObjectURL(item.preview);',
  "      ui.drafts[sendKey] = ''; ui.draftTargets[sendKey] = []; ui.draftAttachments[sendKey] = []; ui.draftReferences[sendKey] = [];",
  '      delete ui.hubCrossReplies[sendKey];',
].join('\n');

// Block accidental mis-send when hubCrossReply target cannot be restored & pin nodeId in app/send-message.js.
export function guardSend(code, label) {
  let out = code;
  out = replaceExactOnce(
    out,
    label,
    'import-activeNodeId-and-isBrokenCrossReply',
    [
      'import {',
      '  DRAFT_ROOM_ID, attachmentDrafts, composerKey, eggBotMember, isSummonHubRoom, messageRef,',
      '  newClientId, roomById, roomPath, sendBusy, state, ui,',
      "} from './state.js';",
    ].join('\n'),
    [
      'import {',
      '  DRAFT_ROOM_ID, activeNodeId, attachmentDrafts, composerKey, eggBotMember, isBrokenCrossReply,',
      '  isSummonHubRoom, messageRef, newClientId, roomById, roomPath, sendBusy, state, ui,',
      "} from './state.js';",
    ].join('\n'),
  );
  out = replaceExactOnce(
    out,
    label,
    'guard-cross-reply-submit-and-pin-node',
    [
      '  const room = roomById(form.dataset.roomId);',
      '  if (!room || sendBusy(room.id)) return;',
      "  const editor = $('#message-input', form);",
      '  const { text, mentionIds } = readComposerEditor(editor);',
      '  const attachments = attachmentDrafts(room.id), references = ui.draftReferences[composerKey(room.id)] || [];',
      '  if (!text.trim() && !attachments.length && !references.length) return;',
      '  reportComposingSignal(room.id, false);',
      '  closeComposerMentionPopover();',
      '  if (isSummonHubRoom(room) && ui.hubCrossReply) {',
      '    const target = ui.hubCrossReply;',
      '    const crossPayload = crossRoomReplyPayload(target, text, references, attachments);',
      '    const sendKey = composerKey(room.id);',
      '    ui.sendingRooms.add(sendKey);',
      '    render();',
      '    try {',
      "      await api(roomPath(target.roomId) + '/messages', 'POST', crossPayload);",
      '      for (const item of attachments) if (item.preview) URL.revokeObjectURL(item.preview);',
      "      ui.drafts[sendKey] = ''; ui.draftTargets[sendKey] = []; ui.draftAttachments[sendKey] = []; ui.draftReferences[sendKey] = [];",
      '      ui.hubCrossReply = null;',
    ].join('\n'),
    guardCrossReplySubmitAndPinNodeLite,
  );
  return out;
}
