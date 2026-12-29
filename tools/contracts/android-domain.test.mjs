import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const directory = new URL('../../android/app/src/main/java/org/lin0/relay/', import.meta.url);
const source = readdirSync(directory).filter(file => file.endsWith('.kt'))
  .map(file => readFileSync(new URL(file, directory), 'utf8')).join('\n');

test('room playbook preserves edits on refresh and re-reads after a write conflict', () => {
  assert.match(source, /LaunchedEffect\(roomID, store\.protocolReady, room\?\.isProjectPlaybookRoom\)/);
  assert.match(source, /if \(preserveDirty && dirty\) return/);
  assert.match(source, /LaunchedEffect\(playbookRevision\)[\s\S]{0,250}loadPlaybook\(silent = true, preserveDirty = true\)/);
  assert.match(source, /"expected_mtime_ms" to SummonJson\.Num\(it\)[\s\S]{0,190}store\.request\(playbookPath, "PUT"/);
  assert.match(source, /failure\.status == 409[\s\S]{0,100}loadPlaybook\(silent = true, preserveDirty = false\)/);
});

test('Bot profile loads once when ready, protects lead settings and keeps room webhooks live', () => {
  const bot = readFileSync(new URL('BotDetailsScreen.kt', directory), 'utf8');
  assert.match(bot, /LaunchedEffect\(botID, store\.protocolReady\)\s*\{\s*if \(current != null\) return@LaunchedEffect/);
  assert.match(bot, /if \(store\.protocolReady\) SummonBot\.parse\(store\.read\(SummonReference\("bot", botID\)\)\)/);
  assert.match(bot, /AvatarPicker\(avatar, showSummonPreset = isLead\)/);
  assert.match(bot, /if \(!isLead\) \{\s*if \(instructions != [^\n]+put\("instructions"[^\n]+\s*if \(duty != [^\n]+put\("public_duty"/);
  assert.match(bot, /!isLead && it\.isGroup && !it\.isArchived && botID in it\.members/);
  assert.doesNotMatch(bot, /GetContent|PickVisualMedia|avatarFromUri|模型策略/);
  assert.match(source, /LaunchedEffect\(roomID, store\.protocolReady\)\s*\{\s*if \(store\.protocolReady\) reload\(\)/);
  assert.match(source, /store\.updateRoomWebhook\(roomID, hook\.id, enabled\)\s*reload\(\)/);
  assert.match(source, /store\.deleteRoomWebhook\(roomID, hook\.id\)\s*reload\(\)/);
});

test('field commands refresh diagnostics only after their mutation', () => {
  for (const action of ['confirm', 'pause', 'resume', 'revoke']) {
    const pair = 'store.actOnMandate(id, "' + action + '", version) store.loadFieldOverview()';
    assert.ok(source.replace(/\s+/g, ' ').includes(pair), action);
  }
});

test('subscription polling follows login identity and state and cancels with composition', () => {
  assert.match(source, /LaunchedEffect\((?:\w+\.)?login\["id"\]\.stringValue, (?:\w+\.)?login\["status"\]\.stringValue\)/);
  assert.match(source, /while \(isActive\)\s*\{\s*delay\(2000\)[\s\S]{0,300}result\["status"\]\.stringValue !in listOf\("starting", "waiting"\)/);
  assert.match(source, /result\["status"\]\.stringValue == "completed"[\s\S]{0,60}reload\(\)[\s\S]{0,300}CancellationException\) throw e/);
  assert.match(source, /LaunchedEffect\(store\.hostExperienceRevision\)[\s\S]{0,200}reloadHostExperience\(preserveDirty = true\)/);
});

test('route edits preserve merge semantics and the split between connection and model', () => {
  assert.match(source, /choiceKey\.split\("\|\|", limit = 2\)/);
  assert.match(source, /"thinking_level" to SummonJson\.Null/);
  assert.match(source, /"roleRouting" to SummonJson\.Obj\(next\), "merge" to SummonJson\.Bool\(true\)/);
});

test('mobile removes execution detail page and keeps pending prompt refresh in chat dock', () => {
  assert.doesNotMatch(source, /ExecutionDetailScreen/);
  const dock = readFileSync(new URL('ChatDock.kt', directory), 'utf8');
  const mobile = JSON.parse(readFileSync(new URL('../../web/frontend/i18n/mobile.json', import.meta.url), 'utf8'));
  assert.ok(dock.includes('Text(tr("mobile.prompt.syncing_banner"),'));
  assert.equal(mobile['mobile.prompt.syncing_banner']['zh-Hans'], '待处理确认正在同步，点击刷新查看');
  assert.match(source, /store\.errorMessage\?\.takeIf\(String::isNotBlank\)/);
  assert.match(source, /effectiveDeliveryMetas/);
});
