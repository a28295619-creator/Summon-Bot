// Runs in the guide's own document. Never import the live entry point or connect a session here.
import '../models.js';
import '../webhooks.js';
import { brandFace } from '../summon-brand.js';
import { avatar } from '../app/avatars.js';
import { view } from '../models/state.js';
import { state, ui, SUMMON_HUB_ROOM_ID as H, SUMMON_LEAD_ID as L } from '../app/state.js';
import { renderTopbar } from '../app/sidebar.js';
import { mountOrPatchChat } from '../app/chat.js';
import { connectApp } from '../app/commands.js';
import { renderRoomCanvasHeaderControls } from '../app/room-canvas/sandbox-host.js';
import { cacheKeyOf, catalogCache, viewModeByRoom } from '../app/room-canvas/canvas-state.js';
import { canvasScope, writeHomePref } from '../app/room-canvas/catalog.js';

const noop = () => {};
connectApp({
  render: noop,
  scheduleRender: noop,
  renderTopbar: noop,
  toast: noop,
  api: async () => ({ files: [], items: [], messages: [], rooms: [] }),
});
const U = 'user',
  D = 'bot-components',
  A = 'bot-engineer';
state.bots = [
  [L, 'Summon', '协调群聊与工作'],
  [D, '关卡设计师', '关卡设计，安排跳跃和平台节奏'],
  [A, '玩法程序员', '玩法程序，检查收集和存档机制'],
].map(([id, name, public_duty], i) => ({
  id,
  name,
  enabled: true,
  status: 'idle',
  revision: 1,
  avatar: i ? undefined : brandFace,
  role_id: i ? 'default' : 'group-lead',
  public_duty,
  built_in_role: i ? null : { id: 'group-lead' },
}));
const tanks = [
  ['codex', 'Codex', 82, 64],
  ['agy', 'AGY', 92, 78],
].map(([id, name, m, wk], i) => ({
  id,
  brand: name,
  name,
  shortLabel: name,
  kind: 'subscription',
  status: 'ready',
  sidebarRole: i ? '工作引擎' : '聊天',
  connectionIds: i ? [] : [id],
  engineIds: [id],
  uses: [{ label: i ? '工作引擎' : '主对话' }],
  usage: {
    status: 'ready',
    windows: [
      { durationMinutes: 300, remainingPercent: m },
      { durationMinutes: 10080, remainingPercent: wk },
    ],
  },
}));
view.summary = { tanks, sidebarSlots: tanks.map((t) => ({ tankId: t.id, roleLabel: t.sidebarRole })) };

state.userProfile = { displayName: '我', avatarVersion: 0 };
Object.assign(ui, {
  streamConnected: true,
  protocolReady: true,
  loading: false,
  protocolMismatch: false,
  view: 'chat',
  focusDropdownOpen: true,
  mobileRoom: true,
});
const then = Date.now();
const time = (minutes) => new Date(then - (minutes * 60000 + 10000)).toISOString();
function thread(id, lines, age = 0) {
  return lines.map(([who, content, extra], i) => ({
    id: id + '-m' + i,
    seq: i + 1,
    senderId: who,
    roomId: id,
    content,
    createdAt: time(age + Math.floor((lines.length - 1 - i) / 2)),
    attachments: [],
    references: [],
    mentions: [],
    ...extra,
  }));
}

function roomRec(id, name, type, age, team, lines) {
  const messages = thread(id, lines, age);
  return {
    id,
    name,
    archivable: id !== H,
    pins: [],
    mode: 'group',
    members: [U, ...team],
    room_lifecycle: type === 'shelved' ? 'project' : type,
    lead_bot_id: L,
    room_presentation: type === 'project' ? 'work' : 'companion',
    shelf_policy: id === H ? 'pinned' : 'auto',
    shelved_at: type === 'shelved' ? time(0) : null,
    createdAt: time(6700),
    updatedAt: time(age),
    lastMessage: messages.at(-1),
    unreadCount: 0,
    unread_count: 0,
    unread: { count: 0 },
    read: { last_read_seq: messages.length },
    room_workspace: { id: 'ws-' + id, name: name + ' · 群工作区' },
    attached_workspaces: [],
    messages,
  };
}

const FLOWER = 'sample-sakura',
  GAME = 'sample-tide',
  MEAL = 'sample-dinner';
const project = { id: 'sample-project-tide', name: '横版跳跃游戏', path: 'D:\\Games\\横版跳跃游戏', write: false };

const day = (n, h, m = 0) => new Date(2026, 2, n, h, m).toISOString();

const talk = [
  [U, '周末去哪儿好啊？'],
  [
    L,
    '我推荐周六早上去湖畔公园看樱花。人少的时候沿湖走一小圈，回来赶上东门那家店的鲜肉小馄饨。要是下雨，就去隔壁的植物温室，坐在玻璃顶下喝杯茶。',
  ],
  [U, '樱花在哪一段？想带爸妈去，别太累。'],
  [L, '从东门进，过小石桥就是樱花堤。走到湖边长椅就能拍到一整排花，水里还有倒影。西边那段得爬坡，带爸妈就不绕过去了。'],
  [U, '那就周六上午吧。少走点路，回来顺便吃个早午饭。'],
  [
    L,
    '**周六上午，东门进、东门出。**\n\n8 点出发，沿樱花堤走到第一排长椅，歇一歇、拍张全家福，再原路回来。10 点到东门吃小馄饨，吃完饭就能从旁边上车。\n\n要我 8 点提醒你出门吗？',
  ],
  [U, '好，周六早上八点提醒我出门，记得带水。'],
  [L, '约好了，明早 8 点我在主群提醒你带水出门。'],
];
const transfer = [
  L,
  '已单独展开「周末赏樱」',
  {
    createdAt: day(27, 17, 58),
    card: { kind: 'focus_handoff', target_room_id: FLOWER, title: '周末赏樱', folded_message_ids: [] },
  },
];
const remind = [
  L,
  '早上好，带好水，该去看樱花了。',
  {
    createdAt: day(28, 8),
    card: {
      kind: 'reminder',
      status: 'open',
      title: '周末赏樱',
      summary: '带上水，和爸妈一起出门吧。从湖畔公园东门进，走到长椅就回。10 点去吃小馄饨。',
      created_from_at: day(27, 18),
    },
  },
];
const gameRequest =
  '帮我看看本地的横版跳跃游戏，设计一个熔岩城堡关卡。跳过岩浆，收齐三颗星就能开门。先给方案，别改代码。';
const permission = {
  kind: 'confirm',
  title: '横版跳跃游戏',
  description: 'D:\\Games\\横版跳跃游戏',
  questions: [
    {
      id: 'scope',
      mode: 'single',
      label: '单独建群，配两位 Bot 队友，只读工程、先出方案。',
      options: [
        { id: 'start', tone: 'primary', label: '就用这个目录，先做设计' },
        { id: 'hold', label: '先不接入' },
      ],
    },
  ],
};
function hubWork(active, paused) {
  const reply = active
    ? { answers: [{ question_id: 'scope', label: '范围', selected_labels: ['就用这个目录，先做设计'] }] }
    : paused
      ? { skipped: true }
      : null;
  return [
    [U, gameRequest, { createdAt: day(28, 14) }],
    [
      L,
      '第一跳可以让玩家在平地练习，再慢慢加上岩浆和移动石台。是下面这个工程吗？你确认后，我就找队友分头看跳跃距离和存档逻辑。',
      { createdAt: day(28, 14, 1), prompt: permission, ...(reply ? { promptAnswer: reply } : {}) },
    ],
    ...(active || paused
      ? [[U, active ? '就用这个目录，先做设计。' : '先不接入。', { createdAt: day(28, 14, 2) }]]
      : []),
    ...(active
      ? [
          [
            L,
            '**游戏关卡设计** 群建好了，我也请来了关卡设计师和玩法程序员。大家都知道只读工程、先给方案。',
            { createdAt: day(28, 14, 2) },
          ],
        ]
      : paused
        ? [
            [
              L,
              '好，先不建群，也不读工程。只聊设计的话，我建议把第一颗星放在安全的平地，让玩家先学会收集。',
              { createdAt: day(28, 14, 2) },
            ],
          ]
        : []),
  ];
}
const dispatch = '照顾一下新手吧。掉进岩浆别从头跑，已经拿到的星星也别丢。';
const gameTalk = [
  [
    L,
    '这关叫 **熔岩城堡** 怎么样？**关卡设计师** 负责跳跃路线，**玩法程序员** 看机关和存档。我们先出方案，不改代码。',
    { createdAt: day(28, 14, 2) },
  ],
  [D, '我用 AGY 看看角色最远能跳几格。第一跳留点余量，再让玩家试着跳上会移动的石台。', { createdAt: day(28, 14, 3) }],
  [A, '我用 Claude Code 翻一下现有的星星、存档旗和城门脚本，看哪些可以直接用。', { createdAt: day(28, 14, 3) }],
  [U, dispatch, { createdAt: day(28, 14, 4) }],
  [
    L,
    '那就把存档旗放在第一道岩浆后面。关卡设计师会给旗子旁边留出起跳空间，玩法程序员会把已收集的星星也存下来。',
    { createdAt: day(28, 14, 4) },
  ],
  [
    D,
    'AGY 查到角色能跳 5 格。第一道沟只跨 3 格，落地插旗。第二段让移动石台靠近，再起跳。',
    { createdAt: day(28, 14, 8) },
  ],
  [
    A,
    'Claude Code 找到了现有的复活点和收集记录。每拿一颗就记下编号，复活后保留已经拿到的星，集齐三颗再打开城门。',
    { createdAt: day(28, 14, 9) },
  ],
  [
    L,
    '第一颗在安全区，第二颗在存档旗旁，最后一颗在城门前。**掉进岩浆，就从最近的旗子继续，星星全保留。** 这是关卡草图，还没改工程。',
    { createdAt: day(28, 14, 10) },
  ],
];
const dinnerRequest = '我想把每天吃过的好菜攒在一起。帮我建个吃饭群，以后找菜谱方便点。';
const hubDinner = [
  [U, dinnerRequest, { createdAt: day(28, 18, 10) }],
  [L, '**吃饭群**建好了。今晚就从冰箱里现成的食材开始吧，我在群里帮你搭一顿。', { createdAt: day(28, 18, 11) }],
];
const evening = [
  [L, '今晚做个快手盖饭怎么样？有剩米饭的话，配一份带汤汁的小炒就很合适。', { createdAt: day(28, 18, 11) }],
  [U, '今晚做什么好？有番茄、鸡蛋和剩米饭。', { createdAt: day(28, 18, 12) }],
  [
    L,
    '做一碗**番茄滑蛋盖饭**吧。两人份用 2 个番茄、3 个鸡蛋和两碗米饭，15 分钟就好。\n\n鸡蛋炒到刚凝固先盛出。番茄炒出汁，再把鸡蛋放回去，拌两下浇在热饭上。',
    { createdAt: day(28, 18, 13) },
  ],
  [U, '今晚这道菜真不错，帮我记下菜谱吧，下次还想做。', { createdAt: day(28, 18, 43) }],
  [
    L,
    '记好了。食材、分量和做法都放进吃饭群的菜谱里了。\n\n要不要顺便做个「我家菜谱」面板？下次搜“鸡蛋”就能找到它，不用翻聊天记录。',
    { createdAt: day(28, 18, 44) },
  ],
];
const lessonFaq = {
  what: [
    [U, '快读和主对话分别是干什么的？我应该选哪个？'],
    [
      L,
      '你只管在这里说。**快读**让每位成员判断新消息跟自己有没有关系，**主对话**负责理解要求、调用工具和回复。\n\n例如你说“复活后要保留星星”，负责这件事的成员就会把线索带给正在工作的引擎。',
    ],
  ],
  where: [
    [U, '主群是干什么的？什么时候要新建群？'],
    [
      L,
      '零散的事随时在主群问。聊深入了，我会把有关的消息单独整理成轻量对话。它闲下来会自动收起，问我就能找回来。\n\n碰到需要几位队友一起做的事，我可以把话题升级为正式群聊，也可以直接建群，把合适的队友请进来。',
    ],
  ],
  why: [
    [U, '为什么我能用 CC 和 AGY 干活，却不能拿这两个订阅当聊天主模型？'],
    [
      L,
      '**主模型**就是 Bot 在群里接话用的模型。每轮聊什么、带上哪段记忆、长对话怎么压缩，都要由 Summon 来安排。支持的 Codex、Grok 订阅和兼容的模型 API 能这样接。\n\nCC 和 AGY 的订阅登录要留在各自的工具里用。我能交给它们任务，拿回进度和结果。如果你的账号另有可用的 API 额度和密钥，也可以单独接来聊天。',
    ],
  ],
  bot: [
    [U, '要自己创建 Bot 吗？Bot 和工作引擎是同一个东西吗？'],
    [
      L,
      '不用。需要分工时我会优先请熟悉这类工作的队友。即使换了群，同一位队友也记得你的偏好。\n\n**Bot 是群成员**，会接着跟进你的问题。**引擎是它做这次任务时用的工具**，下次可以换。比如关卡设计师可以请 AGY 查代码。',
    ],
  ],
};
const panelYes = [U, '好，做一个吧。能按食材查，也能点开看做法。'];
const panelBuilt = [L, '做好了。点右上角的「画布」就可以看「我家菜谱」。'];
const noPanel = [
  [U, '先记下来就好。'],
  [L, '好，菜谱保存在吃饭群里。以后直接问我“上次那碗番茄盖饭怎么做”就能找回来。'],
];
const change = [U, '再加一个“还想吃”的收藏按钮，喜欢的菜放最前面。'];
const changedPanel = [L, '加好了。点菜名旁边的爱心，就能把喜欢的菜放到前面。'];
const stories = {};
const hour = (base, idx) => new Date(Date.parse(base) + idx * 60000).toISOString();
function sampleRoom(id, name, mode, lines, date) {
  const members = id === GAME ? [L, D, A] : [L];
  const room = roomRec(id, name, mode, 0, members, lines);
  room.messages = room.messages.map((x, i) => ({ ...x, createdAt: lines[i][2]?.createdAt || hour(date, i) }));
  for (const m of room.messages)
    if (m.senderId === U)
      m.acks = [{ botId: L, label: '收到', at: new Date(Date.parse(m.createdAt) + 1000).toISOString() }];
  room.createdAt = date;
  room.updatedAt = room.messages.at(-1)?.createdAt || date;
  room.lastMessage = room.messages.at(-1) || null;
  room.read = { last_read_seq: room.messages.length };
  room.unread_count = 0;
  if (id === GAME) {
    room.room_workspace = { id: 'workspace-demo', name: '游戏关卡设计 · 群默认工作区', path: '群工作区\\横版跳跃游戏' };
    room.attached_workspaces = [project];
    room.workspace_ids = [project.id];
    room.workspaces = [project];
  }
  return room;
}

// Render the standard header controls without ever mounting a user canvas.
function canvasHeader(room, active, popup, home = false) {
  const key = cacheKeyOf(room.id);
  catalogCache.set(key, {
    scope: canvasScope(room, null),
    files: [{ name: 'index.html' }],
    history: [],
    checkedAt: Date.now(),
  });
  viewModeByRoom.set(key, { mode: active ? 'canvas' : 'chat', file: 'index.html' });
  writeHomePref(room.id, home ? { mode: 'canvas', file: 'index.html' } : null);
  ui.menu = popup ? 'canvas-menu' : null;
  const html = renderRoomCanvasHeaderControls(room);
  ui.menu = null;
  catalogCache.delete(key);
  viewModeByRoom.delete(key);
  return html;
}
const ex = (engine, title, seconds) => ({
  id: 'sim-' + engine,
  engine,
  execution_ref: { kind: 'session', id: 'sim-' + engine },
  is_heavy: true,
  kind: 'engine',
  status: 'running',
  work_summary: title,
  created_at: new Date(then - seconds * 1000).toISOString(),
  updated_at: new Date(then - 1000).toISOString(),
  live_progress: title,
});

function renderScene(
  key,
  chosen,
  {
    count = 0,
    flower = 0,
    alarm = false,
    game = 0,
    dinner = 0,
    request = false,
    sideMenu = null,
    attach = false,
    detail = false,
    executing = false,
    drawer = false,
    build = false,
    decline = false,
    edit = false,
    ws = false,
    menu = false,
    newRoom = false,
    paused = false,
    faq = null,
    acknowledged = false,
  },
) {
  const general = faq
    ? lessonFaq[faq]
    : flower
      ? [
          transfer,
          ...(alarm
            ? [
                acknowledged
                  ? [
                      L,
                      remind[1],
                      { ...remind[2], card: { ...remind[2].card, status: 'acknowledged', status_label: '已确认' } },
                    ]
                  : remind,
              ]
            : []),
          ...(request || game ? hubWork(game, paused) : []),
          ...(dinner ? hubDinner : []),
        ]
      : talk.slice(0, count);
  const rooms = [sampleRoom(H, 'Summon', 'hub', general, day(27, 17, 53))];
  if (flower) rooms.push(sampleRoom(FLOWER, '周末赏樱', 'focus', talk.slice(0, flower), day(27, 17, 53)));
  if (game) rooms.push(sampleRoom(GAME, '游戏关卡设计', 'project', gameTalk.slice(0, game), day(28, 14, 2)));
  if (dinner)
    rooms.push(
      sampleRoom(
        MEAL,
        '吃饭群',
        'project',
        [
          ...evening.slice(0, dinner),
          ...(build ? [panelYes, panelBuilt] : decline ? noPanel : []),
          ...(edit ? [change, changedPanel] : []),
        ],
        day(28, 18, 40),
      ),
    );
  const r = rooms.find((x) => x.id === chosen);
  state.rooms = rooms;
  state.shelvedRooms = [];
  state.archivedRooms = [];
  state.workspaces = ws || game ? [project] : [];
  const running = [
    { ...ex('agy', '关卡设计师 · 核对跳跃距离和移动石台间距', game > 3 ? 72 : 12), bot_id: D },
    { ...ex('claude-code', '玩法程序员 · 查找存档旗、收集与开门逻辑', game > 3 ? 71 : 11), bot_id: A },
  ];
  if (executing) {
    r.work_state = {
      summary: {
        visible: true,
        tone: 'ok',
        live: true,
        title: '熔岩城堡 · 关卡设计',
        progress: '2 项并行',
        detail: '安排跳跃路线和三星开门机制',
        started_at: then - 12000,
      },
      live_executions: running,
      tasks: [],
      active_wakeups: [],
      open_prompts: [],
    };
  }
  Object.assign(ui, {
    creatingRoom: newRoom,
    roomId: newRoom ? null : chosen,
    messagesRoomId: chosen,
    messages: r.messages,
    archiveDrawerOpen: false,
    detailOpen: detail,
    detailTab: 'members',
    menu: sideMenu,
    searchOpen: false,
    openRoomExecution: drawer ? r.id : null,
    roomWorkState: null,
    roomExecutions: executing ? running : [],
    roomTasks: [],
    draftWorkspaceIds: attach ? [project.id] : [],
  });

  // Isolated staging nodes keep the next reply off the visible timeline until its turn.
  const stage = document.createElement('div');
  stage.className = 'app-shell';
  stage.hidden = true;
  stage.innerHTML =
    '<aside id="contact-sidebar" class="contact-sidebar"></aside><main id="main-content" class="main-content"></main>';
  const [side, main] = stage.children;
  document.body.prepend(stage);
  try {
    for (const room of rooms) viewModeByRoom.set(cacheKeyOf(room.id), { mode: 'chat', file: 'index.html' });
    renderTopbar();
    mountOrPatchChat(main, newRoom ? '__new_group__' : chosen);
    const field = main.querySelector('#message-input');
    if (field) {
      field.style.removeProperty('height');
      field.style.removeProperty('max-height');
    }
    if (build) {
      main.querySelector('.chat-header-actions').innerHTML = canvasHeader(r, false, menu);
    }
    const snapshot = {
      side: side.innerHTML,
      body: main.innerHTML,
      room: newRoom ? null : chosen,
      game,
      executing,
      peers: {},
    };
    if (build)
      snapshot.headers = [
        canvasHeader(r, false, false),
        canvasHeader(r, true, false),
        canvasHeader(r, true, true),
        canvasHeader(r, true, false, true),
        canvasHeader(r, true, true, true),
      ];

    return { snapshot, rooms };
  } finally {
    stage.remove();
  }
}

export function setLessonTiers(tiers) {
  if (ui.speedPanelData[GAME]?.chat_capabilities?.tiers === tiers) return;
  ui.speedPanelData[GAME] = {
    items: [],
    active: false,
    chat_capabilities: tiers ? { tiers } : null,
  };
}

function take(key, chosen = H, options = {}) {
  let cached, speedPanel;
  Object.defineProperty(stories, key, {
    get() {
      if (cached && (key !== 'speed' || speedPanel === ui.speedPanelData[GAME])) return cached;
      speedPanel = ui.speedPanelData[GAME];
      const { snapshot, rooms } = renderScene(key, chosen, options);
      if (cached) snapshot.peers = cached.peers;
      else if (!key.includes('--')) {
        const { sideMenu, detail, drawer, executing, build, ...progress } = options;
        for (const peer of rooms) {
          const same = peer.id === chosen && !sideMenu && !detail && !drawer;
          const peerKey = same ? key : key + '--' + peer.id;
          snapshot.peers[peer.id] = peerKey;
          if (!same)
            take(peerKey, peer.id, {
              ...progress,
              executing: executing && peer.id === GAME,
              build: build && peer.id === MEAL,
            });
        }
      }
      cached = snapshot;
      return cached;
    },
  });
}
take('begin');
take('weekend', H, { count: 2 });
take('bloom', H, { count: 4 });
take('separated', H, { flower: 6 });
take('walk', FLOWER, { flower: 6 });
take('promise', FLOWER, { flower: 8 });
const wake = { flower: 8, alarm: true };
take('alarm', H, { ...wake });
wake.acknowledged = true;
take('afternoon', H, wake);
take('request', H, { ...wake, request: true });
take('paused', H, { ...wake, request: true, paused: true });
const gameStart = { ...wake, game: 3, executing: true };
take('project', H, { ...gameStart, executing: false });
take('game', GAME, gameStart);
take('details', GAME, { ...gameStart, detail: true });
take('concurrent', GAME, { ...gameStart, drawer: true });
take('clue', GAME, { ...gameStart, game: 5 });
take('revised', GAME, { ...gameStart, game: 5, drawer: true });
const gameDone = { ...wake, game: 8 };
take('result', GAME, gameDone);
take('attach', GAME, { ...gameDone, sideMenu: 'attach' });
take('speed', GAME, { ...gameDone, sideMenu: 'composer-speed' });
take('eveningHub', H, gameDone);
take('family', H, { ...gameDone, dinner: 1 });
take('dinner', MEAL, { ...gameDone, dinner: 1 });
take('recipe', MEAL, { ...gameDone, dinner: 3 });
const recorded = { ...gameDone, dinner: 5 };
for (const faq of Object.keys(lessonFaq)) take(faq, H, { faq });
take('suggest', MEAL, recorded);
take('later', MEAL, { ...recorded, decline: true });
take('built', MEAL, { ...recorded, build: true });
take('change', MEAL, { ...recorded, build: true, edit: true });
const responseAvatar = avatar(L, 36, 'onboarding:reply', 'work');
const iconsDemo = Object.fromEntries(
  ['Claude', 'Gemini', 'Codex', 'Grok', 'Anthropic', 'OpenAI', 'Antigravity'].map((name) => [
    name,
    globalThis.SummonModelIcons.svg({ provider: name.toLowerCase(), model: name.toLowerCase() }, 25),
  ]),
);

export { stories, responseAvatar, gameRequest, dispatch, dinnerRequest, evening, change, talk, iconsDemo };
