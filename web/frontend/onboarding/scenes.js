import { t as tr, translatedHtml as th } from '../app/i18n.js';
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
export function createScenes() {
  const U = 'user',
    D = 'bot-components',
    A = 'bot-engineer';
  state.bots = [
    [L, 'Summon', tr('web.story.coordinate_chat_and_tasks')],
    [D, tr('web.story.level_designer'), tr('web.story.plan_jumps_and_platform_timing')],
    [A, tr('web.story.gameplay_programmer'), tr('web.story.check_collectibles_and_saves')],
  ].map(([id, name, public_duty], i) => ({
    id,
    name,
    enabled: true,
    status: 'idle',
    revision: 1,
    avatar: i ? { shape: brandFace.shape } : brandFace,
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
    sidebarRole: i ? tr('protect.billing.speed.target_engines') : tr('protect.billing.speed.target_chat'),
    connectionIds: i ? [] : [id],
    engineIds: [id],
    uses: [{ label: i ? tr('protect.billing.speed.target_engines') : tr('web.story.main_chat') }],
    usage: {
      status: 'ready',
      windows: [
        { durationMinutes: 300, remainingPercent: m },
        { durationMinutes: 10080, remainingPercent: wk },
      ],
    },
  }));
  view.summary = { tanks, sidebarSlots: tanks.map((t) => ({ tankId: t.id, roleLabel: t.sidebarRole })) };

  state.userProfile = { displayName: tr('web.story.me'), avatarVersion: 0 };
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
      room_workspace: { id: 'ws-' + id, name: name + ' ' + th('web.story.room_workspace') + '' },
      attached_workspaces: [],
      messages,
    };
  }

  const FLOWER = 'sample-sakura',
    GAME = 'sample-tide',
    MEAL = 'sample-dinner';
  const project = { id: 'sample-project-tide', name: tr('web.story.platformer'), path: tr('web.story.sample_path'), write: false };

  const day = (n, h, m = 0) => new Date(2026, 2, n, h, m).toISOString();

  const talk = [
    [U, tr('web.story.any_ideas_for_the_weekend')],
    [
      L,
      tr('web.story.try_the_cherry_blossoms_at_lakeside'),
    ],
    [U, tr('web.story.where_are_the_trees_i_want')],
    [L, tr('web.story.cross_the_little_stone_bridge_inside')],
    [U, tr('web.story.saturday_morning_then_a_short_walk')],
    [
      L,
      tr('web.story.saturday_morning_in_and_out_through'),
    ],
    [U, tr('web.story.yes_remind_me_at_8_on')],
    [L, tr('web.story.all_set_ill_remind_you_in')],
  ];
  const transfer = [
    L,
    tr('web.story.opened_weekend_blossoms_separately'),
    {
      createdAt: day(27, 17, 58),
      card: { kind: 'focus_handoff', target_room_id: FLOWER, title: tr('web.setup.weekend_blossoms'), folded_message_ids: [] },
    },
  ];
  const remind = [
    L,
    tr('web.story.good_morning_grab_some_water_its'),
    {
      createdAt: day(28, 8),
      card: {
        kind: 'reminder',
        status: 'open',
        title: tr('web.setup.weekend_blossoms'),
        summary: tr('web.story.bring_water_and_head_out_with'),
        created_from_at: day(27, 18),
      },
    },
  ];
  const gameRequest =
    tr('web.story.look_at_my_local_platformer_and');
  const permission = {
    kind: 'confirm',
    title: tr('web.story.platformer'),
    description: tr('web.story.sample_path'),
    questions: [
      {
        id: 'scope',
        mode: 'single',
        label: tr('web.story.create_a_room_with_two_bots'),
        options: [
          { id: 'start', tone: 'primary', label: tr('web.story.use_this_folder_and_plan_first') },
          { id: 'hold', label: tr('web.story.skip_connecting_for_now') },
        ],
      },
    ],
  };
  function hubWork(active, paused) {
    const reply = active
      ? { answers: [{ question_id: 'scope', label: tr('web.story.scope'), selected_labels: [tr('web.story.use_this_folder_and_plan_first')] }] }
      : paused
        ? { skipped: true }
        : null;
    return [
      [U, gameRequest, { createdAt: day(28, 14) }],
      [
        L,
        tr('web.story.start_with_a_practice_jump_on'),
        { createdAt: day(28, 14, 1), prompt: permission, ...(reply ? { promptAnswer: reply } : {}) },
      ],
      ...(active || paused
        ? [[U, active ? tr('web.story.use_this_folder_and_start_with') : tr('web.story.skip_connecting_for_now_detail'), { createdAt: day(28, 14, 2) }]]
        : []),
      ...(active
        ? [
            [
              L,
              tr('web.story.i_created_game_level_design_and'),
              { createdAt: day(28, 14, 2) },
            ],
          ]
        : paused
          ? [
              [
                L,
                tr('web.story.okay_i_wont_create_a_room'),
                { createdAt: day(28, 14, 2) },
              ],
            ]
          : []),
    ];
  }
  const dispatch = tr('web.story.make_it_beginner_friendly_falling_into');
  const gameTalk = [
    [
      L,
      tr('web.story.how_about_lava_castle_the_level'),
      { createdAt: day(28, 14, 2) },
    ],
    [D, tr('web.story.ill_use_agy_to_check_jump'), { createdAt: day(28, 14, 3) }],
    [A, tr('web.story.ill_use_claude_code_to_see'), { createdAt: day(28, 14, 3) }],
    [U, dispatch, { createdAt: day(28, 14, 4) }],
    [
      L,
      tr('web.story.put_a_checkpoint_after_the_first'),
      { createdAt: day(28, 14, 4) },
    ],
    [
      D,
      tr('web.story.agy_found_a_five_tile_jump'),
      { createdAt: day(28, 14, 8) },
    ],
    [
      A,
      tr('web.story.claude_code_found_existing_respawn_and'),
      { createdAt: day(28, 14, 9) },
    ],
    [
      L,
      tr('web.story.one_star_in_the_safe_zone'),
      { createdAt: day(28, 14, 10) },
    ],
  ];
  const dinnerRequest = tr('web.story.i_want_to_keep_track_of');
  const hubDinner = [
    [U, dinnerRequest, { createdAt: day(28, 18, 10) }],
    [L, tr('web.story.food_is_ready_lets_plan_dinner'), { createdAt: day(28, 18, 11) }],
  ];
  const evening = [
    [L, tr('web.story.how_about_a_quick_rice_bowl'), { createdAt: day(28, 18, 11) }],
    [U, tr('web.story.whats_for_dinner_i_have_tomatoes'), { createdAt: day(28, 18, 12) }],
    [
      L,
      tr('web.story.try_tomato_and_egg_rice_for'),
      { createdAt: day(28, 18, 13) },
    ],
    [U, tr('web.story.that_was_delicious_save_the_recipe'), { createdAt: day(28, 18, 43) }],
    [
      L,
      tr('web.story.saved_the_ingredients_quantities_and_steps'),
      { createdAt: day(28, 18, 44) },
    ],
  ];
  const lessonFaq = {
    what: [
      [U, tr('web.story.what_do_quick_read_and_main')],
      [
        L,
        tr('web.story.just_talk_here_quick_read_helps'),
      ],
    ],
    where: [
      [U, tr('web.story.whats_the_main_room_for_when')],
      [
        L,
        tr('web.story.ask_anything_in_the_main_room'),
      ],
    ],
    why: [
      [U, tr('web.story.why_can_cc_and_agy_work')],
      [
        L,
        tr('web.story.the_main_model_powers_bot_replies'),
      ],
    ],
    bot: [
      [U, tr('web.story.do_i_create_bots_myself_is')],
      [
        L,
        tr('web.story.no_ill_invite_experienced_teammates_when'),
      ],
    ],
  };
  const panelYes = [U, tr('web.story.yes_let_me_search_by_ingredient')];
  const panelBuilt = [L, tr('web.story.done_open_canvas_at_the_top')];
  const noPanel = [
    [U, tr('web.story.just_save_it_for_now')],
    [L, tr('web.story.saved_in_food_ask_how_to')],
  ];
  const change = [U, tr('web.story.add_a_favorite_button_and_put')];
  const changedPanel = [L, tr('web.story.done_tap_the_heart_by_a')];
  const stories = {};
  const hour = (base, idx) => new Date(Date.parse(base) + idx * 60000).toISOString();
  function sampleRoom(id, name, mode, lines, date) {
    const members = id === GAME ? [L, D, A] : [L];
    const room = roomRec(id, name, mode, 0, members, lines);
    room.messages = room.messages.map((x, i) => ({ ...x, createdAt: lines[i][2]?.createdAt || hour(date, i) }));
    for (const m of room.messages)
      if (m.senderId === U)
        m.acks = [{ botId: L, label: tr('web.story.got_it'), at: new Date(Date.parse(m.createdAt) + 1000).toISOString() }];
    room.createdAt = date;
    room.updatedAt = room.messages.at(-1)?.createdAt || date;
    room.lastMessage = room.messages.at(-1) || null;
    room.read = { last_read_seq: room.messages.length };
    room.unread_count = 0;
    if (id === GAME) {
      room.room_workspace = { id: 'workspace-demo', name: tr('web.story.game_level_design_default_workspace'), path: tr('web.story.room_workspace_platformer') };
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
                        { ...remind[2], card: { ...remind[2].card, status: 'acknowledged', status_label: tr('protect.auth.grant.done_confirm') } },
                      ]
                    : remind,
                ]
              : []),
            ...(request || game ? hubWork(game, paused) : []),
            ...(dinner ? hubDinner : []),
          ]
        : talk.slice(0, count);
    const rooms = [sampleRoom(H, 'Summon', 'hub', general, day(27, 17, 53))];
    if (flower) rooms.push(sampleRoom(FLOWER, tr('web.setup.weekend_blossoms'), 'focus', talk.slice(0, flower), day(27, 17, 53)));
    if (game) rooms.push(sampleRoom(GAME, tr('web.story.game_level_design'), 'project', gameTalk.slice(0, game), day(28, 14, 2)));
    if (dinner)
      rooms.push(
        sampleRoom(
          MEAL,
          tr('web.story.food'),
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
      { ...ex('agy', tr('web.story.level_designer_check_jump_distance_and'), game > 3 ? 72 : 12), bot_id: D },
      { ...ex('claude-code', tr('web.story.gameplay_programmer_inspect_checkpoints_collection_and'), game > 3 ? 71 : 11), bot_id: A },
    ];
    if (executing) {
      r.work_state = {
        summary: {
          visible: true,
          tone: 'ok',
          live: true,
          title: tr('web.story.lava_castle_level_design'),
          progress: tr('web.story.2_in_parallel'),
          detail: tr('web.story.plan_jumps_and_the_three_star'),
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
        key,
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

  function setLessonSpeed(chat) {
    if (ui.speedPanelData[GAME]?.targets?.chat === chat) return;
    ui.speedPanelData[GAME] = {
      items: [],
      active: false,
      targets: { chat, engines: [] },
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

  return { setLessonSpeed, stories, responseAvatar, gameRequest, dispatch, dinnerRequest, evening, change, talk, iconsDemo };
}
