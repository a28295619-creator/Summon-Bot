import './isolated-storage.js';
import '../model-icons.js';
import '../avatars.js';
import { brandFace } from '../summon-brand.js';
import { icon } from '../app/dom.js';
import { story, recipe } from './templates.js';
import {
  stories,
  setLessonTiers,
  responseAvatar,
  gameRequest,
  dispatch,
  dinnerRequest,
  evening,
  change,
  talk,
  iconsDemo,
} from './scenes.js';

function startGuide(host) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const $ = (node, s) => node.querySelector(s);
  const many = (node, s) => Array.from(node.querySelectorAll(s));

  const icons = { close: icon('close', 18) };
  const newNode = (html) => {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    return tpl.content.firstElementChild;
  };

  function setHydrated(root) {
    window.SummonAvatars?.hydrate(root);
  }
  function makeFrame() {
    const root = document,
      body = document.body;
    const f = {
      root,
      body,
      app: $(root, '.app-shell'),
      side: $(root, '#contact-sidebar'),
      main: $(root, '#main-content'),
    };
    body.addEventListener('click', (e) => activate(f, e));
    body.addEventListener('input', (e) => {
      const input = e.target;
      if (input.matches('#room-search')) {
        const q = input.value.trim().toLocaleLowerCase();
        many(f.side, '.contacts-scroll [data-action=select-room]').forEach((row) => {
          const ok = !q || row.textContent.toLocaleLowerCase().includes(q);
          (row.closest('.focus-note-wrap,.summon-hub-card-wrap') || row).hidden = !ok;
        });
      }
      if (input.matches('#message-input')) {
        syncDraft(f, input);
      }
    });
    body.addEventListener('paste', (e) => {
      if (e.target.closest('[contenteditable]')) {
        e.preventDefault();
        edited();
        const txt = e.clipboardData?.getData('text/plain') || '';
        const field = e.target.closest('[contenteditable]');
        field.textContent += txt;
        syncDraft(f, field);
      }
    });
    body.addEventListener('submit', (e) => {
      e.preventDefault();
      submitPreview(f, e.target);
    });
    body.addEventListener('dragover', (e) => e.preventDefault());
    body.addEventListener('drop', (e) => e.preventDefault());
    body.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('#message-input')) {
        e.preventDefault();
        e.stopPropagation();
        submitPreview(f, e.target.closest('form'));
      }
    });
    return f;
  }

  const outer = makeFrame();
  function installRecipe(target, html, options, notify) {
    const root = target.attachShadow({ mode: 'open' });
    root.innerHTML = html;
    const find = (s) => root.querySelector(s);
    const heart = find('[data-heart]'),
      steps = find('.rc-steps'),
      expand = find('.rc-open'),
      search = find('input'),
      message = find('.rc-saved');
    function update() {
      heart.hidden = !options.custom;
      find('[data-food=收藏]').hidden = !options.custom;
      heart.setAttribute('aria-pressed', String(options.liked));
      find('[data-heart] svg').setAttribute('fill', options.liked ? 'currentColor' : 'none');
      find('[data-heart] span').textContent = options.liked ? '已收藏' : '还想吃';
      message.textContent = options.liked ? '已加入「还想吃」' : '已记录';
      const text = options.query || '';
      const ok = options.only ? options.liked : '番茄滑蛋盖饭 鸡蛋 西红柿 米饭 家常菜'.includes(text.trim());
      find('article').hidden = !ok;
      find('.rc-empty').hidden = ok;
      find('.rc-count').textContent = ok ? '共 1 道' : '没有匹配';
      root
        .querySelectorAll('[data-food]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.food === (options.only ? '收藏' : text))));
      steps.hidden = !options.open;
      expand.textContent = options.open ? '收起做法　↑' : '展开做法　↓';
      expand.setAttribute('aria-expanded', String(options.open));
      const n = options.people;
      find('[data-serves]').textContent = n + ' 人份';
      find('.rc-ingredients').textContent =
        '番茄 ' + n + ' 个 · 鸡蛋 ' + Math.ceil(1.5 * n) + ' 个 · 米饭 ' + n + ' 碗';
    }
    search.value = options.query || '';
    search.oninput = () => {
      options.only = false;
      options.query = search.value;
      update();
    };
    root.addEventListener('click', (event) => {
      const b = event.target.closest('button');
      if (!b) return;
      if (b === heart) {
        options.liked = !options.liked;
        if (!options.liked) options.only = false;
        notify?.('liked');
      }
      if (b === expand) {
        options.open = !options.open;
        notify?.('opened');
      }
      if (b.dataset.food !== undefined) {
        options.only = b.dataset.food === '收藏';
        options.query = options.only ? '' : b.dataset.food;
        search.value = options.query;
      }
      if (b.dataset.delta) options.people = Math.min(12, Math.max(1, options.people + Number(b.dataset.delta)));
      update();
      if (b === expand && options.open)
        requestAnimationFrame(() => {
          const scroller = target.closest('.story-canvas-host');
          if (scroller) scroller.scrollTop = scroller.scrollHeight;
          else steps.scrollIntoView({ block: 'nearest' });
        });
    });
    update();
  }

  const sheet = outer.body;
  const $ui = (s) => $(outer.root, s);
  const box = (el) => el.getBoundingClientRect();
  const within = (x, min, max) => Math.min(Math.max(x, min), Math.max(min, max));
  const nativeNarrow = () => window.matchMedia('(max-width: 820px)').matches;
  const FL = 'sample-sakura',
    GM = 'sample-tide',
    DN = 'sample-dinner';
  const hub = '.summon-hub-row',
    sendButton = '.composer-send',
    travel = '[data-id=sample-sakura][data-action=select-room]',
    projectRow = '[data-id=sample-tide][data-action=select-room]',
    dinnerRow = '[data-id=sample-dinner][data-action=select-room]';
  const arrow =
    '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>';
  const book = [
    [],
    [
      {
        scene: 'begin',
        point: sendButton,
        title: '零散的事，先在主群聊',
        body: '左边的 <strong>Summon</strong> 就是主群。随口一问也从这里开始，不用先建群、配 Bot。点 ↑ 问问周末去哪儿。',
        draft: talk[0][1],
        go: '问问周末去哪儿',
      },
      {
        scene: 'weekend',
        point: sendButton,
        title: '看樱花不错，带爸妈呢？',
        body: '它先推荐了去处和吃的，还准备了雨天的备选。顺着最感兴趣的一条，把想带谁去也告诉它。',
        draft: talk[2][1],
        go: '问问哪一段好走',
      },
      {
        scene: 'bloom',
        point: sendButton,
        title: '避开上坡，再安排一顿饭',
        body: '长椅边就能看花，爸妈少走一段。再定下时间，顺便把早午饭安排进去。',
        draft: talk[4][1],
        go: '定在周六上午',
      },
      {
        scene: 'separated',
        point: travel,
        title: '聊深入了，就有了轻量话题',
        body: '聊了几轮，或看出你特别在意这件事，Summon 就会把相关消息整理成<strong>轻量对话</strong>。像开发工具里的一条独立会话，点「周末赏樱」接着聊。',
        go: '打开周末赏樱',
      },
      {
        scene: 'walk',
        point: sendButton,
        title: '它还想到了出门提醒',
        body: '刚才说的爸妈、长椅和早午饭都跟过来了。路线排好了，请它明早提醒你带水。',
        draft: talk[6][1],
        go: '约好明早 8 点',
      },
      {
        scene: 'promise',
        point: hub,
        title: '话题会收起，也能再找回来',
        body: '一阵子没聊的话题会自动收起。在主群问“上次赏樱的路线呢？”就能找回。快到约好的时间，它也可能自己浮上来。点 Summon 回主群。',
        go: '回主群，等到明早',
        cut: ['周五 18:00', '14 小时后', '周六 08:00', '带爸妈去看樱花', 'bloom'],
      },
      {
        scene: 'alarm',
        point: '[data-card-action=ack]',
        title: '周六 08:00，出门的提醒到了',
        body: '路线和要带的东西一起送到了主群。点「知道了」，陪爸妈出门吧。',
        go: '知道了，出发',
        cut: ['周六 08:00', '6 小时后', '周六 14:00', '从公园回家，打开游戏工程', 'play'],
      },
    ],
    [
      {
        scene: 'afternoon',
        point: sendButton,
        title: '回到主群，试试做一关游戏',
        body: '手头有个横版跳跃游戏，需要有人懂关卡、有人懂代码。在主群说说想做的玩法，看看 Summon 怎么安排。',
        draft: gameRequest,
        go: '设计一关熔岩城堡',
      },
      {
        scene: 'request',
        point: '.prompt-option[data-opt-id=start]',
        title: '先确认工程和读取范围',
        body: '这次要参考本地代码。确认示例目录后，队友只读工程、先给方案。这里是练习，不会访问你的文件。',
        go: '就用这个目录，先做设计',
      },
      {
        scene: 'project',
        point: projectRow,
        title: '需要几位队友，就开正式群聊',
        body: '工程任务重、需要多人协作时，Summon 可以把轻量话题升级为<strong>正式群聊</strong>。这次需求一开始就很明确，它直接建好了「游戏关卡设计」。',
        go: '看看群里的队友',
      },
      {
        scene: 'game',
        point: '.chat-title-pill',
        title: '队友已经自动配好了',
        body: '<strong>关卡设计师</strong>安排跳跃路线，<strong>玩法程序员</strong>检查存档和城门。Summon 已经把目标和分工告诉了他们。点群名看看。',
        go: '看看群成员',
      },
      {
        scene: 'details',
        point: '.profile-members',
        title: '换个群，还是熟悉你的队友',
        body: 'Bot 可以在多个群工作。下个项目也需要关卡设计师时，Summon 会优先请回这位队友。你偏爱怎样的难度，他还记得，各群的任务分开跟进。',
        go: '再看工程目录',
      },
      {
        scene: 'details',
        point: '.room-workspaces-card',
        title: '工作区也挂好了',
        body: '群工作区用来收方案和资料，附属工作区指向原来的游戏工程。这次只读分析，代码留在原处。',
        go: '回群看任务进度',
      },
      {
        scene: 'game',
        point: '.cwb-main',
        title: '同时做两项工作',
        body: '现在输入框上方有两项进度。点开就能看到各自在查什么。',
        go: '展开任务进度',
      },
      {
        scene: 'concurrent',
        point: '.work-loose-list',
        title: '两项工作正在并行',
        body: '关卡设计师在用 AGY 量跳跃距离，玩法程序员同时用 Claude Code 查存档和开门逻辑。引擎在忙，你还可以接着聊。',
        go: '收起进度，补个要求',
      },
      {
        scene: 'game',
        point: sendButton,
        title: '掉进岩浆，要从头跑吗？',
        body: '如果想让新手也能玩得开心，直接在群里补充要求，不必等队友完成。',
        draft: dispatch,
        go: '给新手留条退路',
      },
      {
        scene: 'clue',
        point: '.chat-message.incoming .message-bubble',
        title: '工作没停，新要求也传到了',
        body: '存档旗要放在哪儿，复活后哪些星星要保留？Summon 已经把新要求分别交给两位队友了。',
        go: '看看关卡草图',
        cut: ['周六 14:04', '6 分钟后', '周六 14:10', '熔岩城堡，第一版关卡设计出炉', 'castle'],
      },
      {
        scene: 'result',
        point: '.composer-plus',
        title: '周六 14:10，试走这条路线',
        body: '从第一颗星跳到存档旗，再搭石台去开门。想给队友补张手绘草图？点输入框左边的 <strong>＋</strong>。',
        go: '看附件入口',
      },
      {
        scene: 'attach',
        point: '.composer-attach-menu',
        title: '草图和参考图都能发',
        body: '可以把你想改的地方画出来，发给队友一起看。示例不会打开本机文件。',
        go: '再看闪电按钮',
      },
      {
        scene: 'result',
        point: '.composer-speed-btn',
        onlySpeed: true,
        title: '闪电可以加快回复速度',
        body: '点闪电看可用的加速档位。能否加速，取决于当前模型和接入的 API 或导入的订阅。',
        go: '查看加速档位',
      },
      {
        scene: 'speed',
        point: '.speed-popover',
        onlySpeed: true,
        title: '需要快一点时再开启',
        body: '支持时可让主模型更快回复，可能多用订阅额度或产生额外费用。这里仅演示入口，保持原来的档位。',
        go: '回主群，准备晚饭',
        cut: ['周六 14:10', '4 小时后', '周六 18:10', '冰箱里还有什么？', 'kitchen'],
      },
    ],
    [
      {
        scene: 'eveningHub',
        point: sendButton,
        title: '周六 18:10，想把好菜攒起来',
        body: '这次你已经知道要单独留个地方。直接在主群说“帮我建个吃饭群”，Summon 就知道怎么办。',
        draft: dinnerRequest,
        go: '请 Summon 帮我安排',
      },
      {
        scene: 'family',
        point: dinnerRow,
        title: '吃饭群也自动建好了',
        body: '点左边的「吃饭群」。它不需要工程目录，也不用为一顿饭专门组队。',
        go: '进吃饭群',
      },
      {
        scene: 'dinner',
        point: sendButton,
        title: '今晚吃什么？',
        body: '告诉它冰箱里有番茄、鸡蛋和剩米饭，看看怎么搭成一顿晚饭。',
        draft: evening[1][1],
        go: '问问今晚做什么',
      },
      {
        scene: 'recipe',
        point: '.chat-message.incoming .message-bubble',
        title: '周六 18:13，试试番茄滑蛋盖饭',
        body: '两人份的用量和做法都有了。先照着做，等吃完再决定要不要留着这道菜。',
        go: '开饭',
        cut: ['周六 18:13', '30 分钟后', '周六 18:43', '这碗盖饭，下次还想吃', 'meal'],
      },
      {
        scene: 'recipe',
        point: sendButton,
        title: '周六 18:43，吃完了，留给下次',
        body: '不用整理格式，告诉 Summon 想记下这道菜，看看它还会建议什么。',
        draft: evening[3][1],
        go: '记下这道菜',
      },
      {
        scene: 'suggest',
        point: '.chat-message.incoming .message-bubble',
        title: '菜谱已经记下，要做个面板吗？',
        body: 'Summon 听出你以后还要查找，主动提出做一个能按食材搜索的面板。是否生成，由你决定。',
        go: '好，做一个面板',
        alt: '只记菜谱就好',
        action: 'offer',
      },
      {
        scene: 'built',
        point: '[data-action=canvas-mode-canvas]',
        title: '你的面板在「画布」里',
        body: '群里的自定义页面叫作画布。点右上角「画布」，打开刚才那道菜。',
        go: '打开我家菜谱',
      },
      { scene: 'built', canvas: true },
      {
        scene: 'built',
        point: sendButton,
        title: '面板也能继续改',
        body: '回到群聊，把想增加的功能说出来。稍后在同一个画布里就能看到变化。',
        draft: change[1],
        go: '加上收藏按钮',
      },
      {
        scene: 'change',
        point: '[data-action=canvas-mode-canvas]',
        title: '改好了，回画布看看',
        body: '原来的菜谱还在。打开画布，点新出现的爱心，把这道菜放进「还想吃」。',
        go: '查看新面板',
      },
      { scene: 'change', canvas: true, custom: true },
    ],
  ];
  const allProjectSteps = book[2].slice();
  const offerAt = book[3].findIndex((s) => s.action === 'offer'),
    editAt = book[3].findIndex((s) => s.scene === 'built' && s.draft),
    newAt = book[3].findIndex((s) => s.scene === 'change');
  let paused = false,
    passage = null;
  let guide = null,
    phase = 0,
    page = 0,
    account = 'roles',
    free = false,
    anchor = null,
    caption = null,
    linkLine = null,
    item = null,
    queue = 0,
    changed = false,
    declined = false,
    extra = null,
    home = false,
    canvasShown = false;
  let currentMeal = { query: '', only: false, liked: false, custom: false, people: 2, open: false },
    menuShown = false;
  const guideOn = () => !!guide && phase > 0 && !free && !canvasShown && !pendingTurn;
  const brandAvatar = (size) =>
    window.SummonAvatars.render(brandFace, size, {
      state: 'idle',
      key: 'guide-helper-' + size,
      identity: 'guide-helper',
      preview: size > 16,
    });

  function clearGuide() {
    cancelAnimationFrame(queue);
    if (caption) caption.hidden = true;
    if (linkLine) linkLine.hidden = true;
    if (anchor) anchor.classList.remove('learn-target');
    anchor = null;
  }
  function enter() {
    applySpeedSupport();
    if (!guide) {
      guide = newNode(story);
      sheet.insertBefore(guide, outer.app);
      sheet.classList.add('learn-active');
      caption = $(guide, '.learn-hint');
      linkLine = $(guide, '.learn-pointer');
      guide.addEventListener('click', onBar);
      guide.addEventListener('submit', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      const bar = $(guide, '.learn-top');
      bar.addEventListener('mousedown', (e) => {
        if (e.button === 0 && !e.target.closest('button,nav')) host.drag();
      });
      bar.addEventListener('dblclick', (e) => {
        if (!e.target.closest('button,nav')) host.maximize();
      });
      for (const el of many(guide, '[data-brand]')) el.innerHTML = iconsDemo[el.dataset.brand] || '';
    }
    show(false);
  }

  function exitGuide() {
    cancelReply();
    stopCut();
    clearGuide();
    host.exit();
  }
  function updateRemotePage() {
    const panel = $(guide, '.we-remote');
    const signedIn = host.signedIn();
    const enter = $(panel, '[data-practice]');
    $(panel, '[data-login-later]').hidden = signedIn;
    $(panel, '.we-signed-in').hidden = !signedIn;
    enter.textContent = signedIn ? '去主群聊聊周末 →' : '先在本机体验 →';
  }
  function showRemotePage() {
    const panel = $(guide, '.we-remote');
    updateRemotePage();
    $(panel, '.we-host-face').innerHTML = teamFace('chat', 70);
    setHydrated(panel);
    many(panel, '.we-signal').forEach((dot, i) => {
      const dx = i ? 50 : -75;
      dot.getAnimations().forEach((animation) => animation.cancel());
      dot.animate([
        { opacity: 0, transform: 'translateX(0)' },
        { opacity: 1, offset: 0.25 },
        { opacity: 1, offset: 0.7 },
        { opacity: 0, transform: 'translateX(' + dx + 'px)' },
      ], { duration: 1900, delay: i * 350, iterations: motion.matches ? 1 : Infinity });
    });
    reveal(panel);
  }
  function setupScreen() {
    $(guide, '.learn-setup').scrollTop = 0;
    window.SummonAvatars.release('summon-welcome-intro');
    for (const sec of many(guide, '[data-intro]')) sec.hidden = sec.dataset.intro !== account;
    if (account === 'roles') {
      drawDeck();
      return;
    }
    $(guide, '.we-deck').replaceChildren();
    if (account === 'remote') return showRemotePage();
    host.mount(account, guide);
    reveal($(guide, '[data-intro="' + account + '"]'));
  }
  function onBar(e) {
    e.stopPropagation();
    if (e.target.closest('[data-ob-action],.story-provider')) return;
    const b = e.target.closest('button');
    if (!b) return;
    e.preventDefault();
    if (b.dataset.act === 'finish-turn') {
      deliverReply();
      return;
    }
    if (pendingTurn && b.dataset.part === undefined && b.dataset.act !== 'exit') return;
    if (b.dataset.act === 'skip-time') {
      stopCut(true);
      return;
    }
    if (b.dataset.part !== undefined) {
      cancelReply();
      stopCut();
      paused = false;
      slideNumber = 0;
      phase = Number(b.dataset.part);
      page = 0;
      declined = false;
      account = 'roles';
      extra = null;
      show();
      return;
    }
    if (b.dataset.ask) {
      askHere(b.dataset.ask);
      return;
    }
    if (b.dataset.example !== undefined) {
      chooseExample($(guide, '.we-deck'), Number(b.dataset.example));
      return;
    }
    const a = b.dataset.act;

    if (a === 'remote') {
      account = 'remote';
      show();
      return;
    }
    if (a === 'website') return host.visitSite();
    if (a === 'setup-back') {
      account = host.connection() ? 'ready' : 'connect';
      show();
      return;
    }
    if (a === 'exit') {
      exitGuide();
      return;
    }
    if (a === 'resume') {
      show(false);
      return;
    }
    if (a === 'hide') {
      explore();
      return;
    }
    if (a === 'next') {
      forward();
      return;
    }
    if (a === 'back') {
      back();
      return;
    }
    if (a === 'restore') {
      show(false);
      return;
    }
    if (a === 'decline') {
      startReply('later', () => {
        declined = true;
        show();
      });
      return;
    }
    if (a === 'again') {
      page = offerAt;
      declined = false;
      show();
      return;
    }
    if (a === 'faq') {
      extra = extra ? null : 'faq';
      drawHint(false);
      return;
    }
    if (a === 'roles') {
      slideNumber = introSlides.length - 1;
      account = 'roles';
      show();
      return;
    }

    if (a === 'switch') {
      account = 'connect';
      show();
      return;
    }
  }
  function back() {
    if (extra) {
      show(false);
      return;
    }
    if (pendingTurn) {
      cancelReply();
      show(false);
      return;
    }
    if (!phase && account === 'roles') {
      changeSlide(slideNumber - 1);
      return;
    }
    if (!phase && account === 'connect') {
      changeSlide(introSlides.length - 1);
      return;
    }
    extra = null;
    if (paused) paused = false;
    else if (declined) declined = false;
    else if (page > 0) page--;
    else if (phase > 0) {
      phase--;
      page = Math.max(0, book[phase].length - 1);
      if (!phase) {
        account = 'roles';
        slideNumber = 0;
      }
    } else if (account === 'ready') account = 'connect';
    else account = 'roles';
    show();
  }
  function beginCut([from, elapsed, at, where, art]) {
    if (passage || !guide) return;
    const cover = $(guide, '.story-cut');
    const state = { cover, shown: false };
    passage = state;
    setNight(cover, art);
    $(cover, '.story-time-from').textContent = from;
    $(cover, '.story-elapsed').textContent = elapsed;
    $(cover, '.story-time-at').textContent = at;
    $(cover, '.story-where').textContent = where;
    cover.hidden = false;
    outer.app.inert = true;
    caption.inert = true;
    $(guide, '.learn-top').inert = true;
    $(cover, '.story-cut-skip').focus({ preventScroll: true });
    // Swap the room only behind a fully opaque transition. Timing follows the
    // actual fade so a slow first render cannot consume the illustration.
    const fade = motion.matches ? 220 : 350;
    state.fade = cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, easing: 'ease-out' });
    reveal($(cover, '.story-interval'), 170, 390);
    state.fade.onfinish = () => {
      if (passage !== state) return;
      state.shown = true;
      advancePage();
      state.fade = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
        delay: 2000, duration: fade, easing: 'ease-in', fill: 'forwards',
      });
      state.fade.onfinish = () => {
        if (passage === state) stopCut(true);
      };
    };
  }
  function stopCut(finish = false) {
    const state = passage;
    if (!state) return;
    passage = null;
    state.fade?.cancel();
    state.cover.hidden = true;
    outer.app.inert = false;
    if (!guide) return;
    caption.inert = false;
    $(guide, '.learn-top').inert = false;
    if (finish) {
      if (!state.shown) advancePage();
      reflow();
      if (!caption.hidden) $(caption, '.learn-go')?.focus({ preventScroll: true });
    }
  }
  function forward() {
    if (!guide || passage || pendingTurn || quietHint) return;
    if (!phase && account === 'roles' && slideNumber < introSlides.length - 1) {
      changeSlide(slideNumber + 1);
      return;
    }
    if (!phase) {
      if (account === 'roles') account = host.connection() ? 'ready' : 'connect';
      else if (account === 'connect') return;
      else {
        phase = 1;
        page = 0;
      }
      show();
      return;
    }
    if (changed) {
      show(false);
      return;
    }
    if (extra?.nodes) {
      startReply('faq', replyHere, extra.nodes);
      return;
    }
    if (extra) {
      show();
      return;
    }
    if (paused) {
      paused = false;
      show();
      return;
    }
    if (!free && (item?.draft || item?.scene === 'request' || item?.action === 'offer' || declined)) {
      const target = declined ? 'built' : book[phase][page + 1]?.scene;
      if (target) {
        startReply(target, advancePage);
        return;
      }
    }
    if (item?.cut && !free) return beginCut(item.cut);
    advancePage();
  }
  function advancePage() {
    if (declined) {
      declined = false;
      page = offerAt + 1;
    } else if (page < book[phase].length - 1) page++;
    else if (phase < 3) {
      phase++;
      page = 0;
    } else {
      completeWeekend();
      return;
    }
    extra = null;
    show();
  }
  function status(f, text) {
    const n = document.createElement('div');
    n.className = 'sb-local-notice';
    n.setAttribute('role', 'status');
    n.textContent = text;
    $ui('.sb-local-notice')?.remove();
    sheet.append(n);
    setTimeout(() => n.remove(), 2800);
  }
  let painted = null;
  function paint(screen) {
    const roomChanged = painted?.room !== screen.room;
    painted = screen;
    canvasShown = false;
    menuShown = false;
    const old = $(outer.side, 'summon-wordmark');
    const s = newNode('<aside>' + screen.side + '</aside>');
    if (old) $(s, 'summon-wordmark')?.replaceWith(old);
    outer.side.replaceChildren(...s.childNodes);
    outer.main.innerHTML = screen.body;
    if (guide) {
      if (!canTeachSpeed(host.connection()))
        for (const el of many(outer.main, '.composer-speed-popover-host,.composer-speed-btn,.speed-header-control'))
          el.remove();
      if (screen.room === GM && screen.game === 8) appendLevelPlan();
      if (phase === 2 && host.connection()?.kind === 'api') {
        const note = $ui('.speed-billing-bar');
        if (note) note.textContent = '加速可能产生额外费用，具体以所选 API 为准。';
      }
    }
    setHydrated(outer.side);
    setHydrated(outer.main);
    if (roomChanged && !passage) reveal(outer.main, 0, 360);
    const log = $(outer.main, '.messages');
    if (log) {
      log.scrollTop = log.scrollHeight;
      requestAnimationFrame(() => {
        if (log.isConnected) log.scrollTop = log.scrollHeight;
      });
    }
    const input = $ui('#message-input');
    if (input) input.setAttribute('spellcheck', 'false');
  }
  function syncDraft(f, field) {
    const val = field.tagName === 'TEXTAREA' ? field.value : field.innerText;
    const send = $ui('.composer-send');
    if (send) send.disabled = !val.trim();
  }
  function write(text) {
    const field = $ui('#message-input');
    if (!field) return;
    if (field.tagName === 'TEXTAREA') field.value = text;
    else field.textContent = text;
    syncDraft(outer, field);
  }
  function submitPreview(f, form) {
    if (pendingTurn || quietHint) return;
    if (guideOn() && item?.draft) {
      forward();
      return;
    }
    status(f, '这是练习，消息不会发送。回到主群就能开始真实对话。');
  }
  function explore() {
    if (!guide || !phase) return;
    cancelReply();
    free = true;
    clearGuide();
    $(guide, '.learn-resume').hidden = false;
  }
  function show(animate = true) {
    if (!guide) return;
    cancelReply();
    clearGuide();
    free = false;
    extra = null;
    changed = false;
    canvasShown = false;
    menuShown = false;
    sheet.classList.toggle('learn-tight', sheet.clientWidth <= 720);
    sheet.dataset.guidePage = phase ? 'story' : 'setup';
    if (phase || account === 'roles' || account === 'remote') host.unmount();
    if (!phase || (phase === 2 && page === 0)) applySpeedSupport();
    for (const b of many(guide, '[data-part]')) b.setAttribute('aria-pressed', String(+b.dataset.part === phase));
    $(guide, '.learn-resume').hidden = true;
    $(guide, '.learn-setup').hidden = !!phase;
    if (!phase) {
      outer.main.replaceChildren();
      outer.side.replaceChildren();
      setupScreen();
      return;
    }
    item = paused
      ? {
          scene: 'paused',
          point: '.chat-message.incoming .message-bubble',
          title: '没有建群，也没读取工程',
          body: '范围由你决定。现在留在主群，只聊关卡玩法。也可以回去重新看示例目录。',
          go: '再看示例目录',
        }
      : declined
        ? {
            scene: 'later',
            point: '.chat-message.incoming .message-bubble',
            title: '菜谱还在，面板可以以后再做',
            body: '以后直接回吃饭群问「那碗番茄盖饭怎么做？」就能接着找。你也可以随时再说“做个菜谱面板吧”。',
            go: '现在做个面板',
          }
        : book[phase][page];
    outer.app.classList.remove('sidebar-collapsed');
    const listNeeded = [hub, travel, dinnerRow, projectRow].includes(item.point);
    outer.app.classList.toggle('mobile-room', !nativeNarrow() || !listNeeded);
    paint(stories[item.scene]);
    if (item.canvas) {
      drawCanvas(item.custom);
      return;
    }
    if (item.scene === 'details') {
      const panel = $ui('.detail-panel'),
        card = $ui(item.point);
      if (panel && card) {
        const rect = box(panel),
          elem = box(card);
        if (elem.bottom > rect.bottom)
          panel.scrollTop += (elem.top - rect.top) / (rect.height / panel.offsetHeight) - 32;
      }
    }
    if (item.draft) write(item.draft);
    if (item.scene === 'request') {
      const card = $ui('.prompt-card'),
        log = $ui('.messages');
      if (card && log && card.offsetHeight > log.clientHeight - 20) card.scrollIntoView({ block: 'start' });
    }
    if (animate) {
      const newcomer =
        item.scene === 'separated'
          ? $ui(travel)
          : item.scene === 'project'
            ? $ui(projectRow)
            : item.scene === 'family'
              ? $ui(dinnerRow)
              : item.scene === 'concurrent'
                ? $ui('.work-panel-drawer')
                : many(outer.main, '.chat-message').at(-1);
      reveal(newcomer, 0, 340);
    }
    drawHint(animate);
  }

  const repeatArt = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
  const gleam = (x, y, r, c = '#ffdfa1', delay = 0) =>
    `<g transform="translate(${x} ${y}) scale(${r / 10})" fill="${c}"><path class="we-gleam" style="animation-delay:-${delay}s" d="M0-11 Q1-1 10 0 Q1 1 0 11 Q-1 1-10 0 Q-1-1 0-11"/></g>`;
  function castleLevel() {
    const blocks = (x, y, n) => {
      const w = n * 16;
      return `<g transform="translate(${x},${y})">
    <rect width="${w}" height="106" fill="#2e253f"/>
    ${repeatArt(6, (j) => repeatArt(n - 1, (k) => `<rect x="${k * 16 + (j % 2 ? 4 : 12)}" y="${j * 12 + 8}" width="14" height="10" fill="${['#513056', '#432d4f', '#392b47', '#633a64'][(j * j + 3 * k + j) % 4]}"/>`))}
    <rect width="${w}" height="11" fill="#8b505b"/><rect y="-3" width="${w}" height="6" fill="#f8c182"/>
    ${repeatArt(n, (i) => `<rect x="${i * 16 + 2}" y="3" width="12" height="${i % 3 === 0 ? 13 : 7}" fill="#c97465"/>`)}
   </g>`;
    };
    const star = (id, x, y) =>
      `<g transform="translate(${x} ${y})"><g data-pickup="${id}"><g class="we-loot" style="animation-delay:-${id * 0.4}s"><circle r="20" fill="#ffdd65" opacity=".15"/><path d="M0-15 5-6 15-4 8 4 9 14 0 9 -10 14 -8 4 -15-4 -5-6Z" fill="#ffcf43" stroke="#fff4a5" stroke-width="2.5"/><path d="M0-10 0 1 -10-3 -4-3Z" fill="#fffee2"/></g></g></g>`;
    const tower = (x, y, w) =>
      `<g transform="translate(${x} ${y})"><path d="M0 0v-9h${w / 5}v9h${w / 5}v-9h${w / 5}v9h${w / 5}v-9h${w / 5}v210H0Z" fill="#382847"/><rect x="-3" width="${w + 6}" height="8" fill="#512f56"/><path d="M${w / 2 - 3} 32v-13l3-4 3 4v13z" fill="#f69b6e"/></g>`;
    return `<svg class="we-level" viewBox="0 0 640 228" role="img" aria-label="第二关熔岩城堡。跳过熔岩，点亮存档旗，搭移动石台收集星星开门。" xmlns="http://www.w3.org/2000/svg">
  <rect width="640" height="228" fill="#33294f"/>
  ${repeatArt(12, (i) => `<rect y="${i * 12 + 24}" width="640" height="12" fill="#ed8268" opacity="${0.017 * (i + 2)}"/>`)}
  <circle cx="451" cy="75" r="64" fill="#fbaa73" opacity=".08"/><circle cx="451" cy="75" r="50" fill="#ffc480" opacity=".13"/><circle cx="451" cy="75" r="37" fill="#ffcd8f"/>
  <path d="M0 123 72 65 129 115 168 87 210 125 262 75 334 129 399 79 464 135 561 72 640 92V228H0Z" fill="#935269"/>
  ${repeatArt(26, (i) => `<rect x="${(i * 79 + 5) % 626}" y="${((i * 37 + 11) % 82) + 5}" width="2" height="2" fill="#ffe7ca" opacity="${0.35 + 0.13 * (i % 4)}"/>`)}
  ${tower(-15, 76, 42)}${tower(52, 101, 42)}${tower(156, 94, 39)}${tower(319, 86, 44)}${tower(483, 109, 38)}${tower(572, 65, 64)}
  <path d="M0 135Q63 58 133 127L208 169 321 113H378Q429 85 485 129L537 103 608 110V228H0Z" fill="#392743" opacity=".72"/>
  <rect y="200" width="640" height="28" fill="#ff8141"/><rect y="211" width="640" height="18" fill="#d33c36"/>
  <g class="we-lava">${repeatArt(30, (i) => `<path d="M${i * 24 - 24} 205v-6h12v-4h12v10" fill="#ffcf52"/><rect x="${i * 24 - 18}" y="${213 + (i % 2) * 7}" width="13" height="4" fill="#ff9240"/>`)}</g>
  ${repeatArt(18, (i) => `<rect class="we-ash" style="animation-delay:-${i * 0.29}s" x="${i < 7 ? 149 + ((i * 13) % 58) : 328 + ((i * 33) % 153)}" y="${194 - ((i * 11) % 36)}" width="3" height="4" fill="#ffb34e"/>`)}
  ${blocks(0, 164, 9)}${blocks(212, 142, 7)}${blocks(496, 154, 9)}
  <path d="M359 167H446" stroke="#ffcd99" opacity=".6" stroke-dasharray="3 7" stroke-width="2"/>
  <g data-ferry><rect x="351" y="160" width="66" height="12" rx="2" fill="#683f52"/><rect x="349" y="157" width="70" height="6" rx="1" fill="#ffbc78"/><path d="m378 168 6 3 6-3" fill="none" stroke="#ffae60" stroke-width="2"/></g>
  <path d="M575 154v-54h6v-7h8v-5h22v5h8v7h6v54" fill="#201c35" stroke="#a56976" stroke-width="6"/>
  <g data-door><path d="M581 154v-49l10-8h17l11 8v49" fill="#764051"/><path d="M591 99v55m9-57v57m9-55v55" stroke="#472744" stroke-width="4"/><rect x="581" y="122" width="38" height="8" fill="#cb8256"/><rect x="594" y="117" width="12" height="14" rx="2" fill="#ffdc7a"/><circle cx="600" cy="123" r="2.5" fill="#57324a"/></g>
  <path d="M236 141V85" stroke="#fff0ce" stroke-width="4"/><circle cx="236" cy="84" r="4" fill="#ffda81"/><path d="M238 88h30l-7 9 7 9h-30z" fill="#5bdfb3"/><circle cx="248" cy="97" r="4" fill="#fff1a0"/>
  ${star(0, 93, 136)}${star(1, 288, 114)}${star(2, 545, 126)}
  <g transform="translate(35 164)"><g data-runner>
   <path d="M-6-9h5v9h-9v-4h4zm8 0h5v5h4v4H2z" fill="#181a32"/>
   <path d="M-10-21v-10h4v-4H5v4h5v16H7v11H-8v-11h-2z" fill="#4ba79a"/>
   <path d="M-9-27v-5h3v-3H5v4H0v4zM-9-13h5v6h-5" fill="#a0ffe2"/>
   <rect x="-5" y="-28" width="17" height="10" rx="2" fill="#ffdda6"/><rect x="5" y="-27" width="3" height="5" fill="#2c1c35"/>
   <path d="M-9-18h20v4H-8v-1h-8v-3h-7v-5h10v3h4z" fill="#ff725d"/>
  </g></g>
  ${gleam(135, 51, 6)}${gleam(260, 32, 6, '#fff2de', 1)}${gleam(531, 54, 6)}
 </svg>`;
  }
  function runLevel(root) {
    const node = root?.querySelector('.we-level');
    if (!node) return;
    const tracks = [];
    const move = (sel, keyframes) => {
      const animation = node.querySelector(sel).animate(keyframes, {
        duration: 9300, iterations: motion.matches ? 1 : Infinity, fill: 'both', easing: 'linear',
      });
      tracks.push(animation);
      return animation;
    };
    const key = (offset, x, y) => ({ offset, transform: 'translate(' + (x - 35) + 'px,' + (y - 164) + 'px)' });
    function jump(a, b, x, y, X, Y, h) {
      return Array.from({ length: 26 }, (_, i) => {
        const u = i / 25;
        return key(a + (b - a) * u, x + (X - x) * u, y + (Y - y) * u - 4 * h * u * (1 - u));
      });
    }
    move('[data-runner]', [
      key(0, 35, 164),
      key(0.04, 35, 164),
      ...jump(0.15, 0.29, 122, 164, 230, 142, 61),
      key(0.32, 230, 142),
      ...jump(0.4, 0.52, 304, 142, 384, 160, 56),
      ...jump(0.66, 0.798, 432, 160, 515, 154, 69),
      key(0.93, 599, 154),
      key(1, 599, 154),
    ]);
    move(
      '[data-ferry]',
      [0, 0.21, 0.52, 0.66, 0.9, 1].map((offset, i) => ({
        offset,
        transform: 'translateX(' + [0, 48, 0, 48, 0, 0][i] + 'px)',
      })),
    );
    const pickups = [0.11, 0.37, 0.841];
    const unlock = (stars) => {
      const start = pickups[stars - 1] + .005;
      return [
        { offset: 0, opacity: 1 },
        { offset: start, opacity: 1, transform: 'translateY(0px)' },
        { offset: start + .054, opacity: 0, transform: 'translateY(-37px)' },
        { offset: 1, opacity: 0, transform: 'translateY(-37px)' },
      ];
    };
    const door = move('[data-door]', unlock(3));
    pickups.forEach((v, i) =>
      move('[data-pickup="' + i + '"]', [
        { offset: 0, opacity: 1 },
        { offset: v, opacity: 1, transform: 'translateY(0px)' },
        { offset: v + 0.032, opacity: 0, transform: 'translateY(-22px)' },
        { offset: 1, opacity: 0, transform: 'translateY(-22px)' },
      ]),
    );
    return (stars) => {
      door.effect.setKeyframes(unlock(stars));
      for (const track of tracks) {
        track.currentTime = 0;
        track.play();
      }
    };
  }

  let slideNumber = 0,
    finished = false;
  const introSlides = [
    {
      name: '认识 Summon',
      title: '你好，我是 Summon',
      detail: '这是你和一群 AI 队友一起做事的地方。群里的每位队友叫作 Bot，我是你遇到的第一位。把想做的事告诉我就好，需要帮手时，我会找来合适的队友一起做。',
      go: '认识一位 Bot',
    },
    {
      name: 'Bot 怎样分工和积累经验',
      title: '出行规划师怎样越聊越懂你？',
      detail: '你在群里只和一位出行规划师打交道。它能一边听你补充要求，一边查路线，还能从上次出行中吸取经验。每个 Bot 背后都有<strong>一组精心设计、各有分工的对话</strong>，一起帮它做好自己的工作。',
      note: '就拿这次赏樱来说，<strong>快读</strong>判断该不该接话，<strong>主对话</strong>跟你商量行程，需要核实路况时再交给<strong>研究对话</strong>。回来后，你随口说一句「爸妈走得很舒服」，它就有机会通过<strong>反思</strong>，把这次选路的经验记下来。',
      go: '主模型做了什么？',
    },
    {
      name: '主模型与上下文',
      title: '主模型怎么听懂「还按上次的来」？',
      detail: '「还按上次的来」，指的是再去东门，还是尽量走平路？在主对话里，负责读懂你的意思、判断接下来该问什么或做什么的 AI，就是<strong>主模型</strong>。',
      note: '每次接话前，Summon 都会为这位 Bot 整理相关的群消息、偏好和工作进展。这些随问题一起交给模型的信息，就叫<strong>上下文</strong>。对话太长时，Summon 会把前文压缩成摘要，需要细节时还能翻回原记录。',
      go: '哪些订阅能接？',
    },
    {
      name: '订阅与模型 API',
      title: '有 Claude Code，为什么还要接主模型？',
      detail: '要让每位 Bot 带着自己的记忆接话，Summon 需要在每一轮都能<strong>自己准备上下文，直接调用模型</strong>。目前支持的 Codex、Grok 订阅和兼容的模型 API 都能这样用。',
      note: '登录 Claude Code（CC）或 Antigravity（AGY）后，订阅额度要由工具自己发起任务才能使用。Summon 可以把任务交给它们，但群聊里的 Bot 不能直接借用这份登录。若账号另有 API 额度，可以用对应的密钥单独接入。',
      go: '聊天和工作为什么要分开？',
    },
    {
      name: '聊天与工作并行',
      title: '关卡还在改，群里照样聊',
      detail: '群里几位队友轮流发言，如果每一句都要深思几分钟，你连补个要求都得等。所以<strong>聊天讲求及时</strong>。日常对话可以选反应快的主模型，调低思考深度，和队友边聊边定方向。',
      note: '真正改关卡，要读代码、算跳跃距离、反复试跑。Bot 会把这些费时的工作交给<strong>工作引擎</strong>深入处理，自己留在群里。你中途改了主意，它能接着协调正在做的事。',
      go: '多段对话会更费 Token 吗？',
    },
    {
      name: '内部对话与 Token 用量',
      title: '分成这么多段对话，划算吗？',
      detail: '<strong>Token</strong> 是计算模型读写用量的单位。每个 Bot 内部的对话各管一件事。你补一句「从小旗子复活」，只要相关的队友接着处理就好。大多数辅助对话只需要一小段上下文，快读和进度检查默认优先用模型支持的<strong>最低思考档</strong>。',
      note: '连续聊时，快读把新消息接在已有内容后面。开头越稳定，模型就越容易<strong>命中缓存</strong>，复用之前的计算。多一次快读也会消耗 Token，但能省去其他队友反复读完项目、深入推敲的工夫。这样，聊天能跟得上，试跳、改存档也能做得细。',
      go: '看看工作引擎怎样分工',
    },
    {
      name: '工作引擎与并行调度',
      title: '工作引擎分头做，关键选择你来定',
      detail: 'AGY 调好了平台间距，Claude Code 也改好了存档逻辑。其他关卡还在赶工，你不用挨个盯着。<strong>Summon 会分派工作、跟进进度，把需要你拍板的事带回群里。</strong>比如这一关，留点挑战，还是让新手更容易过？',
      note: 'Claude Code、AGY、Codex 这些开发工具接入后就是<strong>工作引擎</strong>，能在你授权的项目里读代码、改文件、跑命令。Summon 可以同时管理几十甚至上百个工作对话，实际并发量取决于设备、服务和额度。支持 ACP 协议的工具也能接入，比如配好适配器的 WorkBuddy。',
      go: '看看我该怎么配',
    },
    {
      name: '接入前的准备',
      title: '先接主模型，工作引擎可以稍后加',
      detail: '下一步先选群聊用的主模型。Summon 会检查它能不能正常回复、看懂图片。通过后，群里的 Bot 就能和你聊了。',
      note: '接下来会列出本机检测到的工作引擎。要让队友动手做项目，就启用已经装好、登录过的工具。现在只想聊聊，直接跳过也行。',
      go: '接入主模型',
    },
  ];

  const connectionExamples = [
    ['有 Codex 或 Grok 订阅', '选对应的订阅，按提示登录。如果这台电脑上已经登录过，看看能否直接导入。'],
    ['有模型 API 密钥', '选服务商，填入密钥并指定模型。比如想用 Claude 聊天，可以在这里选择 Anthropic API。'],
    ['只有 CC 或 AGY', '这份登录留给工作引擎用。群聊还需要一条模型连接。可以先看看自己的账号有没有单独的 API 额度。'],
  ];
  let exampleIndex = 0;
  function chooseExample(deck, index) {
    if (!connectionExamples[index] || index === exampleIndex) return;
    exampleIndex = index;
    for (const button of many(deck, '[data-example]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.example) === index));
    }
    const answer = $(deck, '[data-example-answer]');
    answer.textContent = connectionExamples[index][1];
    reveal(answer, 0, 240);
  }

  function canTeachSpeed(context) {
    const tiers = context?.chat_capabilities?.tiers;
    return ['fast', 'ultrafast'].some((tier) => tiers?.[tier]?.status === 'supported');
  }
  function applySpeedSupport() {
    const enabled = canTeachSpeed(host.connection());
    setLessonTiers(host.connection()?.chat_capabilities?.tiers);
    book[2] = allProjectSteps
      .filter((s) => enabled || !s.onlySpeed)
      .map((s) =>
        !enabled && s.scene === 'attach'
          ? {
              ...s,
              body: '截图可以指明想改的地方，日志能帮队友查问题。示例不会打开本机文件。先回主群准备晚饭吧。',
              go: '回主群，准备晚饭',
              cut: allProjectSteps.at(-1).cut,
            }
          : s,
      );
  }
  const tripStages = [
    ['快读', '判断该不该接话', '有人在问出行路线。出行规划师接下这条消息，其他队友可以继续忙自己的事。'],
    ['主对话', '弄清你说的「轻松」', '上次你说爸妈走坡路很累。规划师请研究对话查一查，哪条路平坦、沿途还能歇脚。'],
    ['研究对话', '对照两条路线', '西门近，却要爬台阶。东门到樱花堤一路平坦，还有长椅。主对话把东门路线推荐给你。'],
    ['记忆与反思', '记住这次为什么选对了', '陪爸妈出门，优先找有长椅的平路。下次换个群找这位规划师，它也能用上这条经验。'],
  ];
  function tripIllustration() {
    return `<div class="we-specialist">
      <div class="we-speech we-you" data-trip-request>周六带爸妈去赏樱，找条轻松点的路吧。</div>
      <div class="we-trip-steps" role="group" aria-label="出行规划师的内部对话，选择任一步查看，选择快读重播">
        <span class="we-trip-path" aria-hidden="true"><i></i></span>
        ${tripStages.map(([name], i) => `<button type="button" data-trip-step="${i}" aria-pressed="${!i}">
          <i aria-hidden="true"></i>${name}</button>`).join('')}
        <div class="we-traveller" aria-hidden="true">${teamFace('travel', 70)}</div>
      </div>
      <div class="we-trip-result" aria-live="polite" aria-atomic="true"><strong></strong><span></span></div>
    </div>`;
  }
  function playTrip(trip) {
    const steps = many(trip, '[data-trip-step]');
    const traveller = $(trip, '.we-traveller');
    const request = $(trip, '[data-trip-request]');
    const original = request.textContent;
    const result = $(trip, '.we-trip-result');
    let timer, current = 0;
    function showStep(index, play) {
      clearTimeout(timer);
      if (!trip.isConnected || trip.closest('[hidden]')) return;
      const [, action, detail] = tripStages[index];
      const end = tripStages.length - 1;
      steps.forEach((button, i) => {
        button.setAttribute('aria-pressed', String(i === index));
        button.classList.toggle('passed', i < index);
      });
      const from = current * 100;
      const to = index * 100;
      traveller.style.transform = `translateX(${to}%)`;
      $(trip, '.we-trip-path i').style.transform = `scaleX(${index / end})`;
      if (index !== current && !motion.matches) {
        traveller.animate([
          { transform: `translateX(${from}%)` },
          { transform: `translate(${(from + to) / 2}%, -18px)`, offset: .46 },
          { transform: `translateX(${to}%)` },
        ], { duration: 510, easing: 'ease-in-out' });
      }
      if (index === end || current === end) {
        request.textContent = index === end ? '刚从东门回来，爸妈说一路都很好走！' : original;
        reveal(request, 0, 270);
      }
      $(result, 'strong').textContent = action;
      $(result, 'span').textContent = detail;
      reveal(result, motion.matches ? 0 : 210, 340);
      current = index;
      // Only the illustration progresses. Choosing a later step holds it for reading.
      if (play && index < end) timer = setTimeout(() => showStep(index + 1, true), 3600);
    }
    steps.forEach((step, i) => step.addEventListener('click', () => showStep(i, i === 0)));
    showStep(0, true);
  }

  // Rounded historical input cache hits, by purpose. See docs/REAL_WORLD_CASES.zh-CN.md.
  function tokenIllustration() {
    const prefix = '<span class="we-cached"><span>角色职责</span><span>群内约定</span><span>第一跳简单点</span></span>';
    return `<div class="we-token-example" aria-label="同一位 Bot 在群里连续两次快读的简化示意">
      <div class="we-read-row"><strong>上次快读</strong>${prefix}</div>
      <div class="we-read-row"><strong>这次快读</strong>${prefix}<span class="we-added">从旗子复活</span></div>
      <div class="we-read-row we-read-legend"><span>前面相同，可复用缓存</span><span>新增要求</span></div>
      <small class="we-cache-sample">单机历史样本（4,118 次调用）中，快读约有 <b>52%</b> 的输入 Token 命中缓存，全部用途合计约 <b>92%</b>。实际命中率随模型和任务变化。</small>
    </div>`;
  }

  function engineIllustration() {
    // Nine sample levels, each with twelve jobs. This is a local illustration.
    const jobs = [
      ['AGY', '校准第一跳'], ['Claude Code', '写入存档点'], ['Codex', '检查碰撞范围'],
      ['AGY', '试跑新手路线'], ['Codex', '检查开门条件'], ['Claude Code', '修复重生位置'],
      ['Codex', '测算移动周期'], ['AGY', '测试连续跳跃'], ['Claude Code', '调整镜头跟随'],
      ['AGY', '检查落脚范围'], ['Claude Code', '同步星星数量'], ['Codex', '回放通关路线'],
    ];
    const rooms = Array.from({ length: 9 * jobs.length }, (_, i) => {
      const level = i % 9;
      const [engine, job] = jobs[(level + Math.floor(i / 9)) % jobs.length];
      const code = `${1 + Math.floor(level / 3)}-${1 + (level % 3)}`;
      return `<div class="we-job" data-tool="${engine}"><small>#${String(i + 1).padStart(3, '0')}<b>${engine}</b></small>
        <span>${code}　${job}</span></div>`;
    });
    const lane = (side) => {
      const rows = rooms.filter((_, i) => i % 2 === side).join('');
      return `<div class="we-stream" aria-hidden="true"><div>${rows}${rows}</div></div>`;
    };
    return `<div class="we-workshop">
      ${lane(0)}${lane(1)}
      <div class="we-deck-game">
        <div class="we-job-count">示例 · 后台正在协调 ${rooms.length} 个工作对话</div>
        <div class="we-deck-scene">${castleLevel()}<b>2-1　熔岩城堡</b></div>
        <div class="we-decision">
          <div aria-live="polite">第一跳和存档都改好了。几颗星能开门？</div>
          <div class="we-goals" role="group" aria-label="选择示例关卡的开门条件">
            <button type="button" data-unlock="1" aria-pressed="false">1 颗就能过</button>
            <button type="button" data-unlock="3" aria-pressed="false">集齐 3 颗</button>
          </div>
        </div>
      </div>
    </div>`;
  }
  function playWorkshop(stage, replay) {
    many(stage, '.we-stream > div').forEach((list, i) => {
      // Each lane contains two identical runs, so half its height is one full cycle.
      const frames = motion.matches ? (i ? [-41, -40] : [-3, -4]) : (i ? [-50, 0] : [0, -50]);
      const timing = motion.matches
        ? { duration: 3200, fill: 'both' }
        : { duration: i ? 86000 : 73000, delay: i ? -15500 : -4400, iterations: Infinity };
      list.animate(frames.map(y => ({ transform: `translateY(${y}%)` })), timing);
    });
    const buttons = many(stage, '[data-unlock]');
    const reply = $(stage, '.we-decision [aria-live]');
    buttons.forEach((button) => button.addEventListener('click', () => {
      const stars = Number(button.dataset.unlock);
      for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
      reply.textContent = stars === 1
        ? '好，第一颗星开门，另外两颗留给想挑战的人。'
        : '好，三颗星都拿到，大门才会打开。';
      reveal(reply, 0, 260);
      replay(stars);
    }));
  }

  function deckArt(n) {
    if (n === 0)
      return `<div class="we-orbit">
 <svg class="we-orbits" viewBox="0 0 690 250" aria-hidden="true"><circle cx="345" cy="125" r="105" fill="#e6edde"/><circle cx="345" cy="125" r="82" fill="#d4e4cf"/>
 ${gleam(235, 46, 11, '#b68145') + gleam(440, 194, 10, '#82a688', 0.7) + gleam(513, 140, 6, '#bd8842', 1) + gleam(161, 121, 6, '#83ab9b', 1.4)}</svg>
 <span class="we-mascot">${avatarGreeting('intro', 202)}</span>
 <div class="we-track">
  <svg class="we-path" aria-hidden="true"><ellipse cx="50%" cy="50%" rx="50%" ry="50%" stroke="#93ae9b" stroke-dasharray="3 7" stroke-width="1.2"/></svg>
  <span class="we-satellite"><span class="we-cloud">周末去哪儿好？</span></span>
  <span class="we-satellite"><span class="we-cloud we-play">帮我设计一关游戏</span></span>
  <span class="we-satellite"><span class="we-cloud we-dish">记住这道菜</span></span>
 </div></div>`;
    if (n === 1) return tripIllustration();
    if (n === 2)
      return `<div class="we-context">
        <div class="we-speech we-you">这周带爸妈去植物园，还按上次的来。</div>
        <div class="we-recall">
          <span><b>上次的行程</b>赏樱走了东门那条平路</span>
          <span><b>记住的偏好</b>陪爸妈出门尽量少爬坡</span>
        </div>
        <div class="we-speech we-me">${teamFace('travel', 40)}<span>好，还是选平路。植物园北门到温室这段没有坡，中间还有长椅，累了可以歇会儿。</span></div>
      </div>`;
    if (n === 3)
      return `<div class="we-routes">
        <div class="we-route">
          <div class="we-route-icon">${teamFace('chat', 46)}</div>
          <div><strong>Summon 调用模型</strong><small>带上每位 Bot 的上下文</small></div>
          <span class="we-bridge" aria-hidden="true"></span>
          <div><strong>用作群聊主模型</strong><small>Codex、Grok 订阅或模型 API</small></div>
        </div>
        <div class="we-route">
          <div class="we-route-icon we-tools">${iconsDemo.Antigravity}${iconsDemo.Claude}</div>
          <div><strong>工具自己调用模型</strong><small>由工具管理自己的工作会话</small></div>
          <span class="we-bridge" aria-hidden="true"></span>
          <div><strong>用作工作引擎</strong><small>Claude Code、AGY 的订阅登录</small></div>
        </div>
      </div>`;
    if (n === 4)
      return `<div class="we-parallel">
        <div class="we-speech we-you">第二关太难了，帮我把第一跳改简单点。</div>
        <div class="we-speech we-me">${teamFace('chat', 36)}<span>好，我让关卡设计师试跳，程序员一起检查复活点。</span></div>
        <div class="we-running">
          <div><i>${iconsDemo.Antigravity}</i><b>AGY 正在调整平台间距</b><span></span></div>
          <div><i>${iconsDemo.Claude}</i><b>Claude Code 正在检查存档</b><span></span></div>
        </div>
        <div class="we-speech we-you">对了，掉进岩浆后，让我从小旗子那儿接着玩。</div>
      </div>`;
    if (n === 5) return tokenIllustration();
    if (n === 6) return engineIllustration();
    return `<div class="we-prep">
      <div class="we-examples" role="group" aria-label="按已有账号查看接入方法">
        ${connectionExamples.map(([label], i) =>
          `<button type="button" data-example="${i}" aria-pressed="${i === exampleIndex}">${label}</button>`).join('')}
      </div>
      <div class="we-prep-answer">${teamFace('chat', 64)}<span data-example-answer aria-live="polite">${connectionExamples[exampleIndex][1]}</span></div>
    </div>`;
  }
  function teamFace(role, size) {
    const id = role === 'travel' ? 'bot-components' : 'bot-lead-room-default-bot-maintenance';
    return window.SummonAvatars.render(role === 'chat' ? brandFace : window.SummonAvatars.defaults(id), size, {
      viewSpan: 236,
      key: 'guide-role-' + role + '-' + size,
      identity: 'guide-role:' + role,
      preview: true,
      intro: true,
    });
  }
  function avatarGreeting(which, size) {
    return window.SummonAvatars.render(brandFace, size, {
      viewSpan: 236,
      key: 'summon-welcome-' + which,
      identity: 'welcome:' + which,
      state: 'idle',
      intro: true,
      preview: which === 'intro',
      followPointer: which === 'intro',
    });
  }
  // Keep the narrative beats even on desktops that turn off CSS animations.
  // Reduced motion uses an opacity change without sliding the surrounding UI.
  function reveal(el, delay = 0, duration = 360) {
    if (!el) return;
    const from = motion.matches ? { opacity: 0.12 } : { opacity: 0, translate: '0 12px' };
    el.animate([from, { opacity: 1, translate: '0 0' }], {
      delay, duration, easing: 'cubic-bezier(.22,.76,.22,1)', fill: 'backwards',
    });
  }
  function playSlide(deck) {
    const art = $(deck, '.we-illustration');
    reveal(art);
    reveal($(deck, '.we-deck-text'), 130, 440);
    reveal($(deck, '.we-slide-actions'), 245);
    many(art, '.we-cloud, .we-trip-steps, .we-speech, .we-recall span, .we-running, .we-route, .we-examples, .we-prep-answer')
      .forEach((item, i) => reveal(item, 160 + 145 * i, 400));
    many(art, '.we-running div > span').forEach((track, i) => {
      track.animate([{ transform: 'scaleX(.08)' }, { transform: 'scaleX(1)' }], {
        duration: 3700 + i * 1050, delay: 570, fill: 'both', easing: 'ease-in-out',
        iterations: motion.matches ? 1 : Infinity, direction: 'alternate',
      });
    });
    const mascot = $(art, '.we-mascot');
    if (mascot && motion.matches) {
      mascot.animate([{ rotate: '-2deg', translate: '0 2px' }, { rotate: '2deg', translate: '0 -3px' }], {
        duration: 2400, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out',
      });
    }
    orbitBubbles(deck);
    const trip = $(art, '.we-specialist');
    if (trip) playTrip(trip);
    many(art, '.we-read-row:not(.we-read-legend) > strong, .we-cached, .we-added, .we-read-legend, .we-cache-sample')
      .forEach((node, i) => reveal(node, 130 + 275 * i, 410));
    const workshop = $(art, '.we-workshop');
    if (workshop) playWorkshop(workshop, runLevel(workshop));
  }
  function orbitBubbles(deck) {
    // Each satellite uses the same box as the dashed ellipse. Percentage
    // transforms keep it on the path through resizes without measuring frames.
    const bubbles = many(deck, '.we-satellite');
    bubbles.forEach((bubble, index) => {
      const start = index / bubbles.length - 128 / 360;
      const frame = (step) => {
        const angle = 2 * Math.PI * (start + step / 120);
        const depth = Math.sin(angle);
        return { transform: `translate(${50 * Math.cos(angle)}%, ${50 * depth}%) scale(${1 + depth * 0.055})` };
      };
      bubble.style.transform = frame(0).transform;
      if (motion.matches) {
        // Keep each label near its anchor while the three move together.
        bubble.animate([frame(-0.7), frame(0.7)], {
          duration: 2600, direction: 'alternate', easing: 'ease-in-out', iterations: Infinity,
        });
      } else {
        bubble.animate(Array.from({ length: 121 }, (_, step) => frame(step)), {
          duration: 30000,
          iterations: Infinity,
        });
      }
    });
  }
  function drawDeck() {
    const current = introSlides[slideNumber],
      host = $(guide, '.we-deck');
    host.setAttribute('aria-label', current.name);
    host.innerHTML = `<div class="we-sheet" data-deck-no="${slideNumber}">
  <div class="we-illustration">${deckArt(slideNumber)}</div>
  <div class="we-deck-text"><h1>${current.title}</h1><p>${current.detail}</p>
   ${current.note ? `<p class="we-note">${current.note}</p>` : ''}
  </div>
 </div>
 <div class="we-slide-actions">
 ${slideNumber ? '<button type="button" class="story-link-btn" data-act="back">← 上一页</button>' : ''}
 <button type="button" data-act="next" class="story-primary">${current.go} ${arrow}</button></div>`;
    setHydrated(host);
    playSlide(host);
  }
  function changeSlide(n) {
    const next = within(n, 0, introSlides.length - 1);
    if (account === 'roles' && slideNumber === next) return;
    slideNumber = next;
    account = 'roles';
    setupScreen();
  }
  function appendLevelPlan() {
    const contents = $ui('[data-message-id="sample-tide-m7"] .message-content');
    if (!contents || contents.querySelector('.we-stage-plan')) return;
    const figure = document.createElement('figure');
    figure.className = 'we-stage-plan';
    figure.innerHTML = `<div class="we-map-title"><strong>2-1　熔岩城堡</strong><span>横版跳跃游戏 · 关卡草图</span></div>${castleLevel()}<figcaption>起跳练习　→　存档旗　→　移动石台　→　三星开门</figcaption>`;
    contents.prepend(figure);
    runLevel(figure);
  }

  const petals = (x, y, r, color = '#f8c2c0') =>
    `<g transform="translate(${x} ${y}) scale(${r / 20})">${repeatArt(5, (i) => `<path transform="rotate(${i * 72})" d="M0 1Q-12-9-6-19Q-3-21 0-16Q4-22 7-18Q11-11 0 1" fill="${color}"/>`)}<circle r="3.4" fill="#ffdc8d"/></g>`;
  function nightIcon(k) {
    if (k === 'bloom')
      return `<circle cx="206" cy="97" r="77" fill="#ee9d88"/>
 <path d="M61 146Q137 93 207 150Q278 111 331 144L319 163H64" fill="#584454"/>
 <path d="M48 149H354M88 162H305M110 173h64m18 0h89M156 183h86" stroke="#f5b191" stroke-width="2.5" stroke-linecap="round"/>
 <g class="we-glimmer" stroke="#fff4c8" stroke-width="4" stroke-linecap="round"><path d="M171 151h76m-55 11h27m-41 11h40m-14 10h12"/></g>
 <g fill="none" stroke="#413449" stroke-width="7" stroke-linecap="round"><path d="M41 150Q86 77 159 72T256 31M112 86Q131 49 111 34M159 72Q206 66 229 96"/></g>
 ${[
   [84, 99, 23],
   [77, 77, 16],
   [130, 59, 24],
   [104, 40, 17],
   [171, 75, 20],
   [200, 54, 22],
   [239, 44, 19],
   [251, 25, 13],
   [224, 86, 14],
   [154, 49, 12],
   [98, 111, 14],
   [123, 86, 16],
 ]
   .map(([x, y, r], i) => petals(x, y, r, i % 2 ? '#ffdcd2' : '#f5acbc'))
   .join('')}
 ${repeatArt(6, (i) => `<g transform="translate(${98 + i * 31} ${64 + (i % 3) * 30})"><path class="we-petal" style="animation-delay:-${i * 0.33}s" d="M0 0q13-6 7 5Q-3 8 0 0" fill="#ffd5d1"/></g>`)}
 ${gleam(297, 72, 9, '#ffe0b6') + gleam(274, 112, 5)}`;
    if (k === 'play')
      return `<circle cx="200" cy="103" r="82" fill="#214841"/>
 <path d="M66 111h268m-247 28h222M101 165h194" fill="none" stroke="#7bbea3" opacity=".35" stroke-width="2" stroke-dasharray="4 6"/>
 <g class="we-pad"><path d="M200 69v-19c0-31 53 3 53-42" stroke="#a6dbc0" fill="none" stroke-width="4"/>
 <path d="M146 60c-29 0-41 20-50 62l-5 26q0 31 29 24l37-31h86l37 31q29 7 29-24l-5-26c-9-42-21-62-50-62Z" fill="#eeead9" stroke="#326559" stroke-width="6"/>
 <path d="M131 82h16v14h15v16h-15v15h-16v-15h-15V96h15Z" fill="#25473f"/>
 <circle cx="255" cy="113" r="10" fill="#e08067"/><circle cx="275" cy="93" r="10" fill="#e2ad58"/>
 <rect x="181" y="117" width="15" height="6" rx="3" fill="#668c7d"/><rect x="204" y="117" width="15" height="6" rx="3" fill="#668c7d"/>
 <path class="we-pad-heart" d="M184 80v-6h11v5h10v-5h11v14h-5v5h-6v5h-10v-5h-6v-5h-5Z" fill="#c76055"/></g>
 ${gleam(72, 45, 12, '#9bffcf') + gleam(326, 65, 7) + gleam(285, 25, 6, '#9bffcf', 1)}`;
    if (k === 'castle')
      return `<circle cx="200" cy="103" r="85" fill="#643f58"/>
 <path d="M85 177h230m-193 11h156" stroke="#ffad61" stroke-width="3" stroke-linecap="round"/>
 <path d="M107 175V83h14V66h8v17h14V69h11v35h23V76h9V60h28v16h9v28h23V69h11v14h14V66h8v17h14v92Z" fill="#ae6870"/>
 <path d="M109 175v-56h41v12h100v-12h41v56" fill="#745269"/>
 <path d="M163 175v-45q0-36 37-36t37 36v45" fill="#2d243b" stroke="#f2b36b" stroke-width="5"/>
 <g class="we-doorlight"><path d="M175 175v-43q0-26 25-26t25 26v43" fill="#ffd882"/><path d="M175 175l-31 16h112l-31-16" fill="#ffb774" opacity=".57"/></g>
 <path d="M119 134h9v19h-9zm152 0h9v19h-9z" fill="#ffe8af"/>
 ${repeatArt(3, (i) => `<g transform="translate(${145 + 55 * i} ${i === 1 ? 31 : 48})"><path class="we-rise-star" style="animation-delay:${0.18 + i * 0.18}s" d="M0-21 7-8 21-5 11 6 13 20 0 13 -13 20 -11 6 -21-5 -7-8Z" fill="#ffcc51" stroke="#fff1ab" stroke-width="2"/></g>`)}
 ${gleam(79, 99, 10) + gleam(321, 129, 7, '#ffe5a6', 0.3)}`;

    if (k === 'kitchen')
      return `<circle cx="201" cy="105" r="83" fill="#704136"/>
 <rect x="83" y="153" width="237" height="15" rx="7" fill="#e1a46d"/><rect x="100" y="168" width="204" height="9" rx="4" fill="#946849"/>
 <g class="we-chop"><path d="M140 45l113 21-5 25-118-18q-16-6-12-32Z" fill="#e3e9e3"/><path d="M249 64l62 10q13 8-2 14l-63-10" fill="#b37a53"/><circle cx="293" cy="79" r="2.4" fill="#ffd58b"/></g>
 <g class="we-tomato"><path d="M144 107c-56-13-56 51-2 48 57 1 52-63 2-48" fill="#ed7155"/><path d="m144 106-8-16 13 8 13-3-10 11 16 5-21 2-8 10 1-11-21-4Z" fill="#8db66a"/><path d="M119 118q-7 2-7 11" stroke="#ffc69d" stroke-width="5" fill="none" stroke-linecap="round"/></g>
 <path d="M204 147c-17-14 2-47 20-47s31 45 7 52q-18 5-27-5" fill="#ffc988"/><ellipse cx="262" cy="137" rx="30" ry="19" fill="#fff1d9" transform="rotate(-18 262 137)"/>
 ${gleam(93, 52, 9) + gleam(298, 118, 6, '#ccec9d', 1)}`;
    if (k === 'meal')
      return `<circle cx="199" cy="103" r="84" fill="#4f3d30"/>
 <ellipse cx="200" cy="181" rx="103" ry="8" fill="#211c1c"/>
 <g stroke="#dba57c" fill="none" stroke-width="5" stroke-linecap="round"><path d="m216 111 89-87M225 112 331 46"/></g>
 <g fill="none" stroke="#f4dfc6" stroke-width="3.5" stroke-linecap="round">${repeatArt(3, (i) => `<path class="we-steam" style="animation-delay:-${i * 0.63}s" d="M${154 + i * 37} 65c16-18-12-22 2-42"/>`)}</g>
 <ellipse cx="200" cy="107" rx="96" ry="35" fill="#fbf1d7"/>
 ${repeatArt(12, (i) => `<ellipse cx="${131 + ((i * 46) % 143)}" cy="${99 + (i % 4) * 6}" rx="20" ry="14" fill="${['#ea7051', '#ffc252', '#e25544', '#fee07b'][i % 4]}"/>`)}
 <path d="M118 96l13 9m34-22 8 10m22 17 8-9m38-11 13 6m9 9 6 6" stroke="#79a661" stroke-width="6" stroke-linecap="round"/>
 <path d="M104 107q96 44 192 0-20 70-96 70t-96-70" fill="#afcfbf"/><path d="M109 120q91 42 182 0" fill="none" stroke="#508c7c" stroke-width="5"/>
 <rect x="167" y="168" width="66" height="12" rx="5" fill="#f3dfba"/>
 ${gleam(85, 75, 8, '#fcd787') + gleam(314, 135, 12)}`;
    return '';
  }
  function setNight(el, art) {
    const palette = {
      bloom: ['#ffbec4', '#eda782'],
      play: ['#98dec9', '#d1eeb9'],
      castle: ['#ffc076', '#ffdc8d'],
      kitchen: ['#ffc498', '#fe8873'],
      meal: ['#facd89', '#b3dbc7'],
      finish: ['#bfe8c1', '#ffd68c'],
    };
    const [a, b] = palette[art] || palette.finish;
    const end = art === 'finish';
    el.style.setProperty('--we-night-color', a);
    el.style.setProperty('--we-night-alt', b);
    const layer = $(el, '.we-night-art');
    const sparks = repeatArt(end ? 62 : 34, (i) => {
      const t = (2 * Math.PI * i) / (end ? 62 : 34),
        r = 0.55 + ((i * 97) % 53) / 140;
      const x = 500 + Math.cos(t) * 493 * r,
        y = 320 + Math.sin(t) * 303 * r;
      return i % 4 === 0
        ? gleam(x, y, (i % 3) * 2.2 + 4, i % 8 ? a : b, i / 12)
        : `<circle cx="${x}" cy="${y}" r="${(i % 3) + 1}" fill="${i % 2 ? a : b}" opacity="${0.15 + (i % 5) * 0.1}"/>`;
    });
    const rays = end
      ? repeatArt(
          30,
          (i) =>
            `<g transform="rotate(${12 * i} 500 215)"><path class="we-ray" style="animation-delay:${(i % 4) * 0.14}s" d="M500 ${i % 2 ? 129 : 137}v-${(i % 3) * 12 + 23}" stroke="${i % 2 ? a : b}" stroke-width="${(i % 3) + 1}" stroke-linecap="round"/></g>`,
        )
      : '';
    layer.innerHTML = `<svg viewBox="0 0 1000 640" width="100%" height="100%" class="we-night-sky" aria-hidden="true"><g class="we-night-dust">${sparks}</g><g opacity=".16" stroke="${a}" fill="none" stroke-width="1.2"><ellipse cx="500" cy="319" rx="461" ry="240" transform="rotate(-12 500 319)" stroke-dasharray="3 9"/><ellipse cx="500" cy="319" rx="505" ry="289" transform="rotate(18 500 319)" opacity=".5"/></g>${rays}</svg>${end ? '' : `<svg class="we-night-scene" viewBox="0 0 400 206">${nightIcon(art)}</svg>`}`;
  }
  function completeWeekend() {
    if (!guide || finished) return;
    cancelReply();
    stopCut();
    clearGuide();
    finished = true;
    canvasShown = false;
    const el = $(guide, '.we-ending');
    setNight(el, 'finish');
    if (!host.connection())
      $(el, '.we-final-copy p').textContent = '示例体验完成。回到主群，点「接入 AI」就能开始真实对话。';
    $(el, '.we-last-mark').innerHTML = avatarGreeting('finish', 99);
    el.hidden = false;
    outer.app.inert = true;
    $(guide, '.learn-top').inert = true;
    setHydrated(el);
    reveal(el, 0, 460);
    $(el, '.we-back-home').focus({ preventScroll: true });
  }

  function ensureRow(el) {
    if (!el) return;
    for (const area of [
      el.closest('.focus-note-list'),
      el.closest('.contacts-scroll'),
      el.closest('.floating-context-menu'),
    ].filter(Boolean)) {
      const a = box(area),
        b = box(el),
        factor = a.width / area.offsetWidth;
      if (!factor) continue;
      if (b.bottom > a.bottom - 5) area.scrollTop += (b.bottom - a.bottom) / factor + 10;
      if (b.top < a.top + 4) area.scrollTop -= (a.top - b.top) / factor + 8;
    }
  }
  function placeHint() {
    if (!guideOn() || !caption || caption.hidden) return;
    const root = box(sheet),
      w = sheet.offsetWidth,
      h = sheet.offsetHeight,
      s = root.width / w;
    if (!w || !h || !s) return;
    const rect = (el) => {
      const r = box(el),
        l = (r.left - root.left) / s,
        t = (r.top - root.top) / s;
      return {
        l,
        t,
        r: l + r.width / s,
        b: t + r.height / s,
        w: r.width / s,
        h: r.height / s,
        x: l + r.width / s / 2,
        y: t + r.height / s / 2,
      };
    };
    const size = rect(caption),
      bw = size.w,
      bh = size.h,
      bar = rect($(guide, '.learn-top')).b;
    const narrow = nativeNarrow(),
      pad = narrow ? 12 : 21;
    const minT = bar + 10,
      maxT = h - bh - 14,
      maxL = w - bw - pad;
    if (!anchor || !anchor.isConnected || !anchor.offsetWidth) {
      caption.style.left = Math.max(10, (w - bw) * 0.5) + 'px';
      caption.style.top = minT + 12 + 'px';
      linkLine.hidden = true;
      return;
    }
    const target = rect(anchor);
    const side = rect(outer.side);
    const header = $ui('.floating-header');
    const top = narrow || !header || !header.offsetWidth ? minT : Math.max(minT, rect(header).b + 7);
    const row = !!anchor.closest('.contact-sidebar');
    const inMenu = !!anchor.closest('.floating-context-menu');
    const input = !!anchor.closest('.composer');
    const response = !!anchor.closest('.chat-message');
    const gap = narrow ? 19 : 36;
    const overlap = (A, B) =>
      Math.max(0, Math.min(A.r, B.r) - Math.max(A.l, B.l)) * Math.max(0, Math.min(A.b, B.b) - Math.max(A.t, B.t));
    const avoid = [];
    const plan = $ui('.we-stage-plan');
    if (plan && plan.offsetWidth) avoid.push({ b: rect(plan), weight: 80 });
    for (const node of many(
      sheet,
      '.floating-header,.composer-shell,.chat-message .message-bubble,.floating-context-menu',
    )) {
      if (!node.offsetWidth || node === anchor) continue;
      const b = rect(node);
      if (b.b > bar && b.t < h)
        avoid.push({
          b,
          weight: node.matches('.floating-context-menu,.composer-shell')
            ? 12
            : node.matches('.floating-header')
              ? 1.3
              : 1.1,
        });
    }
    const candidates = [];
    function candidate(x, y, penalty = 0) {
      const l = within(x, pad, maxL),
        t = within(y, minT, maxT);
      const region = { l, t, r: l + bw, b: t + bh };
      let loss = overlap(region, target) * 400 + penalty;
      for (const obj of avoid) loss += overlap(region, obj.b) * obj.weight;
      if (l < side.r - 3 && !narrow) loss += 500000;
      const d = Math.hypot(
        Math.max(l - target.r, target.l - region.r, 0),
        Math.max(t - target.b, target.t - region.b, 0),
      );
      loss += d * 18;
      candidates.push({ l, t, loss });
    }
    if ((row && !narrow) || (inMenu && !narrow)) {
      const x = Math.max(side.r + 30, target.r + gap + 5);
      const ideal = Math.max(top, target.y - bh * 0.46);
      candidate(x, ideal);
      candidate(x, Math.max(top, target.y - 48), 900);
      candidate(x, Math.max(top, target.b + 12), 1800);
      candidate(x, top, 2400);
      candidate(x, Math.min(h - bh - 120, ideal + 125), 2600);
      for (const { b: msg } of avoid) {
        if (msg.b > top && msg.b + bh + 16 < h) candidate(x, msg.b + 16, 1750);
        if (msg.t > top + bh + 12) candidate(x, msg.t - bh - 16, 1600);
      }
      if (!inMenu) candidate(x, h - bh - 127, 2900);
      if (inMenu && x > maxL) candidate(side.r + 15, target.t - bh - 18, 2300);
    } else if ((narrow && row) || (inMenu && narrow)) {
      candidate((w - bw) / 2, target.b + gap);
      candidate((w - bw) / 2, target.t - bh - gap, 1500);
    } else if (item.scene === 'details' && !narrow) {
      candidate(target.l - bw - 30, Math.max(top, target.y - bh * 0.5));
      candidate(side.r + 20, top + 4);
    } else if (
      input ||
      item.scene === 'concurrent' ||
      item.scene === 'busy' ||
      item.scene === 'picker' ||
      item.scene === 'dir' ||
      item.scene === 'attach' ||
      item.scene === 'speed'
    ) {
      const comp = rect(anchor.closest('.composer') || anchor);
      const x = narrow ? (w - bw) / 2 : Math.max(side.r + 20, Math.min(target.r - bw + 13, comp.r - bw + 10));
      candidate(x, Math.min(comp.t, target.t) - bh - gap);
      candidate(Math.max(side.r + 12, comp.l + 8), Math.min(comp.t, target.t) - bh - gap, 1700);
      candidate(x, top + 12, 2700);
    } else if (response) {
      const p = rect($(outer.main, '.composer'));
      const x = narrow ? (w - bw) / 2 : w - bw - 24;
      candidate(x, target.t - bh - gap);
      candidate(x, target.b + gap, 1500);
      candidate(x, top + 5, 2600);
      candidate(x, p.t - bh - gap, 3000);
      if (!narrow) candidate(Math.max(side.r + 20, target.r + 40), target.y - bh / 2, 1000);
    } else candidate((w - bw) / 2, minT + 12);
    const { l, t } = candidates.sort((a, b) => a.loss - b.loss)[0];
    caption.style.left = l + 'px';
    caption.style.top = t + 'px';
    const r = l + bw,
      b = t + bh;
    let sx, sy, ex, ey, horizontal;
    if (target.r < l - 1) {
      sx = target.r + 3;
      sy = target.y;
      ex = l + 2;
      ey = within(sy, t + 34, b - 34);
      horizontal = true;
    } else if (target.l > r + 1) {
      sx = target.l - 3;
      sy = target.y;
      ex = r - 2;
      ey = within(sy, t + 34, b - 34);
      horizontal = true;
    } else if (target.b < t) {
      sx = within(target.x, 8, w - 8);
      sy = target.b + 3;
      ex = within(sx, l + 28, r - 28);
      ey = t + 1;
    } else {
      sx = within(target.x, 8, w - 8);
      sy = target.t - 3;
      ex = within(sx, l + 28, r - 28);
      ey = b - 1;
    }
    if (input && target.h < 70 && !narrow) {
      const comp = rect(anchor.closest('.composer'));
      if (b < comp.t) {
        sx = target.x;
        sy = target.t - 5;
        ex = within(sx, l + 25, r - 25);
        ey = b - 1;
        horizontal = false;
      }
    }
    const d = horizontal
      ? 'M' + sx + ' ' + sy + ' C' + (sx + ex) / 2 + ' ' + sy + ' ' + (sx + ex) / 2 + ' ' + ey + ' ' + ex + ' ' + ey
      : 'M' + sx + ' ' + sy + ' C' + sx + ' ' + (sy + ey) / 2 + ' ' + ex + ' ' + (sy + ey) / 2 + ' ' + ex + ' ' + ey;
    const path = $(linkLine, 'path'),
      dot = $(linkLine, 'circle');
    path.setAttribute('d', d);
    dot.setAttribute('cx', sx);
    dot.setAttribute('cy', sy);
    linkLine.hidden = sy < bar + 1 || sy > h || overlap({ l, t, r, b }, target) > 20;
  }

  // Explicit demo events. Product chat does not use this clock.
  const replyBeats = {
    weekend: [2, 810, '正在想周末去哪儿'],
    bloom: [2, 880, '正在看哪段路好走'],
    separated: [3, 730, '正在整理行程'],
    promise: [2, 680, '正在安排提醒'],
    request: [3, 790, '正在核对工作区'],
    project: [3, 850, '正在安排队友'],
    paused: [2, 650, '正在回复'],
    clue: [2, 815, '正在更新关卡要求'],
    family: [2, 850, '正在准备吃饭群'],
    recipe: [3, 760, '正在搭配晚饭'],
    suggest: [2, 875, '正在整理菜谱'],
    later: [2, 670, '正在回复'],
    built: [3, 870, '正在制作菜谱画布'],
    change: [3, 810, '正在添加收藏按钮'],
    faq: [2, 830, '正在思考'],
  };
  let pendingTurn = null,
    quietHint = null;
  function cancelHintDelay() {
    if (!quietHint) return;
    clearTimeout(quietHint);
    quietHint = null;
  }
  function followTurn(log) {
    log.scrollTop = log.scrollHeight;
    requestAnimationFrame(() => {
      if (log.isConnected) log.scrollTop = log.scrollHeight;
    });
  }
  function animateMessage(el) {
    reveal(el, 0, 260);
  }
  function resetReplyControls(turn) {
    cancelAnimationFrame(turn.raf);
    turn.thought?.remove();
    if (turn.box) turn.box.setAttribute('contenteditable', turn.editable ?? 'true');
    if (turn.send) turn.send.disabled = turn.disabled;
    for (const el of turn.worked) el.classList.remove('is-working');
    if (turn.guide === guide) {
      turn.skip.textContent = '继续';
      turn.skip.hidden = true;
      turn.skip.dataset.act = 'resume';
    }
    sheet.classList.remove('demo-turn-pending');
  }
  function cancelReply() {
    cancelHintDelay();
    const t = pendingTurn;
    if (!t) return;
    pendingTurn = null;
    resetReplyControls(t);
  }
  function deliverReply() {
    const t = pendingTurn;
    if (!t || t.guide !== guide) return;
    pendingTurn = null;
    resetReplyControls(t);
    if (!t.ack.isConnected) t.time ? t.time.before(t.ack) : t.bubble.append(t.ack);
    t.ack.querySelector('.message-ack-pill')?.classList.remove('is-fresh');
    t.complete();
    if (!guide || guide !== t.guide) return;
    if (guideOn() && caption && !caption.hidden) {
      // Let the incoming answer land before drawing the cue for the next step.
      const expected = item;
      if (expected.draft) write('');
      caption.hidden = true;
      if (linkLine) linkLine.hidden = true;
      anchor?.classList.remove('learn-target');
      quietHint = setTimeout(
        () => {
          quietHint = null;
          if (guide !== t.guide || !guideOn() || item !== expected) return;
          if (expected.draft && !changed) write(expected.draft);
          drawHint(true);
        },
        motion.matches ? 180 : 590,
      );
    }
  }
  function startReply(target, complete, faqNodes = null) {
    if (pendingTurn || passage || !guide) return;
    const log = $ui('.messages');
    const snapshot = stories[target === 'separated' ? 'walk' : target];
    const source = !faqNodes && snapshot ? newNode('<main>' + snapshot.body + '</main>') : null;
    const outgoing = faqNodes ? faqNodes[0] : source ? many(source, '.chat-message.outgoing').at(-1) : null;
    const bubble = outgoing && $(outgoing, '.message-bubble');
    if (!log || !bubble) {
      complete();
      return;
    }
    // Live chat may defer rendering the badge. The sample owns its receipt
    // clock and must not skip the wait just because a saved badge is absent.
    const ack = $(bubble, '.message-acks') || newNode(`<div class="message-acks" aria-label="快捷确认">
      <span class="message-ack-pill"><span class="message-ack-badge">${icon('check', 11)}收到</span>
      <span class="message-ack-sep"></span>${brandAvatar(15)}<span class="message-ack-name">Summon</span></span></div>`);
    cancelHintDelay();
    clearGuide();
    const [turns, period, label] = replyBeats[target] || [2, 820, '正在思考'];
    const time = $(bubble, '.outgoing-time');
    const skip = $(guide, '.learn-resume');
    const box = $ui('#message-input'),
      send = $ui('.composer-send');
    const t = {
      guide,
      complete,
      outgoing,
      bubble,
      time,
      ack,
      log,
      skip,
      box,
      send,
      editable: box?.getAttribute('contenteditable'),
      disabled: send?.disabled,
      worked: [],
      elapsed: 0,
      raf: 0,
      prev: null,
    };
    pendingTurn = t;
    ack.remove();
    if (faqNodes) {
      const previous = many(log, 'time').at(-1);
      if (previous)
        for (const stamp of [time, $(faqNodes[1], 'time')]) {
          if (stamp) {
            stamp.dateTime = previous.dateTime;
            stamp.title = previous.title;
            stamp.textContent = previous.textContent;
          }
        }
    }
    if (target === 'project' || target === 'paused') {
      const answer = source && $(source, '.prompt-card.is-answered');
      const prompt = $(log, '.prompt-card:not(.is-answered)');
      if (answer && prompt) prompt.replaceWith(answer);
      $ui('.pending-prompt-dock')?.remove();
      $ui('.composer-shell')?.classList.remove('has-pending-prompt');
    }
    $(log, '.conversation-empty')?.remove();
    if (!$(log, '.date-divider') && source) {
      const divider = many(source, '.date-divider').at(-1);
      if (divider) log.append(divider);
    }
    log.append(outgoing);
    setHydrated(outgoing);
    write('');
    if (box) box.setAttribute('contenteditable', 'false');
    if (send) send.disabled = true;
    skip.textContent = '跳过等待';
    skip.dataset.act = 'finish-turn';
    skip.hidden = false;
    sheet.classList.add('demo-turn-pending');
    animateMessage(outgoing);
    followTurn(log);
    const showAck = () => {
      if (time) time.before(ack);
      else bubble.append(ack);
      reveal(ack, 0, 250);
      setHydrated(ack);
      followTurn(log);
    };
    const think = () => {
      const face = newNode(responseAvatar);
      const row = document.createElement('div');
      row.className = 'demo-turn-thinking';
      row.setAttribute('role', 'status');
      const txt = document.createElement('div');
      txt.className = 'demo-turn-status';
      const who = document.createElement('strong');
      who.textContent = 'Summon';
      const detail = document.createElement('span');
      detail.textContent = label + '…';
      txt.append(who, detail);
      row.append(face, txt);
      t.thought = row;
      for (const el of many(
        outer.main,
        '.chat-title-pill:not(.is-working),.chat-title-pill .group-face.pos-0:not(.is-working)',
      )) {
        el.classList.add('is-working');
        t.worked.push(el);
      }
      log.append(row);
      setHydrated(row);
      animateMessage(row);
      followTurn(log);
    };
    const draw = (stamp) => {
      if (t !== pendingTurn || t.guide !== guide) return;
      if (t.prev !== null && !document.hidden) t.elapsed += Math.min(96, Math.max(0, stamp - t.prev));
      t.prev = stamp;
      if (t.elapsed >= 1000 && !t.received) {
        t.received = true;
        showAck();
      }
      if (t.elapsed >= 1260 && !t.thought) think();
      if (t.elapsed >= 1260 + turns * period) {
        deliverReply();
        return;
      }
      t.raf = requestAnimationFrame(draw);
    };
    t.raf = requestAnimationFrame(draw);
  }

  function drawHint(animate) {
    if (!guideOn()) return;
    clearGuide();
    const faq = extra === 'faq';
    const anchors = many(outer.app, item.point);
    anchor = anchors.at(-1);
    if (anchor) ensureRow(anchor);
    if (anchor && !anchor.getClientRects().length) anchor = null;
    if (anchor && !faq) anchor.classList.add('learn-target');
    if (faq) anchor = null;
    const label = ['', '周末赏樱', '游戏关卡设计', '晚餐食谱'][phase];
    const meta = paused ? '未接入' : declined ? '已记录' : page + 1 + ' / ' + book[phase].length;
    const prev = phase === 1 && page === 0 ? '先看分工' : '上一步';
    let optional = '';
    if (item.action === 'offer') optional = '<button type="button" data-act="decline">只记录，先不做面板</button>';
    else if ((phase === 1 && [0, 3, 4].includes(page)) || (phase === 2 && [0, 3, 4, 8, 10, 12].includes(page)))
      optional = '<button data-act="faq">在群里问问 Summon</button>';
    if (phase === 2 && page >= 11 && page < book[2].length - 1)
      optional += '<button type="button" data-part="3">跳到晚餐</button>';
    if (paused || declined) optional = '';
    const top =
      '<div class="learn-line">' +
      brandAvatar(28) +
      '<span class="learn-sub">' +
      label +
      '</span><span class="learn-progress">' +
      meta +
      '</span><button class="learn-hide" type="button" data-act="hide" title="自由探索" aria-label="收起指引">' +
      icons.close +
      '</button></div>';
    const back = '<button type="button" class="learn-prev" data-act="back">' + prev + '</button>';
    caption.classList.toggle('view-practice', faq);
    if (faq) {
      caption.innerHTML =
        top +
        '<h2>在当前群里就能问</h2><p>选一句放到输入框，再点发送看示例回答。</p><div class="learn-picks"><button data-ask="why">为什么 CC、AGY 能干活，却不能直接当主模型？' +
        arrow +
        '</button><button data-ask="bot">需要自己建 Bot 吗？' +
        arrow +
        '</button><button data-ask="what">快读和主对话有什么区别？' +
        arrow +
        '</button><button data-ask="where">主群和其他群怎么选？' +
        arrow +
        '</button></div><footer><button data-act="resume" class="learn-prev">继续刚才的练习</button></footer>';
    } else {
      caption.innerHTML =
        top +
        '<h2>' +
        item.title +
        '</h2><p>' +
        item.body +
        '</p><footer>' +
        back +
        '<button type="button" class="learn-go" data-act="next">' +
        item.go +
        arrow +
        '</button></footer>' +
        (optional ? '<div class="story-or">' + optional + '</div>' : '');
    }
    caption.style.visibility = 'hidden';
    caption.hidden = false;
    setHydrated(caption);
    placeHint();
    caption.style.visibility = 'visible';
    queue = requestAnimationFrame(() => {
      if (guideOn()) placeHint();
    });
    if (animate) reveal(caption, 70, 270);
  }
  function askHere(id) {
    const local = ['bot', 'what', 'where', 'why'].includes(id) ? id : 'where';
    const example = stories[local];
    if (!$ui('.messages')) return;
    const nodes = many(newNode(example.body), '.chat-message');
    const txt = $(nodes[0], '.message-content').textContent;
    outer.app.classList.add('mobile-room');
    extra = { nodes };
    item = {
      scene: 'asking',
      point: sendButton,
      draft: txt,
      title: '直接在这里问',
      body: '这句话已经放进示例输入框。发送后看看 Summon 的解释。',
      go: '查看示例回答',
    };
    changed = false;
    write(txt);
    drawHint(true);
  }
  function replyHere() {
    const log = $ui('.messages');
    for (const m of extra.nodes) if (!m.isConnected) log.append(m);
    animateMessage(extra.nodes.at(-1));
    setHydrated(log);
    log.scrollTop = log.scrollHeight;
    write('');
    item = {
      scene: 'answered',
      point: '.chat-message.incoming .message-bubble',
      title: '不懂时，随时可以问',
      body: '可以问按钮怎么用，也可以问模型为什么这样分工。',
      go: '继续刚才的练习',
    };
    extra = 'answer';
    drawHint(true);
  }
  function edited() {
    if (!guideOn() || !item?.draft || changed) return;
    changed = true;
    const p = $(caption, 'p');
    if (p) p.textContent = '这里演示的是预设情况，修改后的文字不会发给模型。可以恢复示例接着看。';
    const go = $(caption, '.learn-go');
    if (go) {
      go.textContent = '恢复示例';
      go.dataset.act = 'restore';
    }
    track();
  }
  function drawCanvas(custom) {
    clearGuide();
    canvasShown = true;
    menuShown = false;
    const snap = stories[custom ? 'change' : 'built'];
    const conv = $ui('.conversation'),
      layout = $ui('.chat-layout'),
      stage = $ui('.room-canvas-stage');
    layout.classList.add('has-canvas-split');
    conv.classList.add('is-canvas-split', 'is-canvas-chat-collapsed');
    stage.hidden = false;
    stage.classList.add('story-canvas');
    outer.app.classList.add('mobile-room');
    $ui('.chat-header-actions').innerHTML = snap.headers[home ? 3 : 1];
    if (custom && !currentMeal.custom) {
      currentMeal.query = '';
      currentMeal.only = false;
      currentMeal.open = false;
    }
    currentMeal.custom = !!custom;
    if (!custom) {
      currentMeal.liked = false;
      currentMeal.only = false;
    }
    stage.innerHTML =
      '<div class="story-note"><span class="book-dish-caption"></span><div class="story-final-actions"></div></div><div class="story-canvas-host"></div>';
    const actions = $(stage, '.story-final-actions'),
      line = $(stage, '.book-dish-caption');
    function notify(event) {
      const liked = custom && currentMeal.liked;
      line.textContent = custom
        ? (liked ? '已收藏。' : '点爱心收藏。') + '想进群就看菜谱？右上角「⋯」可以把画布设为本端首页。'
        : event === 'opened'
          ? '可以调整人数，食材分量会跟着变。'
          : '试着搜“鸡蛋”，再展开做法。想改画布，在群里说就行。';
      actions.innerHTML = custom
        ? '<button type="button" data-panel="finish">完成指引 →</button>'
        : '<button type="button" data-panel="customize">回群聊，加个收藏按钮 →</button>';
    }
    notify();
    installRecipe($(stage, '.story-canvas-host'), recipe, currentMeal, notify);
    reveal(stage);
  }
  function canvasButtons(b) {
    const act = b?.dataset.action,
      op = b?.dataset.panel;
    if (!canvasShown) return false;
    const snap = stories[item.custom ? 'change' : 'built'];
    if (op === 'finish') {
      completeWeekend();
      return true;
    }
    if (op === 'customize' || act === 'canvas-design-start') {
      page = editAt;
      show();
      return true;
    }
    if (act === 'canvas-mode-chat') {
      page = item.custom ? newAt : editAt;
      show();
      return true;
    }
    if (act === 'canvas-menu-toggle') {
      menuShown = !menuShown;
      $ui('.chat-header-actions').innerHTML = snap.headers[menuShown ? (home ? 4 : 2) : home ? 3 : 1];
      return true;
    }
    if (act === 'canvas-set-home') {
      home = !home;
      drawCanvas(item.custom);
      status(outer, home ? '仅在本次示例中，吃饭群将优先打开菜谱。' : '示例已恢复为群聊首页。');
      return true;
    }
    if (act === 'canvas-reload' || act === 'canvas-mode-canvas') {
      drawCanvas(item.custom);
      return true;
    }
    if (!act || b.closest('.story-canvas-host')) return true;
    return false;
  }
  function activate(f, e) {
    const target = e.target;
    if (!target?.closest) return;
    if (target.closest('.learn-dock,.story-canvas-host')) return;
    const b = target.closest('[data-action],[data-panel]');
    const a = b?.dataset.action;
    if (pendingTurn) {
      if (a === 'select-room' || a === 'room-back' || a === 'jump-card-source') {
        cancelReply();
        show(false);
      } else {
        e.preventDefault();
        return;
      }
    }
    if (canvasButtons(b)) {
      e.preventDefault();
      return;
    }
    if (
      guide &&
      phase === 2 &&
      page === 1 &&
      !paused &&
      painted === stories.request &&
      ['prompt-toggle', 'prompt-skip', 'prompt-dock-toggle-form', 'prompt-dock-collapse'].includes(a)
    ) {
      e.preventDefault();
      if (a === 'prompt-dock-toggle-form' || a === 'prompt-dock-collapse') {
        const dock = $ui('.pending-prompt-dock');
        if (dock) dock.hidden = true;
        $ui('.prompt-card')?.scrollIntoView({ block: 'nearest' });
        track();
        return;
      }
      if (a === 'prompt-skip' || b.dataset.optId === 'hold') {
        startReply('paused', () => {
          paused = true;
          show();
        });
        return;
      }
      if (b.dataset.optId === 'start') {
        forward();
        return;
      }
    }
    if (guideOn()) {
      if (extra === 'faq') return;
      const hit = anchor?.contains(target);
      if (
        hit ||
        (item?.draft && target.closest('.composer-send')) ||
        (item.scene === 'separated' && a === 'jump-card-source') ||
        (item.scene === 'details' && a === 'close-details')
      ) {
        e.preventDefault();
        forward();
        return;
      }
      if (item.scene === 'concurrent' && a === 'toggle-room-executions') {
        e.preventDefault();
        forward();
        return;
      }
      if (
        (item.scene === 'attach' && a === 'toggle-attach-menu') ||
        (item.scene === 'speed' && a === 'close-speed-popover')
      ) {
        e.preventDefault();
        forward();
        return;
      }
    }
    if (!b) return;
    e.preventDefault();
    if (a === 'toggle-sidebar') {
      outer.app.classList.toggle('sidebar-collapsed');
      if (guideOn()) explore();
      return;
    }
    if (a === 'room-back') {
      outer.app.classList.remove('mobile-room');
      if (guideOn()) explore();
      return;
    }
    if (a === 'toggle-focus-dropdown' || a === 'toggle-folder' || a === 'toggle-focus-expand-all') {
      if (guideOn()) explore();
      const list = a === 'toggle-folder' ? $ui('.folder-section .bot-contacts') : $ui('.focus-viewport-shell');
      if (list) list.hidden = !list.hidden;
      return;
    }
    if (a === 'select-room' || a === 'jump-card-source') {
      const id = b.dataset.id || b.dataset.room || (a === 'jump-card-source' ? FL : null);

      const base = stories[paused ? 'paused' : declined ? 'later' : book[phase]?.[page]?.scene];
      const next = stories[base?.peers?.[id]];
      if (!next) return;
      outer.app.classList.add('mobile-room');
      if (next === painted && !canvasShown) return;
      explore();
      paint(next);
      if (id === DN && home && next.headers) {
        item = { canvas: true, custom: page >= newAt };
        drawCanvas(item.custom);
      }
      return;
    }
    if (
      a === 'new-room' ||
      a === 'toggle-attach-menu' ||
      a === 'toggle-speed-popover' ||
      a === 'toggle-details' ||
      a === 'toggle-room-executions' ||
      a === 'close-details' ||
      a === 'close-speed-popover'
    ) {
      const base = stories[paused ? 'paused' : declined ? 'later' : book[phase]?.[page]?.scene];
      let snap;
      if (a === 'new-room') {
        status(f, '这次在主群说出需求，Summon 会帮你建好群。');
        return;
      } else if (painted?.room === GM && phase === 2) {
        const current = base.peers[GM];
        if (a === 'toggle-room-executions' && base.executing) {
          const drawer = base.game === 5 ? 'revised' : 'concurrent';
          snap = painted === stories[drawer] ? current : drawer;
        } else if (a === 'toggle-details' && base.game === 3) snap = painted === stories.details ? current : 'details';
        else if (a === 'toggle-attach-menu' && base.game === 8) snap = painted === stories.attach ? current : 'attach';
        else if (a === 'toggle-speed-popover' && base.game === 8 && canTeachSpeed(host.connection()))
          snap = painted === stories.speed ? current : 'speed';
        else if (a === 'close-details' || a === 'close-speed-popover') snap = current;
      }
      if (!snap) {
        status(f, '在「游戏关卡设计」里可以跟着任务试用这些按钮。');
        return;
      }
      if (guideOn()) explore();
      outer.app.classList.add('mobile-room');
      paint(stories[snap]);
      return;
    }
    if (guide && a === 'canvas-mode-canvas') {
      item = { canvas: true, custom: currentMeal.custom };
      drawCanvas(item.custom);
      return;
    }
    status(f, '这里只展示界面，没有提交实际操作。');
  }
  function keyListener(e) {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Escape' && guide) {
      e.preventDefault();
      exitGuide();
      return;
    }
    const at = e.composedPath()[0];
    if (finished) {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        exitGuide();
      }
      return;
    }
    if (!phase && account !== 'roles') return;
    if (guide && !phase && account === 'roles' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      if (!e.repeat) {
        if (e.key === 'ArrowLeft') back();
        else forward();
      }
      return;
    }
    if (pendingTurn) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!e.repeat) {
          cancelReply();
          show(false);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (!e.repeat) deliverReply();
      } else if (e.key === 'Enter' && !at?.closest?.('button')) e.preventDefault();
      return;
    }
    if (passage) {
      if (['Enter', ' ', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        if (!e.repeat) stopCut(true);
      }
      return;
    }
    if (at?.closest?.('input,textarea,[contenteditable],select,button,.story-canvas-host')) return;
    if (!guide) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      back();
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      forward();
    }
  }
  function track() {
    cancelAnimationFrame(queue);
    if (guideOn()) queue = requestAnimationFrame(placeHint);
  }
  let small = nativeNarrow();
  function reflow() {
    if (!guide || passage || finished) return;
    const now = nativeNarrow();
    sheet.classList.toggle('learn-tight', sheet.clientWidth <= 720);
    if (now !== small) {
      small = now;
      if (guideOn()) show(false);
    }
    track();
  }
  document.addEventListener('keydown', keyListener, true);
  sheet.addEventListener('scroll', track, true);
  sheet.addEventListener('input', (e) => {
    if (e.target.matches('#message-input')) edited();
  });
  window.addEventListener('resize', reflow);
  const obs = new ResizeObserver(reflow);
  obs.observe(sheet);

  if (host.setup) account = 'connect';
  enter();
  function refreshWelcome() {
    if (!phase && account === 'roles' && slideNumber === 0) setupScreen();
  }
  // On a cold start the main WebView can finish loading under the splash.
  // Start the greeting when it becomes visible, without replaying on alt-tab.
  if (document.hidden) document.addEventListener('visibilitychange', refreshWelcome, { once: true });
  motion.addEventListener('change', refreshWelcome);
  return {
    connected() {
      if (phase || account !== 'connect') return;
      account = 'ready';
      show();
    },
    updateSpeed() {
      if (phase !== 2) applySpeedSupport();
    },
  };
}
window.startSummonGuide = startGuide;
