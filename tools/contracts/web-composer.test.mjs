import assert from 'node:assert/strict';
import test from 'node:test';
import { page } from './web-page.mjs';

function element() {
  const classes = new Set(), attributes = new Map(), listeners = new Map();
  return {
    dataset: {}, value: '', innerHTML: '', isConnected: true, listeners, classes, attributes,
    classList: {
      toggle: (name, active) => active ? classes.add(name) : classes.delete(name),
      remove: (...names) => names.forEach(name => classes.delete(name)),
    },
    setAttribute: (name, value) => attributes.set(name, value),
    style: { setProperty() {}, getPropertyValue: () => '' },
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener(name, fn) { if (fn === listeners.get(name)) listeners.delete(name); },
    querySelector: () => null, querySelectorAll: () => [], contains: () => false,
    replaceWith() {}, remove() {},
  };
}

function viewport() {
  return Object.assign(element(), {
    scrollTop: 0, scrollHeight: 900, clientHeight: 300, parentElement: element(),
    getBoundingClientRect: () => ({ top: 10, right: 300 }), insertBefore() {},
  });
}

// Retain the actual prompt inputs and treat the markup between them as opaque
// siblings. Moving a sibling must not replace a focused input or its live value.
function promptRegion(html = '') {
  const children = [];
  const region = {
    childNodes: children,
    get firstChild() { return children[0]; },
    get innerHTML() { return children.map(child => child.html).join(''); },
    contains: node => children.includes(node),
    querySelectorAll: selector => children.filter(child => child.matches?.(selector)),
    insertBefore(node, before) {
      node.remove();
      children.splice(before ? children.indexOf(before) : children.length, 0, node);
      node.parentNode = this;
    },
    appendChild(node) { this.insertBefore(node, null); },
    replaceChildren(fragment) {
      for (const node of [...children]) node.remove();
      for (const node of [...fragment.childNodes]) this.appendChild(node);
    },
  };
  for (const [i, part] of html.split(/(<input\b[^>]*class="prompt-custom-input"[^>]*>)/).entries()) {
    if (!part) continue;
    const node = {
      html: part, parentNode: region,
      remove() {
        const siblings = this.parentNode.childNodes;
        siblings.splice(siblings.indexOf(this), 1);
        this.parentNode = null;
      },
      get previousSibling() { const list = this.parentNode.childNodes; return list[list.indexOf(this) - 1]; },
      get nextSibling() { const list = this.parentNode.childNodes; return list[list.indexOf(this) + 1]; },
    };
    if (i % 2) {
      const attrs = new Map([...part.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
      Object.assign(node, {
        nodeName: 'INPUT', value: attrs.get('value'), disabled: /\sdisabled\b/.test(part),
        matches: selector => selector.split(',').some(s => s.trim() === '.prompt-custom-input'),
        getAttributeNames: () => [...attrs.keys()], hasAttribute: key => attrs.has(key),
        getAttribute: key => attrs.get(key) ?? null, setAttribute: (key, value) => attrs.set(key, value),
        removeAttribute: key => attrs.delete(key),
      });
    }
    children.push(node);
  }
  return region;
}

// Keep persistent node references across patches. Templates expose their generated HTML
// so these tests can check message contents without starting a browser or web server.
async function chatPage() {
  const fixture = await page();
  const { context } = fixture;
  context.SummonAvatars = { defaults: () => ({ color: '#222' }), normalize: v => v, render: () => '<i></i>' };
  context.removeEventListener = () => {};
  context.requestAnimationFrame = () => 1;
  context.cancelAnimationFrame = () => {};
  context.document.createElement = tag => {
    assert.equal(tag, 'template');
    return { set innerHTML(html) {
      this.content = promptRegion(html);
      this.content.firstElementChild = html ? { ...element(), html } : null;
    } };
  };
  const main = {
    dataset: {}, querySelector: () => main.firstElementChild?._refs.messages,
    set innerHTML(html) {
      const layout = element();
      if (html.includes('data-persistent-draft')) layout.dataset.persistentDraft = '1';
      else {
        layout.dataset = {
          persistentChat: '1', roomId: fixture.room.id, archived: String(!!fixture.room.archived_at),
          ready: String(fixture.ui.messagesRoomId === fixture.room.id),
        };
      }
      layout.querySelector = selector => {
        if (selector === '.messages') return viewport();
        if (selector === '.prompts-host' || selector === '.composer-banners') return promptRegion();
        if (selector.startsWith(':scope') || (selector === '#message-input' && fixture.room.archived_at)) return null;
        return element();
      };
      this.firstElementChild = layout;
      this.html = html;
    },
  };
  function patch() {
    context.mountOrPatchChat(main, 'test');
    return main.firstElementChild._refs;
  }
  return { ...fixture, main, patch };
}

test('persistent chat transitions from loading to ready, then remounts on archive', async () => {
  const { patch, ui, state, room, main } = await chatPage();
  const refs = patch();
  assert.match(refs.messages._keyedMap.get('empty').el.html, /正在读取/);
  const tracker = refs.messages._summonChatScroll;
  ui.messagesRoomId = room.id;
  ui.protocolReady = true;
  state.modelSettings = { activeId: null };
  ui.historyCursor = 'older';
  assert.equal(patch(), refs);
  assert.match(refs.messages._keyedMap.get('empty').el.html, /还没有消息/);
  assert.ok(refs.messages._keyedMap.has('preamble:model'));
  assert.ok(refs.messages._keyedMap.has('preamble:history'));
  room.archived_at = '2026-01-01';
  const archived = patch();
  assert.notEqual(archived, refs);
  assert.equal(tracker.stopped, true);
  assert.match(main.html, /restore-room/);
  assert.doesNotMatch(main.html, /message-form/);
});

test('grouping includes the two minute boundary, hides internal messages and attaches them only to the last task reply', async () => {
  const { patch, ui, room } = await chatPage();
  ui.messagesRoomId = room.id;
  const msg = (id, time, fields) => ({
    id, taskId: 'task', roomId: room.id, createdAt: '2026-01-10T' + time + 'Z', senderId: 'system', content: id, ...fields,
  });
  ui.messages = [
    msg('a', '12:00:00'), msg('internal', '12:01:00', { internalOnly: true, details: 'handoff' }),
    msg('b', '12:02:00'), msg('c', '12:04:01'), msg('answer', '12:04:02', { promptResponse: { id: 'q' } }),
  ];
  const map = patch().messages._keyedMap;
  assert.equal(map.has('msg:internal'), false);
  assert.equal(map.has('msg:answer'), false);
  assert.match(map.get('msg:b').el.html, /continuation/);
  assert.doesNotMatch(map.get('msg:b').el.html, /msg-task-handoffs/);
  assert.doesNotMatch(map.get('msg:c').el.html, /continuation/);
  assert.match(map.get('msg:c').el.html, /handoff/);
  const first = map.get('msg:a').el, last = map.get('msg:c').el;
  ui.messages[3].content = 'changed';
  patch();
  assert.equal(map.get('msg:a').el, first);
  assert.notEqual(map.get('msg:c').el, last);
});

test('draft group picker lists only writable projects and preserves an IME edit while busy', async () => {
  const { patch, ui, state, context, key } = await chatPage();
  ui.creatingRoom = true;
  ui.menu = 'draft-workspace';
  state.workspaces = [{ id: 'w', name: '<Team>', path: 'folder' }, { id: 'r', name: 'Private', write: false }];
  ui.draftWorkspaceId = 'w';
  context.SummonHub.state = { activeNodeId: 'node' };
  context.SummonHub.onlineNodes = () => [{ id: 'node', name: 'Desk', isLocal: true }, { id: 'two', name: 'Other' }];
  const draft = patch();
  assert.match(draft.wsSlot.innerHTML, /&lt;Team&gt;/);
  assert.doesNotMatch(draft.wsSlot.innerHTML, /Private/);
  assert.match(draft.wsSlot.innerHTML, /selected>Desk（本机）/);
  draft.input._composing = true;
  draft.input.value = '未完成';
  ui.drafts[key('__new_group__')] = 'saved';
  ui.creatingRoomBusy = true;
  assert.equal(patch(), draft);
  assert.equal(draft.input.disabled, true);
  assert.equal(draft.input.value, '未完成');
  assert.match(draft.bubble.innerHTML, /正在为你建群/);
  draft.input._composing = false;
  patch();
  assert.equal(draft.input.value, 'saved');
});

test('composer keeps pending replies, quotes and attachments scoped to the room and protects active inputs', async () => {
  const { patch, ui, key, room, context } = await chatPage();
  const id = key(room.id);
  room.pending_prompt = { kind: 'reply', sender_name: 'Ada', message_id: 'm' };
  ui.draftTaskByRoom[id] = { title: '<go>' };
  ui.menu = 'attach';
  const refs = patch();
  assert.match(refs.composerTop.innerHTML, /&lt;go&gt;/);
  assert.equal(refs.input.placeholder, '回复 Ada…');
  assert.ok(refs.shell.classes.has('is-awaiting-reply'));
  assert.match(refs.tools.innerHTML, /data-msg-id="m"/);
  assert.match(refs.attachMenuHost.innerHTML, /attach-image/);
  ui.messagesRoomId = room.id;
  ui.messages = [{
    id: 'dock', roomId: room.id, senderId: 'ada', createdAt: '2026-01-10T12:00:00Z',
    prompt: { kind: 'question', questions: [{ id: 'q', mode: 'text', label: 'Note' }] },
  }];
  patch();
  const [active] = refs.banners.querySelectorAll('.prompt-custom-input');
  assert.equal(active.getAttribute('data-msg-id'), 'dock');
  active.value = '未完成';
  context.document.activeElement = active;
  const dock = refs.banners.innerHTML;
  assert.doesNotMatch(dock, /remove-reference/);
  ui.sendingRooms.add(id);
  ui.draftReplies[id] = { id: 'reply', card: { title: 'Card' } };
  ui.draftReferences[id] = [{ kind: 'room', id: 'target' }];
  refs.input.value = 'IME';
  refs.input._composing = true;
  patch();
  assert.equal(refs.plusBtn.disabled, true);
  assert.equal(refs.plusBtn.attributes.get('aria-expanded'), 'false');
  assert.equal(refs.attachMenuHost.innerHTML, '');
  assert.equal(refs.input.placeholder, '回复 Card…');
  assert.equal(refs.input.value, 'IME');
  assert.equal(refs.banners.querySelectorAll('.prompt-custom-input')[0], active);
  assert.equal(active.value, '未完成');
  assert.equal(refs.banners.innerHTML.slice(0, dock.length), dock);
  assert.match(refs.banners.innerHTML.slice(dock.length), /data-action="remove-reference" data-kind="room" data-id="target"/);
  context.document.activeElement = null;
  patch();
  assert.match(refs.banners.innerHTML, /remove-reference/);
});

test('hub filter, cross-room reply and idea editing preserve placeholder precedence', async () => {
  const { patch, ui, room } = await chatPage();
  ui.roomId = room.id = 'room-default-summon';
  ui.messagesRoomId = room.id;
  ui.hubFilter = 'idea';
  ui.menu = 'hub-filter';
  ui.hubCrossReply = { roomName: 'Origin', senderName: 'User', preview: '<text>' };
  ui.draftIdeaTweak = { title: 'Edit' };
  const refs = patch();
  assert.match(refs.header.innerHTML, /hub-filter-set/);
  assert.match(refs.messages._keyedMap.get('empty').el.html, /查看全部/);
  assert.match(refs.composerTop.innerHTML, /&lt;text&gt;/);
  assert.equal(refs.input.placeholder, '直接回复到「Origin」…');
  ui.hubCrossReply = null;
  patch();
  assert.equal(refs.input.placeholder, '说说想怎么调整这条建议…');
});

test('scroll tracking pauses on wheel and scrollbar drag, resumes near bottom and detaches observers', async () => {
  const { context, listeners } = await page();
  const messages = viewport();
  const frames = new Map();
  let clock = 10, disconnects = 0;
  context.performance = { now: () => clock };
  context.requestAnimationFrame = fn => { frames.set(1, fn); return 1; };
  context.cancelAnimationFrame = id => frames.delete(id);
  context.removeEventListener = (name, fn) => listeners.set(name, listeners.get(name).filter(item => item !== fn));
  context.ResizeObserver = class {
    constructor(cb) { this.resize = cb; }
    observe(node) { node.resize = this.resize; }
    disconnect() { disconnects++; }
  };
  context.installChatScrollTracking(messages, true);
  const tracking = messages._summonChatScroll;
  assert.equal(messages.scrollTop, 600);
  messages.listeners.get('wheel')({ deltaY: -1 });
  messages.scrollTop = 0;
  messages.resize();
  assert.equal(messages.scrollTop, 0);
  tracking.toBottom(true);
  clock += 150;
  frames.get(1)();
  assert.equal(messages.scrollTop, 525);
  messages.scrollTop = 520;
  messages.listeners.get('scroll')();
  assert.equal(tracking.followBottom, true);
  messages.listeners.get('pointerdown')({ clientX: 285, clientY: 10, pointerType: 'mouse' });
  assert.equal(frames.size, 0);
  assert.equal(tracking.followBottom, false);
  messages.scrollTop = 565;
  messages.listeners.get('scroll')();
  assert.equal(tracking.followBottom, true);
  messages.scrollHeight += 100;
  messages.resize();
  assert.equal(messages.scrollTop, 700);
  for (const fn of listeners.get('pointerup')) fn();
  messages.listeners.get('pointermove')({ clientY: 17 });
  assert.equal(tracking.followBottom, true);
  messages.listeners.get('pointerdown')({ clientX: 100, clientY: 10, pointerType: 'touch' });
  messages.listeners.get('pointermove')({ clientY: 15 });
  assert.equal(tracking.followBottom, true);
  messages.listeners.get('pointermove')({ clientY: 16 });
  assert.equal(tracking.followBottom, false);
  tracking.toBottom();
  messages.listeners.get('keydown')({ key: 'Home' });
  assert.equal(tracking.followBottom, false);
  tracking.stop();
  assert.equal(disconnects, 1);
  assert.equal(messages.listeners.size, 0);
  assert.equal(messages._summonChatScroll, undefined);
});

function keydown(listeners, target, key, fields = {}) {
  let prevented = false;
  const event = { target, key, preventDefault() { prevented = true; }, ...fields };
  for (const fn of listeners.get('keydown')) fn(event);
  return prevented;
}

test('editor submits nested targets only on plain Enter and respects disabled and secret input states', async () => {
  const { context, listeners } = await page();
  const target = { closest: () => ({ id: 'message-input', isContentEditable: true }) };
  let submits = 0, disabled = false;
  context.document.querySelector = selector => {
    if (selector === '#message-form') return { requestSubmit() { submits++; } };
    if (selector === '#message-form button[type=submit]') return { disabled };
    return null;
  };
  assert.equal(keydown(listeners, target, 'Enter', { shiftKey: true }), false);
  assert.equal(keydown(listeners, target, 'Enter', { isComposing: true }), false);
  assert.equal(keydown(listeners, target, 'Enter'), true);
  disabled = true;
  assert.equal(keydown(listeners, target, 'Enter'), true);
  context.SummonSecretInput = { isOpen: () => true };
  assert.equal(keydown(listeners, target, 'Enter'), false);
  assert.equal(submits, 1);
});

test('backspace at a chip boundary deletes the mention and updates only this room draft', async () => {
  const { context, listeners, ui, key, room } = await page();
  context.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  const input = { ...element(), id: 'message-input', isContentEditable: true, form: { dataset: { roomId: room.id }, querySelector: () => null } };
  const chip = { nodeType: 1, classList: { contains: value => value === 'inline-mention-chip' }, remove() { input.childNodes = []; } };
  input.childNodes = [chip];
  context.getSelection = () => ({ rangeCount: 1, isCollapsed: true, anchorNode: input, anchorOffset: 1 });
  ui.drafts[key(room.id)] = '@Ada';
  assert.equal(keydown(listeners, input, 'Backspace', { isComposing: true }), false);
  assert.equal(keydown(listeners, input, 'Backspace'), true);
  assert.equal(ui.drafts[key(room.id)], '');
  assert.equal(input.innerHTML, '');
});

test('the mention menu intercepts arrows and Escape without submitting the chat', async () => {
  const { context, listeners, state, room } = await chatPage();
  state.bots = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bob' }];
  room.members.push('a', 'b');
  const menu = element();
  context.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  const text = { nodeType: 3, nodeValue: '@' };
  context.getSelection = () => ({ rangeCount: 1, isCollapsed: true, anchorNode: text, anchorOffset: 1 });
  context.document.querySelectorAll = selector => selector === '.composer-mention-popover-host' ? [menu] : [];
  const shell = { querySelector: selector => selector === '.composer-mention-popover-host' ? menu : null };
  const input = {
    id: 'message-input', isContentEditable: true, form: { dataset: { roomId: room.id } },
    closest(selector) {
      if (selector.split(',').some(part => part.trim() === '#message-input')) return this;
      return selector === '.composer-shell-wrap' ? shell : null;
    },
    contains: node => node === text,
  };
  context.syncComposerMentionPopover(input);
  assert.match(menu.innerHTML, /aria-selected="true"[^>]*data-id="a"/);
  assert.equal(keydown(listeners, input, 'ArrowUp'), true);
  assert.match(menu.innerHTML, /aria-selected="true"[^>]*data-id="b"/);
  assert.equal(keydown(listeners, input, 'ArrowDown'), true);
  assert.match(menu.innerHTML, /aria-selected="true"[^>]*data-id="a"/);
  assert.equal(keydown(listeners, input, 'Escape'), true);
  assert.equal(menu.innerHTML, '');
});

test('prepending history restores the first visible message under UI zoom', async () => {
  const { patch, context, ui, room } = await chatPage();
  ui.messagesRoomId = room.id;
  ui.messages = [{ id: 'current', senderId: 'user', content: 'now', createdAt: '2026-01-01T12:02:00Z' }];
  const { messages } = patch();
  messages._summonChatScroll.followBottom = false;
  messages.scrollTop = 160;
  context.document.documentElement.style.getPropertyValue = () => '2';
  const anchor = {
    dataset: { messageId: 'current' }, hasAttribute: () => true, getAttribute: () => 'current',
    getBoundingClientRect: () => ({ bottom: 100, top: messages._keyedMap.has('msg:old') ? 150 : 30 }),
  };
  messages.querySelectorAll = selector => selector.startsWith('[data-message-id]') ? [anchor] : [];
  ui.messages.unshift({ id: 'old', senderId: 'user', content: 'earlier', createdAt: '2026-01-01T12:00:00Z' });
  patch();
  assert.equal(messages.scrollTop, 220);
});
