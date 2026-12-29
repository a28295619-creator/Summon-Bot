export const story = `<div class="learn-dock">
  <header class="learn-top">
    <div class="learn-label"><span class="learn-badge">示例 · 不会发送</span></div>
    <nav class="learn-tabs" aria-label="使用指南章节">
      <button type="button" data-part="0">接入 AI</button>
      <button type="button" data-part="1">周末赏樱</button>
      <button type="button" data-part="2">游戏关卡</button>
      <button type="button" data-part="3">晚餐食谱</button>
    </nav>
    <div class="learn-actions">
      <button type="button" class="learn-resume" data-act="resume" hidden>继续</button>
      <button type="button" class="learn-exit" data-act="exit" aria-keyshortcuts="Escape" title="回到主群 (Esc)">回到主群</button>
    </div>
  </header>
  <section class="learn-setup" aria-label="接入 AI">
    <section class="we-deck" data-intro="roles" aria-label="认识 Summon" aria-live="polite"></section>
    <section class="story-connect" data-intro="connect" hidden>
      <div class="story-choices">
        <div class="story-advice">
          <span>第 1 步 · 主模型</span><h2>你平时用什么账号？</h2>
          <p class="story-advice-text">有 Codex、Grok 订阅，可以用账号登录。用模型 API 时，请准备服务商提供的密钥，费用按服务商方案计算。</p>
          <p>连接检测会向所选服务发送测试请求，可能消耗额度。使用云模型时，处理问题所需的内容会发送给该服务。</p>
          <details><summary>只有 AGY 或 CC 怎么办？</summary><p>Claude Code 和 AGY 的订阅登录可以留给工作引擎。若账号另有 API 额度，可以用单独的密钥接入聊天。也可以先跳过，看看示例。</p></details>
          <button type="button" class="story-link-btn" data-act="remote">跳过模型，先体验示例 →</button>
          <button type="button" class="story-link-btn" data-act="roles">← 再看一次分工</button>
        </div>
        <div class="story-provider"></div>
      </div>
    </section>
    <section class="story-ready" data-intro="ready" hidden>
      <div class="story-wrap">
        <div class="story-intro"><div class="story-salute"><span class="story-check">✓</span>主模型已接入</div>
          <h1>现在能聊天了</h1><p>内置的 Summon 已在主群等你，无需自己创建 Bot。</p>
        </div>
        <div class="story-route-box" data-connection></div>
        <div class="story-engine-title">第 2 步 · 本机工作引擎 <span>可跳过</span>
          <button type="button" class="story-link-btn" data-ob-action="refresh-engines">重新检测</button>
        </div>
        <div data-ob-engines aria-live="polite"></div>
        <p class="story-sub">没有工作引擎也能聊天，随时可以在「设置 → 模型与引擎」里添加。接下来的游戏示例由两位队友演示并行工作，不会启动本机工具。</p>
        <details class="story-checklist"><summary>如果我的工作引擎还没准备好呢？</summary>
         <div><b>没有找到</b><span>在运行 Summon 的电脑上安装对应工具，再重新检测。</span></div>
         <div><b>需要登录</b><span>先完成该工具自己的登录，再回来查看状态。不要把密钥发进群。</span></div>
         <div><b>只能用一个</b><span>先用可用的引擎。另一个如在等待额度，进度里会显示真实状态。游戏示例会演示两者都就绪的情况。</span></div>
        </details>
        <div class="story-bottom"><button type="button" class="story-link-btn" data-act="switch">← 更换主模型</button><button type="button" class="story-primary" data-act="remote">了解跨设备使用 <span>→</span></button></div>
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
        <h1 id="remote-title">换台设备，接着做刚才的事</h1>
        <p>这台电脑保持在线，出门后就能用手机或另一台电脑的轻量客户端，接着聊、改要求、看进度。工作仍在这里运行。</p>
        <p class="we-note">你可以自建账号与同步服务，也可以申请免费使用作者的服务器。<button class="story-link-btn we-site" type="button" data-act="website">访问官网 ↗</button></p>
        <p class="we-note" data-login-later>本机使用无需登录。以后想在其他设备上接着用，点左下角的头像登录 Summon 账号就好。</p>
      </div>
      <div class="we-slide-actions">
        <button type="button" class="story-link-btn" data-act="setup-back">← 返回配置</button>
        <button type="button" class="story-primary" data-part="1" data-practice>先在本机体验 →</button>
      </div>
      <p class="we-signed-in" role="status" hidden>已登录 Summon 账号</p>
    </section>
  </section>
  <section class="story-cut" hidden aria-label="示例时间过渡">
    <button type="button" class="story-cut-skip" data-act="skip-time" aria-label="跳过时间过渡">
      <span class="we-night-art" aria-hidden="true"></span>
      <span class="story-interval" role="status" aria-live="polite">
        <span class="story-time-from"></span>
        <strong class="story-elapsed"></strong>
        <span class="story-time-at"></span>
        <span class="story-where"></span>
      </span>
      <span class="story-skip-label">点击跳过</span>
    </button>
  </section>
  <section class="we-ending" hidden role="region" aria-label="使用指南已完成">
    <div class="we-night-art" aria-hidden="true"></div>
    <div class="we-final-copy">
       <span class="we-last-mark"></span>
       <h1>都搞定了，敬请享受。</h1>
       <p>回到主群，直接告诉 Summon 你想做什么。</p>
       <button type="button" data-act="exit" class="we-back-home">回到主群 <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button>
    </div>
  </section>
  <div class="learn-pointer" hidden aria-hidden="true"><svg width="100%" height="100%"><path></path><circle r="5.5"></circle></svg></div>
  <section class="learn-hint" aria-live="polite" aria-label="当前指引" hidden></section>
</div>`;

export const recipe = `<section class="rc" aria-label="我家菜谱">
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
  <span><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M5 21Q6 10 20 12Q34 10 35 21Q35 35 20 36Q5 35 5 21Z" fill="#d84f32"/><path d="M19 15L11 13L16 11L13 7L20 10L23 4L25 6L23 11L30 10L26 14L29 18L21 15L18 18Z" fill="#567a43"/><path d="M10 22Q10 18 14 17" fill="none" stroke="#ffb190" stroke-width="3" stroke-linecap="round"/></svg><h1>我家菜谱</h1></span>
  <label class="rc-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg><input type="search" placeholder="搜菜名或食材" aria-label="搜菜名或食材" autocomplete="off"></label>
</header>
<nav aria-label="按食材筛选"><button data-food="" aria-pressed="true">全部</button><button data-food="番茄">番茄</button><button data-food="鸡蛋">鸡蛋</button><button data-food="米饭">米饭</button><button data-food="收藏" hidden>还想吃</button><small aria-live="polite" class="rc-count">共 1 道</small></nav>
<article>
 <div class="rc-hero">
  <div class="rc-plate">
   <svg viewBox="0 0 360 275" role="img" aria-label="白瓷碗里盛着热米饭、番茄和滑蛋，撒了几粒葱花">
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
   <div class="rc-key">家常菜 · 15 分钟<button type="button" hidden class="rc-heart" data-heart aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21 3.7 12C-1 6 7 0 12 6c5-6 13 0 8.3 6Z"/></svg><span>还想吃</span></button></div>
   <h2>番茄滑蛋盖饭</h2><p>番茄炒出浓汁，滑蛋最后回锅。<br>留一点汤汁拌米饭。</p>
   <button class="rc-open" type="button" aria-expanded="false">展开做法　↓</button>
  </div>
 </div>
 <div class="rc-steps" hidden>
  <div class="rc-portion"><strong>准备食材</strong><span><button aria-label="减少一份" data-delta="-1">−</button><b data-serves>2 人份</b><button aria-label="增加一份" data-delta="1">＋</button></span></div>
  <p class="rc-ingredients">番茄 2 个 · 鸡蛋 3 个 · 米饭 2 碗</p>
  <strong>做法</strong>
  <ol><li>番茄切小块，鸡蛋打散，加少许盐。</li><li>锅热后倒油，蛋液下锅，轻推至刚凝固，盛出备用。</li><li>把番茄炒出汁，倒回鸡蛋翻匀，炒熟后浇在热米饭上。</li></ol>
 </div>
</article>
<div class="rc-empty" hidden><p>没找到这道菜。试试“鸡蛋”，或点「全部」。</p></div>
<footer><small>来自吃饭群 · 周六晚餐</small><small class="rc-saved" aria-live="polite">已记录</small></footer>
</section>`;
