import { t as tr, translatedHtml as th } from '../app/i18n.js';
import './isolated-storage.js';
import '../model-icons.js';
import '../avatars.js';
import { brandFace } from '../summon-brand.js';
import { icon } from '../app/dom.js';
import { story, recipe } from './templates.js';
import { createScenes } from './scenes.js';
import { refreshLanguageMarkup } from '../app/i18n.js';

function startGuide(host) {
  let { stories, setLessonSpeed, responseAvatar, gameRequest, dispatch, dinnerRequest, evening, change, talk, iconsDemo } = createScenes();
  let refreshRecipe;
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
      find('[data-food=favorites]').hidden = !options.custom;
      heart.setAttribute('aria-pressed', String(options.liked));
      find('[data-heart] svg').setAttribute('fill', options.liked ? 'currentColor' : 'none');
      find('[data-heart] span').textContent = options.liked ? tr('web.tour.favorited') : tr('web.setup.make_again');
      message.textContent = options.liked ? tr('web.tour.added_to_favorites') : tr('web.setup.saved');
      const text = options.query || '';
      const ok = options.only ? options.liked : [...root.querySelectorAll('h2,h3,article,[data-food]')].some(el =>
        el.textContent.toLocaleLowerCase().includes(text.trim().toLocaleLowerCase()));
      find('article').hidden = !ok;
      find('.rc-empty').hidden = ok;
      find('.rc-count').textContent = ok ? tr('web.setup.1_dish') : tr('web.tour.no_matches');
      root
        .querySelectorAll('[data-food]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.food === (options.only ? 'favorites' : options.food || ''))));
      steps.hidden = !options.open;
      expand.textContent = options.open ? tr('web.tour.hide_steps') : tr('web.setup.show_recipe');
      expand.setAttribute('aria-expanded', String(options.open));
      const n = options.people;
      find('[data-serves]').textContent = tr('web.setup.servings', { count: n });
      find('.rc-ingredients').textContent =
        tr('web.setup.serving_amounts', { count: n, eggs: Math.ceil(1.5 * n) });
    }
    search.value = options.query || '';
    search.oninput = () => {
      options.only = false;
      options.food = '';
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
        options.only = b.dataset.food === 'favorites';
        options.food = b.dataset.food;
        options.query = !options.only && options.food ? b.textContent : '';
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
    refreshRecipe = () => {
      if (!target.isConnected) return;
      refreshLanguageMarkup(root, recipe());
      update();
      notify(options.open ? 'opened' : '');
    };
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
  const readBook = () => [
    [],
    [
      {
        scene: 'begin',
        point: sendButton,
        get title() { return tr('web.tour.start_in_the_main_room'); },
        get body() { return tr('web.tour.summon_on_the_left_is_your'); },
        draft: talk[0][1],
        get go() { return tr('web.tour.ask_about_the_weekend'); },
      },
      {
        scene: 'weekend',
        point: sendButton,
        get title() { return tr('web.tour.blossoms_sound_good_can_my_parents'); },
        get body() { return tr('web.tour.you_have_a_destination_food_and'); },
        draft: talk[2][1],
        get go() { return tr('web.tour.ask_for_an_easy_walk'); },
      },
      {
        scene: 'bloom',
        point: sendButton,
        get title() { return tr('web.tour.skip_the_hill_and_add_brunch'); },
        get body() { return tr('web.tour.enjoy_the_view_by_the_benches'); },
        draft: talk[4][1],
        get go() { return tr('web.tour.set_saturday_morning'); },
      },
      {
        scene: 'separated',
        point: travel,
        get title() { return tr('web.tour.a_topic_becomes_a_thread'); },
        get body() { return tr('web.tour.after_a_few_turns_or_when'); },
        get go() { return tr('web.tour.open_weekend_blossoms'); },
      },
      {
        scene: 'walk',
        point: sendButton,
        get title() { return tr('web.tour.a_reminder_to_leave'); },
        get body() { return tr('web.tour.your_parents_the_benches_and_brunch'); },
        draft: talk[6][1],
        get go() { return tr('web.tour.set_it_for_8_tomorrow'); },
      },
      {
        scene: 'promise',
        point: hub,
        get title() { return tr('web.tour.find_folded_threads_anytime'); },
        get body() { return tr('web.tour.idle_threads_fold_away_ask_for'); },
        get go() { return tr('web.tour.return_and_wait_until_morning'); },
        cut: [tr('web.tour.fri_18_00'), tr('web.tour.14_hours_later'), tr('web.tour.sat_08_00'), tr('web.tour.see_the_blossoms_with_your_parents'), 'bloom'],
      },
      {
        scene: 'alarm',
        point: '[data-card-action=ack]',
        get title() { return tr('web.tour.sat_08_00_time_to_leave'); },
        get body() { return tr('web.tour.the_route_and_packing_reminder_arrived'); },
        get go() { return tr('web.tour.got_it_lets_go'); },
        cut: [tr('web.tour.sat_08_00'), tr('web.tour.6_hours_later'), tr('web.tour.sat_14_00'), tr('web.tour.get_home_and_open_the_game'), 'play'],
      },
    ],
    [
      {
        scene: 'afternoon',
        point: sendButton,
        get title() { return tr('web.tour.back_in_the_main_room_try'); },
        get body() { return tr('web.tour.your_platformer_needs_design_and_code'); },
        draft: gameRequest,
        get go() { return tr('web.tour.design_lava_castle'); },
      },
      {
        scene: 'request',
        point: '.prompt-option[data-opt-id=start]',
        get title() { return tr('web.tour.confirm_the_project_and_read_access'); },
        get body() { return tr('web.tour.confirm_the_sample_folder_to_plan'); },
        get go() { return tr('web.tour.use_this_folder_and_plan_first'); },
      },
      {
        scene: 'project',
        point: projectRow,
        get title() { return tr('web.tour.create_a_room_for_teamwork'); },
        get body() { return tr('web.tour.summon_can_turn_a_thread_into'); },
        get go() { return tr('web.tour.meet_the_team'); },
      },
      {
        scene: 'game',
        point: '.chat-title-pill',
        get title() { return tr('web.tour.your_team_is_ready'); },
        get body() { return tr('web.tour.the_designer_plans_jumps_and_the'); },
        get go() { return tr('web.tour.view_members'); },
      },
      {
        scene: 'details',
        point: '.profile-members',
        get title() { return tr('web.tour.familiar_teammates_across_rooms'); },
        get body() { return tr('web.tour.bots_can_join_several_rooms_summon'); },
        get go() { return tr('web.tour.view_the_project_folder'); },
      },
      {
        scene: 'details',
        point: '.room-workspaces-card',
        get title() { return tr('web.tour.workspaces_are_connected'); },
        get body() { return tr('web.tour.plans_and_references_go_in_the'); },
        get go() { return tr('web.tour.return_to_see_progress'); },
      },
      {
        scene: 'game',
        point: '.cwb-main',
        get title() { return tr('web.tour.two_tasks_at_once'); },
        get body() { return tr('web.tour.open_the_two_progress_items_above'); },
        get go() { return tr('web.tour.expand_progress'); },
      },
      {
        scene: 'concurrent',
        point: '.work-loose-list',
        get title() { return tr('web.tour.two_tasks_in_parallel'); },
        get body() { return tr('web.tour.the_designer_uses_agy_to_measure'); },
        get go() { return tr('web.tour.collapse_and_add_a_request'); },
      },
      {
        scene: 'game',
        point: sendButton,
        get title() { return tr('web.tour.fall_in_lava_and_start_over'); },
        get body() { return tr('web.tour.want_to_help_beginners_tell_the'); },
        draft: dispatch,
        get go() { return tr('web.tour.help_beginners_recover'); },
      },
      {
        scene: 'clue',
        point: '.chat-message.incoming .message-bubble',
        get title() { return tr('web.tour.new_instructions_reached_the_team'); },
        get body() { return tr('web.tour.where_should_the_flag_go_which'); },
        get go() { return tr('web.tour.view_the_sketch'); },
        cut: [tr('web.tour.sat_14_04'), tr('web.tour.6_minutes_later'), tr('web.tour.sat_14_10'), tr('web.tour.lava_castle_first_design_ready'), 'castle'],
      },
      {
        scene: 'result',
        point: '.composer-plus',
        get title() { return tr('web.tour.sat_14_10_try_the_route'); },
        get body() { return tr('web.tour.jump_from_the_first_star_to'); },
        get go() { return tr('web.tour.see_attachments'); },
      },
      {
        scene: 'attach',
        point: '.composer-attach-menu',
        get title() { return tr('web.tour.send_sketches_and_references'); },
        get body() { return tr('web.tour.draw_your_changes_for_the_team'); },
        get go() { return tr('web.tour.see_the_lightning_button'); },
      },
      {
        scene: 'result',
        point: '.composer-speed-btn',
        onlySpeed: true,
        get title() { return tr('web.tour.the_lightning_button_speeds_up_replies'); },
        get body() { return tr('web.tour.tap_the_lightning_bolt_for_room'); },
        get go() { return tr('web.tour.view_speed_settings'); },
      },
      {
        scene: 'speed',
        point: '.speed-popover',
        onlySpeed: true,
        get title() { return tr('web.tour.turn_it_on_when_needed'); },
        get body() { return tr('web.tour.chat_speeds_up_main_model_replies'); },
        get go() { return tr('web.tour.return_to_plan_dinner'); },
        cut: [tr('web.tour.sat_14_10'), tr('web.tour.4_hours_later'), tr('web.tour.sat_18_10'), tr('web.tour.whats_in_the_fridge'), 'kitchen'],
      },
    ],
    [
      {
        scene: 'eveningHub',
        point: sendButton,
        get title() { return tr('web.tour.sat_18_10_save_your_best'); },
        get body() { return tr('web.tour.you_know_you_want_a_dedicated'); },
        draft: dinnerRequest,
        get go() { return tr('web.tour.ask_summon_to_arrange_it'); },
      },
      {
        scene: 'family',
        point: dinnerRow,
        get title() { return tr('web.tour.the_food_room_is_ready'); },
        get body() { return tr('web.tour.tap_food_on_the_left_no'); },
        get go() { return tr('web.tour.open_food'); },
      },
      {
        scene: 'dinner',
        point: sendButton,
        get title() { return tr('web.tour.whats_for_dinner'); },
        get body() { return tr('web.tour.mention_the_tomatoes_eggs_and_leftover'); },
        draft: evening[1][1],
        get go() { return tr('web.tour.ask_about_dinner'); },
      },
      {
        scene: 'recipe',
        point: '.chat-message.incoming .message-bubble',
        get title() { return tr('web.tour.sat_18_13_try_tomato_and'); },
        get body() { return tr('web.tour.you_have_ingredients_and_steps_for'); },
        get go() { return tr('web.tour.lets_eat'); },
        cut: [tr('web.tour.sat_18_13'), tr('web.tour.30_minutes_later'), tr('web.tour.sat_18_43'), tr('web.tour.make_this_bowl_again'), 'meal'],
      },
      {
        scene: 'recipe',
        point: sendButton,
        get title() { return tr('web.tour.sat_18_43_save_it_for'); },
        get body() { return tr('web.tour.just_ask_summon_to_remember_the'); },
        draft: evening[3][1],
        get go() { return tr('web.tour.save_this_dish'); },
      },
      {
        scene: 'suggest',
        point: '.chat-message.incoming .message-bubble',
        get title() { return tr('web.tour.recipe_saved_want_a_panel'); },
        get body() { return tr('web.tour.summon_suggests_a_panel_you_can'); },
        get go() { return tr('web.tour.create_a_panel'); },
        alt: tr('web.tour.just_keep_the_recipe'),
        action: 'offer',
      },
      {
        scene: 'built',
        point: '[data-action=canvas-mode-canvas]',
        get title() { return tr('web.tour.your_panel_is_in_canvas'); },
        get body() { return tr('web.tour.custom_room_pages_are_called_canvases'); },
        get go() { return tr('web.tour.open_family_recipes'); },
      },
      { scene: 'built', canvas: true },
      {
        scene: 'built',
        point: sendButton,
        get title() { return tr('web.tour.keep_refining_your_panel'); },
        get body() { return tr('web.tour.return_to_chat_and_ask_for'); },
        draft: change[1],
        get go() { return tr('web.tour.add_a_favorite_button'); },
      },
      {
        scene: 'change',
        point: '[data-action=canvas-mode-canvas]',
        get title() { return tr('web.tour.updated_check_canvas_again'); },
        get body() { return tr('web.tour.the_recipe_is_still_there_tap'); },
        get go() { return tr('web.tour.view_updated_panel'); },
      },
      { scene: 'change', canvas: true, custom: true },
    ],
  ];
  let book = readBook();
  let allProjectSteps = book[2].slice();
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
      guide = newNode(story());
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
    enter.textContent = signedIn ? tr('web.tour.talk_about_the_weekend') : tr('web.tour.try_locally');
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
        for (const el of many(outer.main, '.composer-speed-popover-host,.composer-speed-btn'))
          el.remove();
      if (screen.room === GM && screen.game === 8) appendLevelPlan();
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
    status(f, tr('web.tour.practice_only_messages_arent_sent_return'));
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
          get title() { return tr('web.tour.no_room_created_or_project_accessed'); },
          get body() { return tr('web.tour.you_control_the_scope_stay_here'); },
          get go() { return tr('web.tour.review_the_sample_folder'); },
        }
      : declined
        ? {
            scene: 'later',
            point: '.chat-message.incoming .message-bubble',
            get title() { return tr('web.tour.the_recipe_is_saved_add_a'); },
            get body() { return tr('web.tour.ask_food_how_to_make_the'); },
            get go() { return tr('web.tour.create_a_panel_now'); },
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
    return `<svg class="we-level" viewBox="0 0 640 228" role="img" aria-label="${th('web.tour.level_two_lava_castle_jump_over')}" xmlns="http://www.w3.org/2000/svg">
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
  const readIntroSlides = () => [
    {
      name: tr('web.tour.meet_summon'),
      get title() { return tr('web.tour.hi_im_summon'); },
      detail: tr('web.tour.work_here_with_ai_teammates_called'),
      get go() { return tr('web.tour.meet_a_bot'); },
    },
    {
      name: tr('web.tour.how_bots_share_work_and_learn'),
      get title() { return tr('web.tour.how_does_a_trip_planner_get'); },
      detail: tr('web.tour.one_planner_listens_checks_routes_and'),
      note: tr('web.tour.quick_read_decides_whether_to_reply'),
      get go() { return tr('web.tour.what_does_the_main_model_do'); },
    },
    {
      name: tr('web.tour.main_model_and_context'),
      get title() { return tr('web.tour.how_does_it_understand_like_last'); },
      detail: tr('web.tour.do_you_mean_the_east_gate'),
      note: tr('web.tour.summon_gives_the_model_relevant_messages'),
      get go() { return tr('web.tour.which_subscriptions_work'); },
    },
    {
      name: tr('web.tour.subscriptions_and_model_apis'),
      get title() { return tr('web.tour.why_add_a_main_model_if'); },
      detail: tr('web.tour.for_each_bot_to_reply_with'),
      note: tr('web.tour.claude_code_cc_and_antigravity_agy'),
      get go() { return tr('web.tour.why_separate_chat_and_work'); },
    },
    {
      name: tr('web.tour.chat_while_work_continues'),
      get title() { return tr('web.tour.chat_while_the_level_changes'); },
      detail: tr('web.tour.if_every_teammate_thought_for_minutes'),
      note: tr('web.tour.engines_handle_slow_work_like_reading'),
      get go() { return tr('web.tour.does_this_use_more_tokens'); },
    },
    {
      name: tr('web.tour.internal_conversations_and_tokens'),
      get title() { return tr('web.tour.are_multiple_conversations_worth_it'); },
      detail: tr('web.tour.tokens_measure_model_input_and_output'),
      note: tr('web.tour.quick_read_appends_messages_to_a'),
      get go() { return tr('web.tour.see_how_engines_share_work'); },
    },
    {
      name: tr('web.tour.engines_and_parallel_work'),
      get title() { return tr('web.tour.engines_work_together_you_make_key'); },
      detail: tr('web.tour.agy_adjusted_platform_spacing_and_claude'),
      note: tr('web.tour.connected_engines_such_as_claude_code'),
      get go() { return tr('web.tour.see_setup_options'); },
    },
    {
      name: tr('web.tour.before_connecting'),
      get title() { return tr('web.tour.start_with_chat_add_engines_later'); },
      detail: tr('web.tour.choose_a_main_model_summon_checks'),
      note: tr('web.tour.next_youll_see_engines_found_on'),
      get go() { return tr('web.tour.connect_a_main_model'); },
    },
  ];
  let introSlides = readIntroSlides();

  const readConnectionExamples = () => [
    [tr('web.tour.i_subscribe_to_codex_or_grok'), tr('web.tour.choose_the_subscription_and_sign_in')],
    [tr('web.tour.i_have_a_model_api_key'), tr('web.tour.choose_a_provider_enter_the_key')],
    [tr('web.tour.i_only_have_cc_or_agy'), tr('web.tour.keep_that_login_for_the_engine')],
  ];
  let connectionExamples = readConnectionExamples();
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
    return context?.chatSpeed?.supported === true;
  }
  function applySpeedSupport() {
    const enabled = canTeachSpeed(host.connection());
    setLessonSpeed(host.connection()?.chatSpeed);
    book[2] = allProjectSteps
      .filter((s) => enabled || !s.onlySpeed)
      .map((s) =>
        !enabled && s.scene === 'attach'
          ? {
              ...s,
              get body() { return tr('web.tour.screenshots_show_what_to_change_and'); },
              get go() { return tr('web.tour.return_to_plan_dinner'); },
              cut: allProjectSteps.at(-1).cut,
            }
          : s,
      );
  }
  const readTripStages = () => [
    [tr('web.model.quick_read'), tr('web.tour.decide_whether_to_reply'), tr('web.tour.someone_asks_about_a_trip_the')],
    [tr('web.composer.main_thread'), tr('web.tour.understand_easy'), tr('web.tour.your_parents_found_hills_tiring_the')],
    [tr('web.tour.research'), tr('web.tour.compare_two_routes'), tr('web.tour.the_west_gate_is_closer_but')],
    [tr('web.tour.memory_and_reflection'), tr('web.tour.remember_what_worked'), tr('web.tour.prefer_flat_paths_with_benches_for')],
  ];
  let tripStages = readTripStages();
  function tripIllustration() {
    return `<div class="we-specialist">
      <div class="we-speech we-you" data-trip-request>${th('web.tour.find_an_easy_walk_to_see')}</div>
      <div class="we-trip-steps" role="group" aria-label="${th('web.tour.trip_planner_conversations_pick_a_step')}">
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
        request.textContent = index === end ? tr('web.tour.just_back_from_the_east_gate') : original;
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
    const prefix = '<span class="we-cached"><span>' + th('web.tour.role') + '</span><span>' + th('web.tour.room_rules') + '</span><span>' + th('web.tour.make_the_first_jump_easier') + '</span></span>';
    return `<div class="we-token-example" aria-label="${th('web.tour.two_successive_quick_reads_by_one')}">
      <div class="we-read-row"><strong>${th('web.tour.previous_read')}</strong>${prefix}</div>
      <div class="we-read-row"><strong>${th('web.tour.current_read')}</strong>${prefix}<span class="we-added">${th('web.tour.respawn_at_the_flag')}</span></div>
      <div class="we-read-row we-read-legend"><span>${th('web.tour.same_prefix_reusable_cache')}</span><span>${th('web.tour.new_request')}</span></div>
      <small class="we-cache-sample">${th('web.tour.in_a_sample_of_4_118')}</small>
    </div>`;
  }

  function engineIllustration() {
    // Nine sample levels, each with twelve jobs. This is a local illustration.
    const jobs = [
      ['AGY', tr('web.tour.tune_first_jump')], ['Claude Code', tr('web.tour.save_checkpoint')], ['Codex', tr('web.tour.check_collisions')],
      ['AGY', tr('web.tour.run_beginner_route')], ['Codex', tr('web.tour.check_gate_rules')], ['Claude Code', tr('web.tour.fix_respawn_point')],
      ['Codex', tr('web.tour.time_platform_movement')], ['AGY', tr('web.tour.try_consecutive_jumps')], ['Claude Code', tr('web.tour.tune_camera_follow')],
      ['AGY', tr('web.tour.check_landing_area')], ['Claude Code', tr('web.tour.sync_stars')], ['Codex', tr('web.tour.replay_route')],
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
        <div class="we-job-count">${th('web.tour.demo_coordinating_sessions_in_the_background', { value: rooms.length })}</div>
        <div class="we-deck-scene">${castleLevel()}<b>${th('web.tour.lava_castle')}</b></div>
        <div class="we-decision">
          <div aria-live="polite">${th('web.tour.jump_and_checkpoint_updated_how_many')}</div>
          <div class="we-goals" role="group" aria-label="${th('web.tour.choose_the_demo_gate_rule')}">
            <button type="button" data-unlock="1" aria-pressed="false">${th('web.tour.just_one_star')}</button>
            <button type="button" data-unlock="3" aria-pressed="false">${th('web.tour.all_three_stars')}</button>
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
        ? tr('web.tour.one_star_opens_the_gate_the')
        : tr('web.tour.the_gate_opens_only_with_all');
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
  <span class="we-satellite"><span class="we-cloud">${th('web.tour.where_should_we_go_this_weekend')}</span></span>
  <span class="we-satellite"><span class="we-cloud we-play">${th('web.tour.design_a_game_level')}</span></span>
  <span class="we-satellite"><span class="we-cloud we-dish">${th('web.tour.remember_this_dish')}</span></span>
 </div></div>`;
    if (n === 1) return tripIllustration();
    if (n === 2)
      return `<div class="we-context">
        <div class="we-speech we-you">${th('web.tour.botanical_garden_with_my_parents_this')}</div>
        <div class="we-recall">
          <span><b>${th('web.tour.last_trip')}</b>${th('web.tour.flat_east_gate_path_for_blossoms')}</span>
          <span><b>${th('web.tour.saved_preference')}</b>${th('web.tour.avoid_hills_with_my_parents')}</span>
        </div>
        <div class="we-speech we-me">${teamFace('travel', 40)}<span>${th('web.tour.a_flat_route_again_from_the')}</span></div>
      </div>`;
    if (n === 3)
      return `<div class="we-routes">
        <div class="we-route">
          <div class="we-route-icon">${teamFace('chat', 46)}</div>
          <div><strong>${th('web.tour.summon_calls_the_model')}</strong><small>${th('web.tour.with_each_bots_context')}</small></div>
          <span class="we-bridge" aria-hidden="true"></span>
          <div><strong>${th('web.tour.main_chat_model')}</strong><small>${th('web.tour.codex_or_grok_subscription_or_model')}</small></div>
        </div>
        <div class="we-route">
          <div class="we-route-icon we-tools">${iconsDemo.Antigravity}${iconsDemo.Claude}</div>
          <div><strong>${th('web.tour.the_tool_calls_the_model')}</strong><small>${th('web.tour.it_manages_its_own_sessions')}</small></div>
          <span class="we-bridge" aria-hidden="true"></span>
          <div><strong>${th('web.tour.work_engine')}</strong><small>${th('web.tour.claude_code_or_agy_subscription_login')}</small></div>
        </div>
      </div>`;
    if (n === 4)
      return `<div class="we-parallel">
        <div class="we-speech we-you">${th('web.tour.level_two_is_too_hard_make')}</div>
        <div class="we-speech we-me">${teamFace('chat', 36)}<span>${th('web.tour.ill_ask_the_designer_to_try')}</span></div>
        <div class="we-running">
          <div><i>${iconsDemo.Antigravity}</i><b>${th('web.tour.agy_is_adjusting_the_platforms')}</b><span></span></div>
          <div><i>${iconsDemo.Claude}</i><b>${th('web.tour.claude_code_is_checking_saves')}</b><span></span></div>
        </div>
        <div class="we-speech we-you">${th('web.tour.also_let_me_resume_at_the')}</div>
      </div>`;
    if (n === 5) return tokenIllustration();
    if (n === 6) return engineIllustration();
    return `<div class="we-prep">
      <div class="we-examples" role="group" aria-label="${th('web.tour.setup_by_account_type')}">
        ${connectionExamples.map(([label], i) =>
          `<button type="button" data-example="${i}" aria-pressed="${i === exampleIndex}">${label}</button>`).join('')}
      </div>
      <div class="we-prep-answer">${teamFace('chat', 64)}<span data-example-answer aria-live="polite">${connectionExamples[exampleIndex][1]}</span></div>
    </div>`;
  }
  function teamFace(role, size) {
    const appearance = role === 'travel' ? { ...window.SummonAvatars.defaults('bot-components'), shape: brandFace.shape } : brandFace;
    return window.SummonAvatars.render(appearance, size, {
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
 ${slideNumber ? '<button type="button" class="story-link-btn" data-act="back">' + th('web.tour.previous') + '</button>' : ''}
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
    figure.innerHTML = `<div class="we-map-title"><strong>${th('web.tour.lava_castle')}</strong><span>${th('web.tour.platformer_level_sketch')}</span></div>${castleLevel()}<figcaption>${th('web.tour.practice_flag_platform_three_star_gate')}</figcaption>`;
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
      $(el, '.we-final-copy p').textContent = tr('web.tour.demo_complete_return_to_the_main');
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
  const readReplyBeats = () => ({
    weekend: [2, 810, tr('web.tour.finding_weekend_ideas')],
    bloom: [2, 880, tr('web.tour.finding_an_easy_walk')],
    separated: [3, 730, tr('web.tour.planning_the_trip')],
    promise: [2, 680, tr('web.tour.setting_the_reminder')],
    request: [3, 790, tr('web.tour.checking_the_workspace')],
    project: [3, 850, tr('web.tour.inviting_teammates')],
    paused: [2, 650, tr('web.tour.replying')],
    clue: [2, 815, tr('web.tour.updating_level_requirements')],
    family: [2, 850, tr('web.tour.preparing_food')],
    recipe: [3, 760, tr('web.tour.planning_dinner')],
    suggest: [2, 875, tr('web.tour.saving_the_recipe')],
    later: [2, 670, tr('web.tour.replying')],
    built: [3, 870, tr('web.tour.creating_the_recipe_canvas')],
    change: [3, 810, tr('web.tour.adding_favorites')],
    faq: [2, 830, tr('activity.thinking')],
  });
  let replyBeats = readReplyBeats();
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
      turn.skip.textContent = tr('web.tour.continue');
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
    const ack = $(bubble, '.message-acks') || newNode(`<div class="message-acks" aria-label="${th('web.timeline.acks_a11y')}">
      <span class="message-ack-pill"><span class="message-ack-badge">${icon('check', 11)}${th('web.timeline.ack_received')}</span>
      <span class="message-ack-sep"></span>${brandAvatar(15)}<span class="message-ack-name">Summon</span></span></div>`);
    cancelHintDelay();
    clearGuide();
    const [turns, period, label] = replyBeats[target] || [2, 820, tr('activity.thinking')];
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
    skip.textContent = tr('web.tour.skip_wait');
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
    const label = ['', tr('web.tour.weekend_blossoms'), tr('web.story.game_level_design'), tr('web.tour.dinner_recipes')][phase];
    const meta = paused ? tr('models.not_connected') : declined ? tr('web.setup.saved') : page + 1 + ' / ' + book[phase].length;
    const prev = phase === 1 && page === 0 ? tr('web.tour.see_roles_first') : tr('web.tour.back');
    let optional = '';
    if (item.action === 'offer') optional = '<button type="button" data-act="decline">' + th('web.tour.save_only_skip_the_panel') + '</button>';
    else if ((phase === 1 && [0, 3, 4].includes(page)) || (phase === 2 && [0, 3, 4, 8, 10, 12].includes(page)))
      optional = '<button data-act="faq">' + th('web.tour.ask_summon_in_the_room') + '</button>';
    if (phase === 2 && page >= 11 && page < book[2].length - 1)
      optional += '<button type="button" data-part="3">' + th('web.tour.skip_to_dinner') + '</button>';
    if (paused || declined) optional = '';
    const top =
      '<div class="learn-line">' +
      brandAvatar(28) +
      '<span class="learn-sub">' +
      label +
      '</span><span class="learn-progress">' +
      meta +
      '</span><button class="learn-hide" type="button" data-act="hide" title="' + th('web.tour.explore_freely') + '" aria-label="' + th('web.tour.hide_tips') + '">' +
      icons.close +
      '</button></div>';
    const back = '<button type="button" class="learn-prev" data-act="back">' + prev + '</button>';
    caption.classList.toggle('view-practice', faq);
    if (faq) {
      caption.innerHTML =
        top +
        '<h2>' + th('web.tour.ask_in_this_room') + '</h2><p>' + th('web.tour.pick_a_question_and_send_it') + '</p><div class="learn-picks"><button data-ask="why">' + th('web.tour.why_can_cc_and_agy_work') + '' +
        arrow +
        '</button><button data-ask="bot">' + th('web.tour.do_i_create_bots_myself') + '' +
        arrow +
        '</button><button data-ask="what">' + th('web.tour.quick_read_or_main_chat') + '' +
        arrow +
        '</button><button data-ask="where">' + th('web.tour.which_room_should_i_use') + '' +
        arrow +
        '</button></div><footer><button data-act="resume" class="learn-prev">' + th('web.tour.resume_practice') + '</button></footer>';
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
      get title() { return tr('web.tour.ask_here'); },
      get body() { return tr('web.tour.the_question_is_in_the_sample'); },
      get go() { return tr('web.tour.view_sample_reply'); },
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
      get title() { return tr('web.tour.ask_anytime'); },
      get body() { return tr('web.tour.ask_how_a_button_works_or'); },
      get go() { return tr('web.tour.resume_practice'); },
    };
    extra = 'answer';
    drawHint(true);
  }
  function edited() {
    if (!guideOn() || !item?.draft || changed) return;
    changed = true;
    const p = $(caption, 'p');
    if (p) p.textContent = tr('web.tour.this_demo_is_scripted_your_edits');
    const go = $(caption, '.learn-go');
    if (go) {
      go.textContent = tr('web.tour.restore_sample');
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
        ? (liked ? tr('web.tour.favorited_detail') : tr('web.tour.tap_the_heart_to_favorite')) + tr('web.tour.want_recipes_first_use_at_the')
        : event === 'opened'
          ? tr('web.tour.change_servings_to_adjust_quantities')
          : tr('web.tour.search_for_egg_and_show_the');
      actions.innerHTML = custom
        ? '<button type="button" data-panel="finish">' + th('web.tour.finish_guide') + '</button>'
        : '<button type="button" data-panel="customize">' + th('web.tour.return_and_add_favorites') + '</button>';
    }
    notify();
    installRecipe($(stage, '.story-canvas-host'), recipe(), currentMeal, notify);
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
      status(outer, home ? tr('web.tour.food_will_open_recipes_first_in') : tr('web.tour.chat_is_the_demo_home_again'));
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
        status(f, tr('web.tour.tell_summon_what_you_need_in'));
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
        status(f, tr('web.tour.try_these_buttons_while_working_in'));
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
    status(f, tr('web.tour.demo_only_no_action_was_submitted'));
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
    refreshLanguage() {
      if (!guide) return;
      ({ stories, setLessonSpeed, responseAvatar, gameRequest, dispatch, dinnerRequest, evening, change, talk, iconsDemo } = createScenes());
      book = readBook();
      allProjectSteps = book[2].slice();
      applySpeedSupport();
      introSlides = readIntroSlides();
      connectionExamples = readConnectionExamples();
      tripStages = readTripStages();
      replyBeats = readReplyBeats();
      refreshLanguageMarkup(guide, newNode(story()).innerHTML);
      outer.side.setAttribute('aria-label', tr('web.setup.demo_groups'));
      if (!phase) {
        if (account === 'roles') drawDeck();
        if (account === 'remote') updateRemotePage();
        return;
      }
      // Keep the current exercise, its DOM, drafts and reply timers alive.
      if (painted?.key) {
        const key = painted.key;
        if (key.includes('--')) void stories[key.split('--')[0]];
        const scene = stories[key];
        if (scene) {
          painted = scene;
          refreshLanguageMarkup(outer.side, scene.side);
          refreshLanguageMarkup(outer.main, scene.body, { scripted: true });
        }
      }
      if (canvasShown) refreshRecipe?.();
      if (item && !paused && !declined && !extra && book[phase][page]?.scene === item.scene)
        Object.assign(item, { draft: book[phase][page].draft, cut: book[phase][page].cut });
      if (!passage && !quietHint && guideOn()) {
        if (!changed && item?.draft && !$ui('#message-input:focus')) write(item.draft);
        drawHint(false);
        if (changed) {
          changed = false;
          edited();
        }
      }
      track();
    },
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
