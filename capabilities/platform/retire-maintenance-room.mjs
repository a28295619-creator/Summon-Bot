import { existsSync, lstatSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { botStateDbPath } from '../bot-management/folders.mjs';
import { summonHubRoomId } from '../bot-management/roles.mjs';
import { roomWorkspaceDir } from './project-workspaces.mjs';

// Only the old room owns these records. Its lead, attached workspace, credentials,
// user files and the other conversations belonging to that lead must survive.
const room = 'room-default-bot-maintenance';
const ids = (db, query, ...params) => db.prepare(query).all(...params).map(row => row.id);
const list = values => JSON.stringify([...new Set(values.filter(Boolean))]);
const hasTable = (db, name) => db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name);

function clearArchive(path, fn) {
  const file = join(dirname(path), 'archive.sqlite');
  if (!existsSync(file)) return;
  const archive = new DatabaseSync(file);
  try {
    archive.exec('BEGIN IMMEDIATE');
    fn(archive);
    archive.exec('COMMIT');
  } finally {
    archive.close();
  }
}

function clearBot(path, sessions, events, conversationIds) {
  if (!existsSync(path)) return;
  const db = new DatabaseSync(path);
  try {
    if (!hasTable(db, 'records')) return;
    db.exec('BEGIN IMMEDIATE');
    const conversations = list([...conversationIds, ...ids(db, `
      SELECT id FROM records WHERE kind='conversation' AND (
        json_extract(data,'$.space.id')=? OR json_extract(data,'$.origin_room.id')=?
        OR json_extract(data,'$.session_id') IN (SELECT value FROM json_each(?)))`, room, room, sessions)]);
    const runs = list(ids(db, `SELECT id FROM records WHERE kind='run'
      AND json_extract(data,'$.conversation_id') IN (SELECT value FROM json_each(?))`, conversations));
    const inbox = list([...events, ...ids(db, `SELECT id FROM records WHERE kind='inbox-event'
      AND (json_extract(data,'$.event.roomId')=? OR json_extract(data,'$.event.space.id')=?)`, room, room)]);
    clearArchive(path, archive => {
      if (hasTable(archive, 'archived_transcript_entries')) {
        archive.prepare('DELETE FROM archived_transcript_entries WHERE run_id IN (SELECT value FROM json_each(?))').run(runs);
      }
    });
    if (hasTable(db, 'transcript_entries')) {
      db.prepare('DELETE FROM transcript_entries WHERE run_id IN (SELECT value FROM json_each(?))').run(runs);
    }
    db.prepare(`DELETE FROM records WHERE
      (kind='conversation' AND id IN (SELECT value FROM json_each(?)))
      OR (kind='run' AND id IN (SELECT value FROM json_each(?)))
      OR (kind='inbox-event' AND id IN (SELECT value FROM json_each(?)))
      OR (kind='fast-read' AND id=?)
      OR json_extract(data,'$.room_id')=?
      OR json_extract(data,'$.conversation_id') IN (SELECT value FROM json_each(?))
      OR json_extract(data,'$.run_id') IN (SELECT value FROM json_each(?))
      OR json_extract(data,'$.event_id') IN (SELECT value FROM json_each(?))
      OR json_extract(data,'$.session_id') IN (SELECT value FROM json_each(?))`)
      .run(conversations, runs, inbox, room, room, conversations, runs, inbox, sessions);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

// Run before recovery opens Bot stores. Commit the room deletion last, so a
// failed upgrade can resume from the same IDs without touching another room.
export function retireMaintenanceRoom(store, dataRoot) {
  const old = store.get('rooms', room);
  const onboarding = store.get('platform-settings', 'onboarding');
  if (!old && onboarding?.roomId !== room) return;
  store.transaction(() => {
    if (onboarding?.roomId === room) store.save('platform-settings', { id: 'onboarding', roomId: summonHubRoomId });
    if (!old) return;
    const { db } = store;
    const sessions = list(ids(db, `SELECT id FROM records WHERE kind='platform-sessions' AND
      (json_extract(data,'$.origin_room.id')=? OR json_extract(data,'$.space.id')=?)`, room, room));
    const conversations = db.prepare(`SELECT id, json_extract(data,'$.bot_id') bot FROM records
      WHERE kind='platform-conversations' AND (json_extract(data,'$.space.id')=?
        OR json_extract(data,'$.origin_room.id')=? OR json_extract(data,'$.session_id') IN (SELECT value FROM json_each(?)))`)
      .all(room, room, sessions);
    const conversationIds = conversations.map(row => row.id);
    const events = ids(db, `SELECT id FROM records WHERE kind IN ('messages','platform-events') AND (
      json_extract(data,'$.roomId')=? OR json_extract(data,'$.space.id')=?
      OR json_extract(data,'$.session_id') IN (SELECT value FROM json_each(?))
      OR (kind='messages' AND json_extract(data,'$.roomId')=? AND json_extract(data,'$.senderId')='system'
        AND json_extract(data,'$.card.source_room_id')=?))`,
      room, room, sessions, summonHubRoomId, room);
    const bots = new Set([...(old.members || []), ...conversations.map(row => row.bot)]);
    for (const bot of bots) {
      if (bot && bot !== 'user') clearBot(botStateDbPath(dataRoot, bot), sessions, events, conversationIds);
    }
    const calls = list(ids(db, `SELECT id FROM records WHERE kind IN ('platform-calls','session-operations') AND (
      json_extract(data,'$.origin.conversation_id') IN (SELECT value FROM json_each(?))
      OR json_extract(data,'$.session_id') IN (SELECT value FROM json_each(?))
      OR json_extract(data,'$.target.id') IN (SELECT value FROM json_each(?))
      OR json_extract(data,'$.target.id')=? OR json_extract(data,'$.result.room_id')=?)`,
      list(conversationIds), sessions, sessions, room, room));
    clearArchive(store.path, archive => {
      if (hasTable(archive, 'archived_records')) {
        archive.prepare(`DELETE FROM archived_records WHERE kind IN ('platform-calls','session-operations')
          AND id IN (SELECT value FROM json_each(?))`).run(calls);
      }
    });
    const remove = db.prepare('DELETE FROM records WHERE kind=? AND id IN (SELECT value FROM json_each(?))');
    remove.run('platform-calls', calls);
    remove.run('session-operations', calls);
    remove.run('platform-sessions', sessions);
    remove.run('platform-conversations', list(conversationIds));
    remove.run('messages', list(events));
    remove.run('platform-events', list(events));
    if (hasTable(db, 'recent_settled_deliveries')) {
      db.prepare('DELETE FROM recent_settled_deliveries WHERE event_id IN (SELECT value FROM json_each(?))').run(list(events));
    }
    if (hasTable(db, 'recent_settled_waits')) {
      db.prepare('DELETE FROM recent_settled_waits WHERE call_id IN (SELECT value FROM json_each(?))').run(calls);
    }
    db.prepare(`DELETE FROM records WHERE kind NOT IN ('rooms','platform-settings','platform-bots','platform-access',
      'platform-workspaces','platform-sessions','platform-conversations','platform-calls','session-operations','messages') AND (
        id=? OR json_extract(data,'$.room_id')=? OR json_extract(data,'$.roomId')=?
        OR json_extract(data,'$.rule.room')=? OR json_extract(data,'$.space.id')=?
        OR (kind IN ('platform-client-calls','platform-waits') AND json_extract(data,'$.call_id') IN (SELECT value FROM json_each(?)))
        OR (kind='platform-deliveries' AND json_extract(data,'$.event_id') IN (SELECT value FROM json_each(?))))`)
      .run(room, room, room, room, room, calls, list(events));
    store.remove('rooms', room);
  });

  // Remove the empty generated scaffolding only. Never recurse into user files.
  const dir = roomWorkspaceDir(dataRoot, room);
  if (!existsSync(dir) || lstatSync(dir).isSymbolicLink()) return;
  for (const path of [join(dir, 'artifacts'), join(dir, 'docs'), join(dir, 'refs'), dir]) {
    try { if (!lstatSync(path).isSymbolicLink()) rmdirSync(path); } catch { /* absent, non-empty or in use */ }
  }
}
