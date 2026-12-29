import { translatedHtml as th } from '../app/i18n.js';
export const story = () => `<div class="learn-dock">
  <header class="learn-top">
    <div class="learn-label"><span class="learn-badge">${th('web.setup.demo_nothing_is_sent')}</span></div>
    <nav class="learn-tabs" aria-label="${th('web.setup.guide_chapters')}">
      <button type="button" data-badge="${th('web.setup.demo_badge')}" data-part="0">${th('web.setup.connect_ai')}</button>
      <button type="button" data-badge="${th('web.setup.demo_badge')}" data-part="1">${th('web.setup.weekend_blossoms')}</button>
      <button type="button" data-badge="${th('web.setup.demo_badge')}" data-part="2">${th('web.setup.game_level')}</button>
      <button type="button" data-badge="${th('web.setup.demo_badge')}" data-part="3">${th('web.setup.dinner_recipes')}</button>
    </nav>
    <div class="learn-actions">
      <button type="button" class="learn-resume" data-act="resume" hidden>${th('web.setup.continue')}</button>
      <button type="button" class="learn-exit" data-act="exit" aria-keyshortcuts="Escape" title="${th('web.setup.back_to_main_group_esc')}">${th('web.setup.back_to_main_group')}</button>
    </div>
  </header>
  <section class="learn-setup" aria-label="${th('web.setup.connect_ai')}">
    <section class="we-deck" data-intro="roles" aria-label="${th('web.setup.meet_summon')}" aria-live="polite"></section>
    <section class="story-connect" data-intro="connect" hidden>
      <div class="story-choices">
        <div class="story-advice">
          <span>${th('web.setup.step_1_main_model')}</span><h2>${th('web.setup.which_account_do_you_use')}</h2>
          <p class="story-advice-text">${th('web.setup.sign_in_with_codex_or_grok')}</p>
          <p>${th('web.setup.checks_send_test_requests_to_the')}</p>
          <details><summary>${th('web.setup.only_have_agy_or_cc')}</summary><p>${th('web.setup.keep_claude_code_and_agy_subscriptions')}</p></details>
          <button type="button" class="story-link-btn" data-act="remote">${th('web.setup.skip_model_setup_and_try_the')}</button>
          <button type="button" class="story-link-btn" data-act="roles">${th('web.setup.review_roles')}</button>
        </div>
        <div class="story-provider"></div>
      </div>
    </section>
    <section class="story-ready" data-intro="ready" hidden>
      <div class="story-wrap">
        <div class="story-intro"><div class="story-salute"><span class="story-check">✓</span>${th('web.setup.main_model_connected')}</div>
          <h1>${th('web.setup.you_can_chat_now')}</h1><p>${th('web.setup.summon_is_waiting_in_the_main')}</p>
        </div>
        <div class="story-route-box" data-connection></div>
        <div class="story-engine-title">${th('web.setup.step_2_local_work_engines')} <span>${th('web.setup.optional_step')}</span>
          <button type="button" class="story-link-btn" data-ob-action="refresh-engines">${th('web.model.scan_again')}</button>
        </div>
        <div data-ob-engines aria-live="polite"></div>
        <p class="story-sub">${th('web.setup.you_can_chat_without_an_engine')}</p>
        <details class="story-checklist"><summary>${th('web.setup.what_if_my_engine_isnt_ready')}</summary>
         <div><b>${th('web.setup.not_found')}</b><span>${th('web.setup.install_it_on_the_computer_running')}</span></div>
         <div><b>${th('web.setup.sign_in_required')}</b><span>${th('web.setup.sign_in_inside_the_tool_then')}</span></div>
         <div><b>${th('web.setup.only_one_available')}</b><span>${th('web.setup.use_the_available_one_progress_shows')}</span></div>
        </details>
        <div class="story-bottom"><button type="button" class="story-link-btn" data-act="switch">${th('web.setup.change_main_model_detail')}</button><button type="button" class="story-primary" data-act="remote">${th('web.setup.learn_about_other_devices')} <span>→</span></button></div>
      </div>
    </section>
    <section class="we-remote" data-intro="remote" aria-labelledby="remote-title" hidden>
      <div class="we-devices" aria-hidden="true">
        <svg viewBox="0 0 620 206" class="we-device-art">
          <g stroke="currentColor" stroke-width="2.5">
            <rect x="27" y="44" width="75" height="140" rx="15" fill="var(--surface)"/>
            <path d="M54 53h21M56 174h17"/>
            <rect x="193" y="12" width="234" height="155" rx="17" fill="var(--surface)"/>
            <path d="M194 141h232M294 168v19l-21 8h74l-21-8v-19"/>
            <rect x="495" y="67" width="112" height="86" rx="8" fill="var(--surface)"/>
            <path d="M487 154h128l-6 8H493z" fill="var(--surface)"/>
          </g>
          <g stroke="#6c9d82" stroke-dasharray="3 6" stroke-width="2"><path d="M106 109h83M431 109h60"/></g>
          <g fill="#458267"><circle class="we-signal" cx="184" cy="109" r="5"/><circle class="we-signal" cx="436" cy="109" r="5"/></g>
          <g fill="#d7e8d7">
            <rect x="39" y="86" width="49" height="12" rx="6"/><rect x="507" y="94" width="67" height="14" rx="7"/>
          </g>
          <g fill="#e5bd82">
            <rect x="54" y="106" width="36" height="12" rx="6"/><rect x="546" y="117" width="47" height="13" rx="6"/>
          </g>
        </svg>
        <span class="we-host-face"></span>
      </div>
      <div class="we-deck-text">
        <h1 id="remote-title">${th('web.setup.pick_up_on_another_device')}</h1>
        <p>${th('web.setup.leave_this_computer_online_from_your')}</p>
        <p class="we-note">${th('web.setup.host_your_own_sign_in_and')}<button class="story-link-btn we-site" type="button" data-act="website">${th('web.setup.visit_website')}</button></p>
        <p class="we-note" data-login-later>${th('web.setup.no_sign_in_needed_locally_to')}</p>
      </div>
      <div class="we-slide-actions">
        <button type="button" class="story-link-btn" data-act="setup-back">${th('web.setup.back_to_setup')}</button>
        <button type="button" class="story-primary" data-part="1" data-practice>${th('web.setup.try_locally')}</button>
      </div>
      <p class="we-signed-in" role="status" hidden>${th('web.setup.signed_in_to_summon')}</p>
    </section>
  </section>
  <section class="story-cut" hidden aria-label="${th('web.setup.demo_time_jump')}">
    <button type="button" class="story-cut-skip" data-act="skip-time" aria-label="${th('web.setup.skip_time_jump')}">
      <span class="we-night-art" aria-hidden="true"></span>
      <span class="story-interval" role="status" aria-live="polite">
        <span class="story-time-from"></span>
        <strong class="story-elapsed"></strong>
        <span class="story-time-at"></span>
        <span class="story-where"></span>
      </span>
      <span class="story-skip-label">${th('web.setup.click_to_skip')}</span>
    </button>
  </section>
  <section class="we-ending" hidden role="region" aria-label="${th('web.setup.guide_complete')}">
    <div class="we-night-art" aria-hidden="true"></div>
    <div class="we-final-copy">
       <span class="we-last-mark"></span>
       <h1>${th('web.setup.all_set_enjoy')}</h1>
       <p>${th('web.setup.return_to_the_main_group_and')}</p>
       <button type="button" data-act="exit" class="we-back-home">${th('web.setup.back_to_main_group')} <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button>
    </div>
  </section>
  <div class="learn-pointer" hidden aria-hidden="true"><svg width="100%" height="100%"><path></path><circle r="5.5"></circle></svg></div>
  <section class="learn-hint" aria-live="polite" aria-label="${th('web.setup.current_tip')}" hidden></section>
</div>`;

export const recipe = () => `<section class="rc" aria-label="${th('web.setup.family_recipes')}">
<style>
:host{display:block;min-height:100%;font-family:inherit;container:recipe/inline-size;color:#362b22;background:#fbf8ef}
.rc,.rc *{box-sizing:border-box}
.rc{max-width:900px;margin:auto;padding:clamp(17px,4cqw,43px);color:#362b22;background:#fbf8ef;font:400 16px/1.55 "Segoe UI","Microsoft YaHei",sans-serif}
.rc :is(header,nav,footer){display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.rc :is(h1,h2,h3,p){margin:0}.rc h1{font-size:clamp(24px,4cqw,32px);letter-spacing:-.035em}.rc small{font-size:13px;color:#856c53}
.rc button,.rc input{background:none;border:0;font:inherit;color:inherit}.rc button{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 13px;background:#fffdf7;border:1px solid #e5daca;border-radius:24px;font-size:14px;white-space:nowrap}
.rc button:hover{background:#f7e6d5}
.rc button:focus-visible,.rc input:focus-visible{outline:2px solid #ac4b24;outline-offset:3px}
.rc header span{display:flex;align-items:center;gap:8px}
.rc header svg{width:36px;height:36px}
.rc .rc-search{display:flex;align-items:center;gap:8px;background:#fffdf7;min-width:0;padding:8px 13px;border:1px solid #ded4c5;border-radius:30px;width:min(290px,100%)}
.rc .rc-search input{width:100%;min-width:0;font-size:15px}.rc .rc-search svg{width:19px;height:19px;flex:none}
.rc nav{margin:18px 0;justify-content:flex-start;gap:6px}.rc nav small{margin-left:auto}
.rc button[aria-pressed=true]{color:#fffdf4;background:#78482f;border-color:#78482f}
.rc article{overflow:hidden;background:#fffdf8;border:1px solid #eadfcc;box-shadow:0 8px 20px #52301f09;border-radius:22px}
.rc .rc-hero{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);align-items:stretch}
.rc .rc-plate{display:grid;place-items:center;background:#f7e2be;background-image:linear-gradient(#fff5df55 1px,transparent 1px),linear-gradient(90deg,#fff5df55 1px,transparent 1px);background-size:26px 26px}
.rc .rc-plate>svg{width:100%;height:auto;max-height:285px;display:block}
.rc .rc-summary{padding:clamp(17px,3.6cqw,31px);align-self:center}
.rc .rc-summary .rc-key{display:flex;justify-content:space-between;align-items:center;color:#ac5229;font-weight:600;font-size:13px}
.rc .rc-summary .rc-heart{padding:6px 11px;color:#993812;font-weight:500;gap:4px;border-color:#efc6ac;font-size:13px}
.rc .rc-heart svg{width:17px;height:17px}.rc .rc-heart[aria-pressed=true]{background:#aa4227;color:#fff9ee;border-color:transparent}
.rc h2{font-size:clamp(21px,3.9cqw,31px);margin:9px 0 5px;line-height:1.4}
.rc p{color:#725d49;font-size:15px}
.rc .rc-open{margin-top:20px;background:#ae4327;border:0;border-radius:12px;color:#fff9f0;padding:10px 18px;min-height:43px}
.rc .rc-steps{padding:22px clamp(16px,4cqw,32px) 25px;border-top:1px dashed #dccdb7}
.rc .rc-portion{display:flex;align-items:center;justify-content:space-between;gap:7px;flex-wrap:wrap}.rc .rc-portion span{display:flex;align-items:center;gap:6px}.rc .rc-portion button{width:32px;height:32px;padding:0}
.rc .rc-ingredients{margin:10px 0 17px}
.rc ol{list-style:none;counter-reset:step;padding:0;margin:12px 0 0;display:grid;gap:12px}
.rc li{display:flex;align-items:flex-start;gap:10px;font-size:15px}
.rc li:before{counter-increment:step;content:counter(step);display:inline-grid;place-items:center;flex:none;font-weight:600;font-size:13px;border-radius:50%;background:#f3e8d3;color:#874128;width:24px;height:24px}
.rc [hidden]{display:none!important}
.rc footer{margin-top:17px}
.rc-empty{background:#fffaf2;padding:25px;border-radius:16px}
@container recipe (max-width:570px){.rc .rc-hero{display:block}.rc .rc-plate>svg{height:167px}.rc .rc-search{width:100%}.rc nav small{display:none}.rc nav{margin:11px 0}.rc .rc-open{margin-top:12px}.rc .rc-summary{padding:16px}}
</style>
<header>
  <span><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M5 21Q6 10 20 12Q34 10 35 21Q35 35 20 36Q5 35 5 21Z" fill="#d84f32"/><path d="M19 15L11 13L16 11L13 7L20 10L23 4L25 6L23 11L30 10L26 14L29 18L21 15L18 18Z" fill="#567a43"/><path d="M10 22Q10 18 14 17" fill="none" stroke="#ffb190" stroke-width="3" stroke-linecap="round"/></svg><h1>${th('web.setup.family_recipes')}</h1></span>
  <label class="rc-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg><input type="search" placeholder="${th('web.setup.search_dishes_or_ingredients')}" aria-label="${th('web.setup.search_dishes_or_ingredients')}" autocomplete="off"></label>
</header>
<nav aria-label="${th('web.setup.filter_by_ingredient')}"><button data-food="" aria-pressed="true">${th('web.setup.all')}</button><button data-food="tomato">${th('web.setup.tomato')}</button><button data-food="egg">${th('web.setup.egg')}</button><button data-food="rice">${th('web.setup.rice')}</button><button data-food="favorites" hidden>${th('web.setup.make_again')}</button><small aria-live="polite" class="rc-count">${th('web.setup.1_dish')}</small></nav>
<article>
 <div class="rc-hero">
  <div class="rc-plate">
   <svg viewBox="0 0 360 275" role="img" aria-label="${th('web.setup.rice_tomatoes_and_soft_eggs_in')}">
    <defs>
     <radialGradient id="rc-r"><stop offset="0" stop-color="#fffcf2"/><stop offset=".9" stop-color="#fffaf0"/><stop offset="1" stop-color="#f3e4c9"/></radialGradient>
     <linearGradient id="rc-b" y2="1" x2=".2"><stop stop-color="#fffdfa"/><stop offset="1" stop-color="#d8c3ae"/></linearGradient>
     <g id="rc-tomato"><path d="M-36 -6Q-7 -32 26 -8Q28 17 1 21Q-25 24 -36 -6Z" fill="#c94724"/><path d="M-34 -9Q-2 -30 28 -11Q18 9 -7 12Q-26 12 -34 -9Z" fill="#ff6a3e"/><path d="M-21 -8Q-5 -17 10 -10L-5 -1Z" fill="#ffb15f"/><path d="M-25 -8L-18 -4M11 -4L15 -8" stroke="#ffe3a4" stroke-width="3" stroke-linecap="round"/></g>
     <g id="rc-egg"><path d="M-28 -2Q-28 -18 -13 -13Q0 -23 9 -14Q25 -18 25 -4Q36 8 20 14Q6 23 -6 14Q-28 20 -28 -2" fill="#e09121"/><path d="M-30 -7Q-25 -18 -9 -15Q0 -24 14 -17Q31 -16 26 -2Q30 9 13 10Q4 17 -9 9Q-31 14 -30 -7" fill="#ffd057"/><path d="M-21 -8Q-16 -16 -8 -12Q4 -20 11 -11" stroke="#fff0a2" stroke-width="5" fill="none" stroke-linecap="round"/></g>
    </defs>
    <ellipse cx="190" cy="223" rx="118" ry="24" fill="#703d201b"/>
    <path d="M46 125Q59 226 177 235Q293 231 314 125" fill="url(#rc-b)"/>
    <path d="M55 150Q169 249 305 148" fill="none" stroke="#62857c" stroke-width="5"/>
    <ellipse cx="180" cy="122" rx="137" ry="86" fill="#fffff9"/>
    <ellipse cx="180" cy="122" rx="131" ry="80" fill="url(#rc-r)" stroke="#608478" stroke-width="2.5"/>
    <ellipse cx="180" cy="127" rx="117" ry="64" fill="#e7d5b9"/>
    <path d="M69 122Q75 89 95 94Q122 57 141 72Q163 55 190 69Q231 55 243 86Q288 77 291 119Q310 154 258 171Q223 196 200 182Q165 194 142 183Q112 190 99 166Q55 163 69 122" fill="#fffef2"/>
    <path d="M82 123Q81 93 107 91Q111 66 151 83Q183 50 218 77Q262 72 272 109Q301 141 245 155Q199 142 173 163Q147 180 125 152Q98 162 82 123" fill="#e8632b"/>
    <use href="#rc-tomato" transform="translate(127,97) rotate(18)"/><use href="#rc-egg" transform="translate(171,82) rotate(-15)"/><use href="#rc-tomato" transform="translate(215,86) rotate(-17)"/><use href="#rc-egg" transform="translate(244,102) rotate(19)"/><use href="#rc-egg" transform="translate(99,123) rotate(-18)"/><use href="#rc-tomato" transform="translate(145,134) rotate(23)"/><use href="#rc-egg" transform="translate(184,119) rotate(-14)"/><use href="#rc-tomato" transform="translate(232,133) rotate(-11)"/><use href="#rc-egg" transform="translate(194,151) rotate(8)"/>
    <path d="M114 106l9 -3M132 134l9 2M224 109l12 -6M198 132l6 3M162 97l10 5M167 157l4 -7M254 126l10 4M204 74l-6 5" stroke="#458050" stroke-width="6" stroke-linecap="round"/>
    <path d="M107 154l5 5M125 167l7 3M144 177l8 -3M210 173l8 -4M226 160l6 4M241 161l6 -3M82 142l6 3" stroke="#ebddc8" stroke-width="4" stroke-linecap="round"/>
   </svg>
  </div>
  <div class="rc-summary">
   <div class="rc-key">${th('web.setup.home_cooking_15_min')}<button type="button" hidden class="rc-heart" data-heart aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21 3.7 12C-1 6 7 0 12 6c5-6 13 0 8.3 6Z"/></svg><span>${th('web.setup.make_again')}</span></button></div>
   <h2>${th('web.setup.tomato_and_egg_rice_bowl')}</h2><p>${th('web.setup.cook_tomatoes_until_saucy_then_return')}<br>${th('web.setup.keep_some_sauce_for_the_rice')}</p>
   <button class="rc-open" type="button" aria-expanded="false">${th('web.setup.show_recipe')}</button>
  </div>
 </div>
 <div class="rc-steps" hidden>
  <div class="rc-portion"><strong>${th('web.setup.ingredients')}</strong><span><button aria-label="${th('web.setup.one_less_serving')}" data-delta="-1">−</button><b data-serves>${th('web.setup.serves_2')}</b><button aria-label="${th('web.setup.one_more_serving')}" data-delta="1">＋</button></span></div>
  <p class="rc-ingredients">${th('web.setup.2_tomatoes_3_eggs_2_bowls')}</p>
  <strong>${th('web.setup.directions')}</strong>
  <ol><li>${th('web.setup.dice_tomatoes_beat_eggs_with_a')}</li><li>${th('web.setup.heat_oil_gently_stir_the_eggs')}</li><li>${th('web.setup.cook_tomatoes_until_juicy_stir_eggs')}</li></ol>
 </div>
</article>
<div class="rc-empty" hidden><p>${th('web.setup.no_dish_found_try_egg_or')}</p></div>
<footer><small>${th('web.setup.from_the_food_group_saturday_dinner')}</small><small class="rc-saved" aria-live="polite">${th('web.setup.saved')}</small></footer>
</section>`;
