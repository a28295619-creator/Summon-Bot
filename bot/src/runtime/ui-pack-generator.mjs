import { randomUUID } from 'node:crypto';
import { bindModel, boundModel, lowestThinkingLevel } from '../agent/model.mjs';
import { contextTokens } from '../context/projection.mjs';
import { idOf, identity, keyOf, reject } from '../../../capabilities/platform/contract.mjs';
import {
  MAX_UI_PACK_JSON_BYTES,
  UI_PACK_RECORDS,
  UI_PACK_STAGING_RECORDS,
  loadUiPackCatalog,
  normalizeBcp47Locale,
  normalizeUiPackMeta,
  parseStrictJson,
  resolveWorkstationAccountKey,
  validateTranslatedEntryText,
} from '../../../capabilities/shared/ui-pack.mjs';

const MAX_ITEMS_PER_BATCH = 90;
const inFlightUiPacks = new Set();

const UI_PACK_TRANSLATION_SYSTEM_PROMPT = [
  'You are an isolated, stateless software UI localization engine.',
  'Translate every static UI entry in the input `items` array from its English template `en` into the requested BCP 47 target `locale`.',
  'Strict output rules:',
  '1. Output ONLY a single valid UTF-8 JSON object with exact shape: {"entries":{"<key>":"<translated plain text>", ...}}. Do NOT include markdown fences, comments, commentary, extra keys, or duplicate keys.',
  '2. Every `key` in `items` MUST appear once in `entries` with a concise, natural UI translation in `locale`.',
  '3. Plain text ONLY: NEVER output HTML/XML tags (`<...>`), URLs/links, script/data URIs, or code fences (` ``` `). Do NOT add newline characters (`\\n` or `\\r`) unless `en` itself contains `\\n`.',
  '4. Placeholders: preserve every `{placeholder}` from `en` (`args`) with the EXACT same identifier name and EXACT same occurrence count (word order may adapt to `locale` grammar). Never translate placeholder names inside `{...}`, and never output unmatched `{` or `}`.',
  '5. Keep product and protocol names (`Summon`, `Summon Bot`, `Summon Hub`, `Webhook`, `Token`, `OAuth`, `Codex`, `Claude`, `Tauri`) accurate.',
].join('\n');

function buildTranslationMessages(locale, batchSpecs, timestamp = Date.now()) {
  const payload = {
    locale,
    items: batchSpecs.map(spec => ({
      key: spec.key,
      ...(spec.args.length ? { args: spec.args } : {}),
      en: spec.en,
    })),
  };
  return [
    { role: 'system', timestamp, content: UI_PACK_TRANSLATION_SYSTEM_PROMPT },
    { role: 'user', timestamp, content: [{ type: 'text', text: JSON.stringify(payload) }] },
  ];
}

function unwrapOuterJsonFence(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  const match = trimmed.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  return match ? match[1].trim() : trimmed;
}

function directUserTriggers(platform, targetRoomId, eventIds) {
  const triggers = [];
  if (!Array.isArray(eventIds)) return triggers;
  for (const eventId of eventIds) {
    if (typeof eventId !== 'string' || !eventId) continue;
    const msg = platform.room?.getMessage?.(eventId) || platform.store?.get?.('messages', eventId);
    if (!msg || msg.roomId !== targetRoomId || msg.senderId !== 'user') continue;
    if (msg.delegatedBy || msg.delegated_by) continue;
    if (msg.excludeFromContext || msg.foldedIntoRoomId || msg.detachedFromMessageId || msg.roomKickoff || msg.canvasDesign) continue;
    triggers.push({ id: eventId, sequence: msg.sequence });
  }
  return triggers;
}

function precheckRoomSendArguments(platform, targetRoomId, args) {
  const room = platform.store?.get?.('rooms', targetRoomId);
  if (!room) reject('room_not_found', `Room "${targetRoomId}" was not found`, 404);
  if (room.archivedAt) reject('room_archived', `Room "${targetRoomId}" is archived and read-only.`, 409);

  if (args.text !== undefined && (typeof args.text !== 'string' || args.text.length > 16000)) {
    reject('invalid_arguments', 'Message text must be a string up to 16000 characters', 400);
  }
  if (args.details !== undefined && args.details !== null && (typeof args.details !== 'string' || args.details.length > 64000)) {
    reject('invalid_arguments', 'Message details must be a string up to 64000 characters', 400);
  }
  if (args.correction_note !== undefined && args.correction_note !== null &&
      (typeof args.correction_note !== 'string' || args.correction_note.length > 16000)) {
    reject('invalid_arguments', 'Message correction_note must be a string up to 16000 characters', 400);
  }
  if ((Boolean(args.prompt) || args.awaiting_reply === true) && !String(args.text || '').trim()) {
    reject('invalid_arguments', 'Non-empty text is required when attaching prompt or setting awaiting_reply:true', 400);
  }
  if (Array.isArray(args.mentions)) {
    for (const rawMember of args.mentions) {
      const memberId = identity(rawMember).id;
      if (!Array.isArray(room.members) || !room.members.includes(memberId)) {
        reject('invalid_arguments', 'Mentioned member must belong to the current Room', 400);
      }
    }
  }
  if (args.reply_to !== undefined && args.reply_to !== null) {
    const replyId = idOf(args.reply_to, 'event');
    const parent = platform.room?.getMessage?.(replyId) || platform.store?.get?.('messages', replyId);
    if (!parent || parent.roomId !== targetRoomId) {
      reject('invalid_arguments', 'reply_to target must belong to the current Room', 400);
    }
  }
  if (args.supersedes !== undefined && args.supersedes !== null) {
    const supId = idOf(args.supersedes, 'event');
    const targetMsg = platform.room?.getMessage?.(supId) || platform.store?.get?.('messages', supId);
    if (!targetMsg || targetMsg.roomId !== targetRoomId) {
      reject('invalid_arguments', 'supersedes target must belong to the current Room', 400);
    }
  }
}

function resolveAuthorizedCallerModel(runtime, platform, inbox, context) {
  const bot = platform.getBot(context.actor.id);
  let binding = context.boundModel || null;
  if (!binding?.connection_id && context.origin?.run_id && inbox?.run) {
    binding = inbox.run(context.origin.run_id)?.binding?.model || null;
  }
  if (!binding?.connection_id) {
    const selection = platform.models?.resolveForBot?.(bot, 'conversation');
    if (!selection?.connection_id) {
      reject('model_binding_required', 'The Bot has no configured conversation model connection', 409);
    }
    const blocker = platform.modelAccessBlocker(context.actor, selection.connection_id);
    if (blocker) reject('connection_forbidden', blocker.message, 403);
    binding = bindModel(runtime.model, selection, 'conversation');
  }
  const blocker = platform.modelAccessBlocker(context.actor, binding.connection_id);
  if (blocker) reject('connection_forbidden', blocker.message, 403);
  const liveModel = boundModel(runtime.model, binding);
  return { binding, liveModel };
}

async function loadReusableEntriesFromAuthorizedPack({
  platform,
  context,
  accountKey,
  targetRoomId,
  locale,
  catalog,
  rawFileId,
  rawRevision,
  resolvedEntries,
}) {
  const reuseFileId = idOf(rawFileId, 'file');
  if (rawRevision !== undefined && (!Number.isSafeInteger(rawRevision) || rawRevision < 1)) {
    reject('invalid_revision', 'ui_pack.revision must be a positive integer', 400);
  }
  if (!platform.files?.canRead?.(reuseFileId, context)) {
    reject('ui_pack_reuse_forbidden', 'The referenced UI language pack file is unavailable or unauthorized', 403);
  }
  const packRec = platform.store?.get?.(UI_PACK_RECORDS, reuseFileId);
  const recMeta = normalizeUiPackMeta(packRec?.ui_pack);
  if (!packRec || !recMeta || packRec.file_id !== reuseFileId) {
    reject('ui_pack_reuse_forbidden', 'The referenced file is not a generated UI language pack record', 403);
  }
  if (packRec.account_key !== accountKey || packRec.room_id !== targetRoomId || recMeta.locale !== locale) {
    reject('ui_pack_reuse_forbidden', 'UI language pack reuse is strictly isolated by account, room, and locale', 403);
  }
  const revision = rawRevision ?? packRec.revision;
  if (!Number.isSafeInteger(revision) || revision < 1 || revision !== packRec.revision) {
    reject('ui_pack_reuse_forbidden', 'The referenced UI language pack revision does not match the authorized record', 403);
  }
  const source = { roomId: targetRoomId, messageId: packRec.message_id };
  platform.files.requireUiPackSource(reuseFileId, context, revision, source);
  const { file: storedFile } = platform.files.getProjection(reuseFileId, context, revision);
  const rawPayload = typeof storedFile.content === 'string'
    ? storedFile.content
    : (storedFile.blob_sha256 ? await platform.files.readBlob(storedFile.blob_sha256) : null);
  if (!rawPayload) {
    reject('ui_pack_reuse_invalid', 'The referenced UI language pack content is unavailable', 404);
  }
  platform.files.requireUiPackSource(reuseFileId, context, revision, source);
  const parsed = parseStrictJson(rawPayload);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      parsed.format !== 1 || parsed.version !== recMeta.version ||
      normalizeBcp47Locale(parsed.locale) !== locale || parsed.catalog !== recMeta.catalog ||
      !parsed.entries || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
    reject('ui_pack_reuse_invalid', 'The referenced UI language pack header does not match its record', 422);
  }
  for (const [key, item] of Object.entries(parsed.entries)) {
    if (catalog.protectedKeys.has(key)) continue;
    const spec = catalog.ordinaryEntries.get(key);
    if (!spec || !item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (item.rev !== spec.rev) continue;
    if (validateTranslatedEntryText(item.text, spec).ok) {
      resolvedEntries.set(key, { rev: spec.rev, text: item.text });
    }
  }
  return { fileId: reuseFileId, revision };
}

function loadValidatedStagedEntries({ platform, stagingId, accountKey, targetRoomId, locale, catalog, source, resolvedEntries }) {
  const staged = platform.store?.get?.(UI_PACK_STAGING_RECORDS, stagingId);
  if (!staged || typeof staged !== 'object' ||
      staged.account_key !== accountKey ||
      staged.room_id !== targetRoomId ||
      staged.locale !== locale ||
      staged.catalog !== catalog.catalog ||
      staged.source_file_id !== source.fileId || staged.source_revision !== source.revision ||
      !staged.entries || typeof staged.entries !== 'object' || Array.isArray(staged.entries)) {
    return;
  }
  for (const [key, item] of Object.entries(staged.entries)) {
    if (resolvedEntries.has(key) || catalog.protectedKeys.has(key)) continue;
    const spec = catalog.ordinaryEntries.get(key);
    if (!spec || !item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (item.rev !== spec.rev) continue;
    if (validateTranslatedEntryText(item.text, spec).ok) {
      resolvedEntries.set(key, { rev: spec.rev, text: item.text });
    }
  }
  return staged;
}

function planTranslationBatches(locale, pendingSpecs, liveModel, maxItems, progress) {
  const contextWindow = Number.isSafeInteger(liveModel.contextWindow) && liveModel.contextWindow > 0
    ? liveModel.contextWindow
    : 128_000;
  const outCandidates = [liveModel.outputTokenLimit, liveModel.maxTokens].filter(v => Number.isSafeInteger(v) && v > 0);
  const effectiveOutCap = outCandidates.length ? Math.min(...outCandidates) : 8192;
  const thinking = lowestThinkingLevel(liveModel) !== 'off';
  // Include both prompt messages, the JSON envelope and space for wire overhead.
  // Never round a small configured cap up to a larger, unsendable request.
  const candidate = (items, outputEstimate) => {
    const inputEstimate = contextTokens(buildTranslationMessages(locale, items), 1.25);
    const maxTokens = Math.max(0, Math.min(effectiveOutCap, 16_384, contextWindow - inputEstimate - 128));
    const reasoning = thinking ? Math.min(2048, Math.ceil(maxTokens * 0.35)) : 0;
    const fits = outputEstimate <= Math.floor((maxTokens - reasoning) * 0.8);
    return { items, outputEstimate, inputEstimate, maxTokens, fits };
  };
  const batches = [];
  let current = null;
  for (const spec of pendingSpecs) {
    const itemEstimate = Math.ceil((JSON.stringify(spec.key).length + JSON.stringify(spec.en).length * 2.8 + 8) / 2.4);
    const next = current && current.items.length < maxItems
      ? candidate([...current.items, spec], current.outputEstimate + itemEstimate)
      : null;
    if (next?.fits) {
      current = next;
      continue;
    }
    if (current) batches.push(current);
    current = candidate([spec], 8 + itemEstimate);
    if (!current.fits) {
      reject('ui_pack_entry_over_budget', 'A single UI entry exceeds the model budget. Increase the available output or context before continuing.', 422, {
        ...progress, key: spec.key, batch_index: batches.length, context_window: contextWindow,
        input_estimate: current.inputEstimate, output_estimate: current.outputEstimate,
        output_limit: effectiveOutCap, max_tokens: current.maxTokens,
      });
    }
  }
  if (current) batches.push(current);
  return batches;
}

function progressDetails(locale, catalogVersion, resolvedCount, totalCount, extra = {}) {
  return {
    locale,
    catalog: catalogVersion,
    resumable: resolvedCount > 0,
    staged_keys: resolvedCount,
    remaining_keys: Math.max(0, totalCount - resolvedCount),
    total_keys: totalCount,
    ...extra,
  };
}

export async function generateUiPack(runtime, args, context, callRecord, commitPack) {
  const platform = runtime?.platform;
  if (!platform || !runtime?.engine?.provider) {
    reject('runtime_unavailable', 'Bot runtime provider is unavailable for UI language pack generation', 503);
  }
  if (context?.actor?.kind !== 'bot') {
    reject('ui_pack_forbidden', 'Personal UI language packs must be generated by the Room main Bot conversation', 403);
  }
  if (context.session || context.conversation?.session_id || context.origin?.session_id ||
      context.conversation?.kind !== 'room' || context.conversation?.space?.kind !== 'room' ||
      context.conversation?.work_channel || context.conversation?.work_kind || context.workKind) {
    reject('ui_pack_main_chat_only', 'Personal UI language packs can only be generated in the Room main conversation', 403);
  }

  const targetRoomId = idOf(args.to, 'room');
  if (targetRoomId !== context.conversation.space.id) {
    reject('cross_room_send_forbidden', 'Personal UI language packs can only be generated and sent in the current Room', 403);
  }

  const inbox = runtime.inboxes?.get?.(context.actor.id) || null;
  const inboxConv = context.origin?.conversation_id ? inbox?.conversation?.(context.origin.conversation_id) : null;
  if (inboxConv && (inboxConv.kind !== 'room' || inboxConv.space?.kind !== 'room' ||
      inboxConv.space?.id !== targetRoomId || inboxConv.session_id || inboxConv.work_kind)) {
    reject('ui_pack_main_chat_only', 'Internal work channels and sessions cannot generate personal UI language packs', 403);
  }

  if (!platform.canParticipateInSpace(context.actor, { kind: 'room', id: targetRoomId }, { requireUnarchived: true })) {
    const targetRoom = platform.store?.get?.('rooms', targetRoomId);
    if (targetRoom?.archivedAt) reject('room_archived', `Room "${targetRoomId}" is archived and read-only.`, 409);
    reject('room_forbidden', `Bot is not an active member of room "${targetRoomId}".`, 403);
  }

  const triggers = directUserTriggers(platform, targetRoomId, context.origin?.event_ids);
  if (context.origin?.execution_provenance === 'autonomous' || !triggers.length) {
    reject(
      'ui_pack_user_request_required',
      'Personal UI language packs can only be generated when directly requested by the user in this Room',
      403,
    );
  }

  precheckRoomSendArguments(platform, targetRoomId, args);

  const rawUiPack = args.ui_pack;
  if (!rawUiPack || typeof rawUiPack !== 'object' || Array.isArray(rawUiPack)) {
    reject('invalid_arguments', 'send.message.ui_pack must be an object containing { locale }', 400);
  }
  const locale = normalizeBcp47Locale(rawUiPack.locale);
  if (!locale) {
    reject('invalid_locale', 'ui_pack.locale must be a valid BCP 47 language tag (e.g. "fr", "de", "es-419", "zh-Hant")', 400);
  }
  if (rawUiPack.revision !== undefined && rawUiPack.fileId === undefined) {
    reject('invalid_arguments', 'ui_pack.revision requires ui_pack.fileId', 400);
  }

  const catalog = loadUiPackCatalog({ releaseRoot: runtime.releaseRoot || platform.releaseRoot });
  const totalOrdinary = catalog.ordinaryEntries.size;
  const { binding: modelBinding, liveModel } = resolveAuthorizedCallerModel(runtime, platform, inbox, context);
  const dataRoot = runtime.dataRoot || platform.dataRoot;
  const accountKey = resolveWorkstationAccountKey(dataRoot);
  if (!accountKey) reject('account_unavailable', 'Cannot establish the current workstation account', 409);
  const scope = keyOf(accountKey, targetRoomId, locale, catalog.catalog);

  const verifyLiveAuthority = () => {
    if (context.signal?.aborted) reject('cancelled', 'UI language pack generation was interrupted', 409);
    if (runtime.closed) reject('runtime_closed', 'Bot runtime is closing', 503);
    if (runtime.gate?.draining || platform.draining) {
      reject('updating', 'UI language pack generation is paused during the update window', 503);
    }
    platform.assertRunAllowed(context);
    if (!platform.canParticipateInSpace(context.actor, { kind: 'room', id: targetRoomId }, { requireUnarchived: true })) {
      reject('room_forbidden', 'Room membership or archive state changed during generation', 403);
    }
    const blocker = platform.modelAccessBlocker(context.actor, modelBinding.connection_id);
    if (blocker) reject('connection_forbidden', blocker.message, 403);
    const verifiedModel = boundModel(runtime.model, modelBinding);
    if (resolveWorkstationAccountKey(dataRoot) !== accountKey) {
      reject('account_changed', 'Workstation account changed during UI language pack generation', 409);
    }
    return verifiedModel;
  };

  verifyLiveAuthority();

  if (inFlightUiPacks.has(scope)) {
    reject('ui_pack_in_progress', `A "${locale}" UI language pack is already being generated in this Room`, 409);
  }
  inFlightUiPacks.add(scope);

  try {
    const resolvedEntries = new Map();

    const source = rawUiPack.fileId != null
      ? await loadReusableEntriesFromAuthorizedPack({
        platform,
        context,
        accountKey,
        targetRoomId,
        locale,
        catalog,
        rawFileId: rawUiPack.fileId,
        rawRevision: rawUiPack.revision,
        resolvedEntries,
      })
      : { fileId: null, revision: null };

    const stagingId = keyOf(accountKey, targetRoomId, locale, catalog.catalog, source.fileId, source.revision);
    const staged = loadValidatedStagedEntries({
      platform,
      stagingId,
      accountKey,
      targetRoomId,
      locale,
      catalog,
      source,
      resolvedEntries,
    });

    const pendingSpecs = [];
    for (const spec of catalog.ordinaryEntries.values()) {
      if (!resolvedEntries.has(spec.key)) pendingSpecs.push(spec);
    }

    // One request per account, room, locale and catalog. Translations are
    // source-specific, but changing the source cannot buy another attempt.
    const request = {
      id: keyOf('await_user', scope),
      room_id: targetRoomId,
      trigger_ids: triggers.map(trigger => trigger.id),
      trigger_sequence: triggers.reduce((latest, trigger) => Math.max(latest, trigger.sequence ?? 0), 0),
      staging_id: stagingId,
    };
    const previous = platform.store.get(UI_PACK_STAGING_RECORDS, request.id);
    const progress = progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary);
    if (previous && !triggers.some(({ id, sequence }) =>
      !previous.trigger_ids.includes(id) && sequence > previous.trigger_sequence)) {
      if (previous.state === 'delivered') {
        reject('ui_pack_already_delivered', 'This user request has already received a language pack.', 409);
      }
      // Only a fully validated, undelivered pack for the same request can
      // repeat delivery without a new user event (e.g. a sequence conflict).
      if (pendingSpecs.length || previous.staging_id !== stagingId || previous.trigger_sequence !== request.trigger_sequence) {
        reject('ui_pack_resume_required', 'Wait for a new direct user request before resuming translation.', 409, progress);
      }
    }

    if (pendingSpecs.length > 0) {
      const last = staged?.truncation;
      const maxItems = Number.isSafeInteger(staged?.max_batch_items) && staged.max_batch_items > 0
        ? Math.min(MAX_ITEMS_PER_BATCH, staged.max_batch_items) : MAX_ITEMS_PER_BATCH;
      const batches = planTranslationBatches(locale, pendingSpecs, liveModel, maxItems, progress);
      if (last?.item_count === 1 && last.first_key === pendingSpecs[0].key &&
          last.connection_id === modelBinding.connection_id && last.model_id === modelBinding.model_id &&
          batches[0].maxTokens <= last.max_tokens) {
        reject('ui_pack_entry_over_budget', 'A single entry was truncated. Increase output capacity before continuing.', 422,
          { ...progress, key: last.first_key, output_limit: last.max_tokens });
      }
      const saveStage = (truncation = null) => platform.store.save(UI_PACK_STAGING_RECORDS, {
        id: stagingId,
        format: 1,
        account_key: accountKey,
        room_id: targetRoomId,
        locale,
        catalog: catalog.catalog,
        source_file_id: source.fileId,
        source_revision: source.revision,
        entries: Object.fromEntries(resolvedEntries),
        max_batch_items: truncation?.next_batch_size ?? maxItems,
        truncation,
        updated_at: new Date().toISOString(),
      });
      const batchReasoning = lowestThinkingLevel(liveModel);
      const callId = callRecord?.id || randomUUID();

      for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
        const currentModel = verifyLiveAuthority();
        const { items: batch, inputEstimate, maxTokens: batchMaxOutputTokens } = batches[batchIdx];
        const reportProgress = () => {
          try {
            runtime.presence?.setLiveActivity?.(context.actor.id, targetRoomId, {
              phase: 'tool',
              text: `正在生成个人界面语言包（${locale} · ${batchIdx + 1}/${batches.length}）`,
              ui_hint: { kind: 'ui_pack', locale, done: resolvedEntries.size, total: totalOrdinary },
              ...(context.origin?.conversation_id ? {
                conversation_id: context.origin.conversation_id,
                execution_ref: { kind: 'conversation', id: context.origin.conversation_id },
              } : {}),
            });
          } catch {}
        };
        reportProgress();

        const messages = buildTranslationMessages(locale, batch);
        const reserveTokens = inputEstimate + batchMaxOutputTokens;
        const batchId = `${callId}:uipack:${batchIdx}`;
        const batchController = new AbortController();
        const batchSignal = context.signal
          ? AbortSignal.any([context.signal, batchController.signal])
          : batchController.signal;

        let lease = null;
        let leaseSettled = false;
        const settleLease = payload => {
          if (lease && !leaseSettled) {
            leaseSettled = true;
            try { lease.finish(payload); } catch {}
          }
        };

        let answer;
        try {
          // Claim once, after preflight and before the first lease. This
          // survives every stream, parsing, validation and delivery failure.
          if (batchIdx === 0) platform.store.save(UI_PACK_STAGING_RECORDS, { ...request, state: 'attempted' });
          lease = platform.acquireModel(context, {
            id: batchId,
            reserve_tokens: reserveTokens,
            problem_id: targetRoomId,
            purpose: 'ui_pack',
            priority: 'foreground',
            connection_id: modelBinding.connection_id,
            call_id: callId,
          });
          const stream = runtime.engine.provider.stream(currentModel, { messages }, {
            signal: batchSignal,
            maxTokens: batchMaxOutputTokens,
            reasoning: batchReasoning,
            cacheSessionId: `ui-pack:${callId}:b${batchIdx}`,
            beforeFetch: () => {
              batchSignal.throwIfAborted();
              verifyLiveAuthority();
            },
            usageContext: {
              purpose: 'ui_pack',
              botId: context.actor.id,
              roomId: targetRoomId,
              sessionId: `ui-pack:${callId}`,
              runId: context.origin?.run_id || callId,
              chargeAccount: 'host',
              ...(lease?.id ? { hostUsageId: lease.id } : {}),
              submittedBy: context.submitted_by || context.actor,
            },
          });
          answer = await stream.result();
          const usageTokens = Number(answer?.usage?.totalTokens ?? ((answer?.usage?.input || 0) + (answer?.usage?.output || 0)))
            || (answer?.generationBudget?.input != null && answer?.generationBudget?.output != null
              ? answer.generationBudget.input + answer.generationBudget.output
              : undefined);
          const pricingKnown = answer?.generationBudget?.pricingKnown;
          const rawCost = pricingKnown === false
            ? null
            : (answer?.generationBudget?.costUsd !== undefined
                ? answer.generationBudget.costUsd
                : (answer?.usage?.cost?.total ?? answer?.usage?.cost ?? null));
          const measuredCostUsd = rawCost !== null && rawCost !== undefined && Number.isFinite(Number(rawCost)) && Number(rawCost) >= 0
            ? Number(rawCost)
            : undefined;
          settleLease({
            ...(usageTokens !== undefined ? { tokens: usageTokens } : {}),
            ...(measuredCostUsd !== undefined ? { cost_usd: measuredCostUsd } : { cost_unknown: true }),
            outcome: answer?.stopReason || 'unknown',
          });
        } finally {
          settleLease({ outcome: batchSignal.aborted ? 'aborted' : 'failed', cost_unknown: true });
        }

        if (batchSignal.aborted || answer?.stopReason === 'aborted') {
          reject(
            'cancelled',
            'UI language pack generation was stopped; validated batches are staged locally and can be resumed on user request.',
            409,
            progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary),
          );
        }
        if (answer?.stopReason === 'length') {
          const position = {
            batch_index: batchIdx, first_key: batch[0].key, item_count: batch.length,
            next_batch_size: Math.max(1, Math.floor(batch.length / 2)), max_tokens: batchMaxOutputTokens,
          };
          saveStage({
            ...position, connection_id: modelBinding.connection_id, model_id: modelBinding.model_id,
          });
          reject(
            'ui_pack_batch_truncated',
            batch.length === 1
              ? 'One entry was truncated. No pack was sent. Increase output capacity before requesting continuation.'
              : 'Translation was truncated. No pack was sent. A new user request will resume with smaller batches.',
            502,
            progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, { ...position, resumable: true }),
          );
        }
        if (answer?.providerFault?.code) {
          reject(
            answer.providerFault.code,
            answer.errorMessage || 'Model request failed during UI language pack translation; validated batches remain staged for continuation.',
            answer.providerFault.http_status || (answer.providerFault.code === 'quota_exhausted' ? 402 : 502),
            progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary),
          );
        }
        if (answer?.transportFailure || answer?.stopReason === 'error') {
          reject(
            'ui_pack_generation_failed',
            answer?.errorMessage || 'Model stream failed during UI language pack translation; validated batches remain staged for continuation.',
            502,
            progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, { batch_index: batchIdx }),
          );
        }

        const rawResponseText = (answer?.content || [])
          .filter(part => part?.type === 'text' && typeof part.text === 'string')
          .map(part => part.text)
          .join('')
          .trim();
        if (!rawResponseText) {
          reject(
            'ui_pack_empty_response',
            'Model returned an empty translation batch; no partial pack was sent.',
            502,
            progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, { batch_index: batchIdx }),
          );
        }

        let parsedBatch;
        try {
          parsedBatch = parseStrictJson(unwrapOuterJsonFence(rawResponseText));
        } catch (parseErr) {
          reject(
            parseErr?.code || 'ui_pack_invalid_batch_json',
            `Translation batch JSON failed strict validation (${parseErr?.message || 'invalid JSON'}); no partial pack was sent.`,
            422,
            progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, { batch_index: batchIdx }),
          );
        }

        if (!parsedBatch || typeof parsedBatch !== 'object' || Array.isArray(parsedBatch)) {
          reject(
            'ui_pack_invalid_batch_json',
            'Translation batch root must be a JSON object',
            422,
            progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, { batch_index: batchIdx }),
          );
        }
        const entriesMap = (
          parsedBatch.entries && typeof parsedBatch.entries === 'object' &&
          !Array.isArray(parsedBatch.entries) && Object.keys(parsedBatch).length === 1
        ) ? parsedBatch.entries : parsedBatch;

        const batchKeySet = new Set(batch.map(s => s.key));
        const returnedKeys = Object.keys(entriesMap);
        for (const retKey of returnedKeys) {
          if (catalog.protectedKeys.has(retKey) || !batchKeySet.has(retKey)) {
            reject(
              'ui_pack_unexpected_key',
              `Translation batch returned unexpected or protected key "${retKey}"`,
              422,
              progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, { key: retKey, batch_index: batchIdx }),
            );
          }
        }

        const validatedBatch = [];
        for (const spec of batch) {
          if (!Object.hasOwn(entriesMap, spec.key)) {
            reject(
              'ui_pack_missing_key',
              `Translation batch omitted required key "${spec.key}"`,
              422,
              progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, { key: spec.key, batch_index: batchIdx }),
            );
          }
          const rawEntry = entriesMap[spec.key];
          const text = typeof rawEntry === 'string'
            ? rawEntry
            : (rawEntry && typeof rawEntry === 'object' && !Array.isArray(rawEntry) && typeof rawEntry.text === 'string'
                ? rawEntry.text
                : null);
          const check = validateTranslatedEntryText(text, spec);
          if (!check.ok) {
            reject(
              'ui_pack_entry_validation_failed',
              `Translated key "${spec.key}" failed plain-text/placeholder validation (${check.reason})`,
              422,
              progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary, {
                key: spec.key,
                reason: check.reason,
                batch_index: batchIdx,
              }),
            );
          }
          validatedBatch.push([spec.key, { rev: spec.rev, text }]);
        }

        for (const [k, v] of validatedBatch) {
          resolvedEntries.set(k, v);
        }
        saveStage();
        reportProgress();
      }
    }

    // Final full-catalog verification before re-checking authority & committing file transaction.
    if (resolvedEntries.size !== totalOrdinary) {
      reject(
        'ui_pack_incomplete_keyset',
        `Personal UI language pack is incomplete (${resolvedEntries.size}/${totalOrdinary} ordinary keys verified)`,
        422,
        progressDetails(locale, catalog.catalog, resolvedEntries.size, totalOrdinary),
      );
    }

    const finalEntries = {};
    for (const [key, spec] of catalog.ordinaryEntries.entries()) {
      if (catalog.protectedKeys.has(key)) {
        reject('ui_pack_protected_key_leak', `Protected key "${key}" cannot be included in a personal language pack`, 500);
      }
      const item = resolvedEntries.get(key);
      if (!item || item.rev !== spec.rev) {
        reject('ui_pack_revision_mismatch', `Entry "${key}" revision does not match current catalog`, 422);
      }
      const check = validateTranslatedEntryText(item.text, spec);
      if (!check.ok) {
        reject('ui_pack_entry_validation_failed', `Entry "${key}" failed final validation (${check.reason})`, 422);
      }
      Object.defineProperty(finalEntries, key, {
        value: { rev: spec.rev, text: item.text },
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    verifyLiveAuthority();

    const version = randomUUID();
    const fileId = randomUUID();
    const uiPackMeta = {
      format: 1,
      version,
      locale,
      catalog: catalog.catalog,
    };
    const packPayload = {
      format: 1,
      version,
      locale,
      catalog: catalog.catalog,
      entries: finalEntries,
    };
    const jsonText = JSON.stringify(packPayload);
    const jsonBytes = Buffer.byteLength(jsonText, 'utf8');
    if (!jsonBytes || jsonBytes > MAX_UI_PACK_JSON_BYTES) {
      reject('ui_pack_too_large', `Generated UI language pack size (${jsonBytes} bytes) exceeds limit`, 413);
    }
    parseStrictJson(jsonText);

    // Full reuse skips the lease. Hold the scope until the synchronous send
    // transaction either records verified delivery or rolls back.
    if (!pendingSpecs.length) platform.store.save(UI_PACK_STAGING_RECORDS, { ...request, state: 'ready' });
    return commitPack({
      request,
      version,
      fileId,
      path: `ui-packs/${version}.json`,
      roomId: targetRoomId,
      accountKey,
      connectionId: modelBinding.connection_id,
      locale,
      catalog: catalog.catalog,
      uiPackMeta,
      jsonText,
      stagingId,
    });
  } finally {
    inFlightUiPacks.delete(scope);
  }
}
