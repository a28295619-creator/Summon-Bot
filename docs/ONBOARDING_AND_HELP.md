[English](ONBOARDING_AND_HELP.md) | [简体中文](ONBOARDING_AND_HELP.zh-CN.md)

# First use and in-chat help for Summon Bot

**Desktop preview** based on 0.9.54 (357). The isolated branch includes the [full-window guide](../web/frontend/onboarding.js), [live model setup](../web/frontend/onboarding/connection.js) and [three practice chapters](../web/frontend/onboarding/guide.js). Reopen it from the actual hub or Settings. Submitting a connection contacts the selected service. Practice messages stay in the guide. Leaving before a model is configured keeps setup available on the next launch.

This document retains the broader design. [Current behavior and implementation areas](#baseline) records the starting point. Mobile changes, expanded in-chat help and progress across devices remain proposals. The local preview has not been published.

**Introduce Summon first.** Meet the Bots, learn how they remember past conversations and see work engines run in parallel. Connect the main model, check optional tools and learn how to continue from another device. Three examples follow one weekend.

**A window-wide guide.** Start with “Meet a Bot”, meet the chat model and work engines, then connect AI in the same window. Chapter navigation appears during practice, with Weekend blossoms, Game design and Dinner recipes available in any order. Real work stays in the background. Back to Summon and Esc lead to the same room.

| Review question | Sections |
| --- | --- |
| What happens on first launch? | [One complete experience](#story) · [Installation and connection](#setup) · [Window-wide guide and prompts](#panel) · [Main room welcome](#hub) |
| What will people need explained? | [Terminology and sample answers](#concepts) · [Questions in rooms and settings](#ask) |
| How do personalization and return visits work? | [Consent and import](#consent) · [Mobile, existing users and devices](#return) |
| How will answers stay accurate? | [Product guide](#manual) · [Live evidence](#evidence) · [State and interfaces](#contract) |
| How do we build it? | [Current behavior and implementation areas](#baseline) · [Delivery and acceptance](#delivery) |

<a id="story"></a>

## 1. A first weekend

People who use AGY or Claude Code want to know which sign-ins they can reuse. Eight slides start with a group conversation. The lead Bot and the default user avatar share the Summon Blue cloud (`#68BBEB`) on the welcome page, in the demo and in live rooms. Teammates keep their individual colors. Custom avatars take priority before and after sign-in. The user avatar fits inside the account ring. The wordmark itself can still change shape.

| Moment | What the user wants | What appears | What to explain now |
| --- | --- | --- | --- |
| First launch | “Why choose a main model if I have AGY and CC?” | Meet the team, learn how chat is connected, then see two tools divide the work | Explain conversation continuity before account access |
| Setup | “Which one do I connect first?” | Connect the main model, review local engines and learn about remote access | Start locally and sign in later |
| Friday evening | “Where should I go this weekend?” | Suggest lakeside blossoms and brunch, offer a rainy-day alternative and adjust the route for the user’s parents | Start in the main room without creating a room or Bot |
| A plan develops | “Where did our route go?” | A marker in Summon points to Weekend blossoms. The new entry contains the route and earlier preferences | Introduce a focus conversation here |
| Saturday, 08:00 | “There’s the reminder I requested.” | Set the reminder in the focused topic and receive it in Summon | Scheduling, delivery and acknowledgement are separate |
| Saturday afternoon | “Help me design a Lava Castle level.” | Summon suggests a mechanic before requesting permission to read the folder. The team works in parallel while the user adds requirements | A major task can start in its own room with familiar teammates |
| Dinner | “I want to keep the dishes I liked together.” | Summon creates Dinner from the main room. After trying a suggested dish, the user saves it and gets an offer to build a panel | Saving a recipe and making a canvas are separate choices |
| Next meal | “Can I favorite this dish?” | Search for eggs, scale servings, view steps and ask for favorites. A brief home view tip leads to Finish guide | Edit a canvas and find the main room |
| Completion | “How do I start?” | Summon appears against a starry dark background with “You’re all set. Enjoy!” | Select Back to Summon to start in the real main room |

All three stories share a sample history. Project work keeps the blossom trip out of its active tasks. Dinner notes stay with dinner. Jumping directly to a chapter loads its sample state and briefly explains the preceding event. Replaying, jumping or exiting creates no real objects. People with work in mind can head straight to the main room.

**Three independent outcomes.** A working connection means that chat can start. A useful first answer gives the user a reason to continue. Permission to read a project means the user has chosen to share specific material. Record each fact independently. None establishes either of the others. There is no course to complete before using the product.

<a id="setup"></a>

## 2. Installation and connection

### From download to launch

1. **Choose a device.** The download entry distinguishes “Run Summon on this computer” from “Connect to a computer that already runs Summon”. Offer the Windows x64 EXE and Apple Silicon Mac DMG for the former. Explain the requirements for phones, remote web and Lite for the latter. See [client releases and updates](CLIENT_RELEASES.md).
2. **Open the app after installation.** On Windows, complete the installer and launch Summon Bot. On Mac, place it in Applications and open it. The full desktop app starts the computer's runtime. Normal use needs no port, token, command line or separately installed development environment.
3. **Recognize previous work.** Read this host's state before showing account choices. Return to existing work on a configured host. On startup failure, identify the stage, a readable reason, a retry and local troubleshooting. An unreadable state is insufficient evidence of a new installation. Preserve personal data throughout recovery.

```mermaid
flowchart TD
  A["Open Summon Bot"] --> B{"Which device?"}
  B -->|Local desktop| C{"Main conversation connection?"}
  B -->|Remote or mobile| D["Sign in to the relay and choose an online computer"]
  C -->|First visit| E["Welcome → Bots → Main model and context → Subscriptions and API → Chat and work → Token usage → Engines → Recap"]
  C -->|Configured| F["Return to previous work"]
  C -->|Needs repair| R["Keep data and repair connection"]
  E -->|Leave at any time| M["Read history and write drafts in Summon"]
  M -->|Open guide| E
  Q -->|Skip model| S["Continue across devices"]
  S -->|Start locally| P["Weekend blossoms → Game design → Dinner recipes"]
  S -->|Back to setup| Q
  P -->|Back to Summon| M
  P -->|Connect AI| Q
  E -->|Connect a main model| Q["Trusted setup · choose account or model API"]
  Q --> G{"Chat connection and main conversation checks passed?"}
  G -->|No| H["Explain the issue, retry or switch"]
  H --> Q
  G -->|Yes| I["Ready to chat · optional engine status"]
  I -->|Next| S
  I -->|Start now| M
  R --> F
  D -->|Host ready| F
  D -->|Offline or unconfigured| J["Read local connection help or choose again"]
  I --> K["Ask a real question, try an example or read help"]
  F --> K
  K --> L["Continue asking in the current room"]
```

### 2.1 Explain roles before asking for an account

On first launch and when reopening the guide from Summon or Settings, the desktop app plays the full-screen unboxing. The lid opens, the logo jumps out and a halo spreads across the display before fading into the workspace. Replaying preserves the window position and size. Connect AI in the main room goes straight to setup. Reduced motion keeps the box opening, logo and fade with less movement.

**Eight opening slides.** Each page explains one idea and waits for input. Center “Meet a Bot” under the welcome. Keep a single Back to Summon action at the top right and support Esc. Use buttons or arrow keys to advance. Previous appears from slide two.

| Page | Heading and point | Visual | Next |
| --- | --- | --- | --- |
| 01 | **Hi, I’m Summon.** Start working with an AI team with a single message. | The larger wordmark character scales with the halo and greets the user while three upright messages orbit the avatar | Meet a Bot |
| 02 | **How does a trip planner get to know you?** A Bot relies on internal conversations with distinct roles. | Follow the same planner through fast read, the main conversation, research and reflection, ending with feedback from the trip. Select a step to examine it or fast read to replay | What does the main model do? |
| 03 | **How does the main model understand “like last time”?** Explain context, compression and access to the full record. | Remember a flat route on the blossom trip and recommend one at the botanical garden | Which subscriptions work? |
| 04 | **Why connect a main model if I have Claude Code?** Explain who controls the context and requests. | Supported Codex or Grok subscriptions and model APIs can power chat. CC and AGY sign-ins let the tools do work. Separate API credits need a key | Why separate work and chat? |
| 05 | **Keep talking while the level changes.** Fast conversation can continue alongside deeper work. | Two tools check jump distances and saves while the user changes the respawn requirement | Do more conversations use more tokens? |
| 06 | **Are separate conversations worth it?** Explain short contexts, cache reuse and low reasoning effort for simple checks. | Compare two fast reads. Highlight the shared prefix and the new respawn request. Show historical input cache hits for fast read and all purposes | How do engines share the work? |
| 07 | **The engines share the work. You make the call.** Explain dispatch, concurrency and ACP support. | Behind the game, two columns of work conversations scroll in opposite directions. Choose one star or three to change when the gate opens on replay | What should I configure? |
| 08 | **Start with the main model. Add engines later.** Recap the connection steps. | Switch between guidance for Codex or Grok, an API key or only CC or AGY. Switching leaves settings unchanged | Connect the main model |

The [historical sample from one machine](REAL_WORLD_CASES.md) covers 4,118 successful calls with complete cache reports. The introduction rounds input token cache hit rates to whole percentages. Costs and usage depend on the model, pricing and task. The engine example illustrates 108 work conversations across nine levels with twelve tasks each. The choice changes only this animation. It never starts an engine or edits a project.

Use actual local detection. Codex, Claude Code and Antigravity are examples of work engines. Additional tools such as WorkBuddy need compatible interfaces and adapters. Check tool and API allowances separately without promising extra credits.

**Demonstrate the roles through action.** When the user says “Don’t make me restart after falling in lava. Let me keep my stars,” the main conversation passes the new request to the two teammates designing the level. The user keeps the same composer throughout. The main conversation can also recommend places, answer follow-ups and use room tools directly. A member can use different engines for different jobs.

| Question | Chat | Work |
| --- | --- | --- |
| Who calls the model? | Summon’s Pi runtime uses the chat connection selected for the main conversation | In this example AGY and Claude Code each use their own login |
| What does it receive? | Relevant room history, the new message, available tools and their results | The task, workspace, scope and updates supplied by the main conversation |
| Where does the result go? | The responsible Bot continues in the original conversation | Progress and findings go back to the delegating member for a summary in the original room |

Explain who calls the model. An interactive tool login does not supply Summon with reusable model credentials. Avoid conclusions about a model’s ability to chat. Consult the current connection catalog and eligibility checks for account availability.

**How to choose**

| What the user has | Main model | Work engines |
| --- | --- | --- |
| Antigravity (AGY) or Claude Code (CC) sign-in | Direct chat reuse of these subscriptions is unavailable. Keep the local demo and exit available | Use each tool when installed, enabled, authorized and within allowance |
| Codex or Grok subscription | Select the corresponding chat sign-in. Check the connection and specific model | Check local installation, enablement, login and allowance separately |
| Compatible model API, including a separately configured Anthropic API | Configure the service, model and credential. Verify eligibility. Claude Code sign-in does not supply an API key | API availability alone cannot establish tool readiness |
| One chat connection | Start if it qualifies for the main conversation | Everyday chat requires no separate engine. Set up tools as project work calls for them |

**Connection sequence**

1. Choose a sign-in method and model. Show the existing effective model before changing anything. On the configuration page “main model” means the model used for the main conversation. Explain connections, models, conversations and purpose-specific overrides on demand.
2. Report authorization, connectivity, eligibility and activation separately. Check image support in addition to text access for the main conversation. Offer a retry for an inconclusive result. Show success only for a usable connection.
3. Show available engines on the same page. Distinguish discovery, installation needed, login required, disabled, ready, allowance unavailable and unknown. Offer relevant installation guidance, sign-in, enablement and recheck actions. Return to the same step. No automatic installation or authorization.
4. Continue to the cross-device introduction. Engines and sign-in can wait. All three examples remain available without a model.

**Cross-device access.** Keep the computer online to continue chatting, change requirements and check progress from a phone or the lightweight client on another computer. Files and work stay on the original machine. Users can [host accounts and sync](../relay/README.en.md) or request free access from the maintainer. Visit website opens the [Summon homepage](https://summon.jiayan.ink/?lang=zh). Start locally is the primary action. A note explains how to sign in later from the lower-left avatar. This page has no login form.

All connections in the prototype are examples. A real setup reads the installed catalog and check results. See [connection types and activation](../capabilities/models/connection-settings.mjs), [vision eligibility](../capabilities/models/vision.mjs), [local engine catalog](../capabilities/engines/service.mjs) and [chat and engine support](AGENT_CONNECTION_SUPPORT.md). This describes Summon's current integration. Avoid speculating about provider policy or general model limitations.

- **Existing subscription.** Offer reuse only when a reusable login was detected. Where several are present, show names and masked identities. Explain which account will be used and what allowance requests may consume. An installed tool directory alone says nothing about sign-in.
- **New sign-in.** Show the service, device authorization steps, status and a cancel action. Cancel returns to the previous choice. A late response cannot override a newer selection. Relay authentication connects devices and is separate from model access.
- **API and local models.** Show provider, protected key field and default model. Expose custom endpoint, protocol and keyless local service options where applicable. Keep secrets out of chat, samples, drafts, help context and error details.
- **Before connection.** “See how to choose” explains subscriptions, metered usage, eligibility and where data goes. “Preview an example” plays out section 1 with the label “Example only. Nothing will be sent.” Both ship with the client and work offline. Make clear that a model is still needed for real replies.
- **Primary action.** Before submission explain that the check contacts the selected service and may consume credits. Cloud services receive the information needed to process a request. After success show tool availability and let the user choose a destination.

Once connected, the platform prepares the built-in Summon identity, room and model assignments. Users can skip configuring Fast read, Main conversation, Independent Pi and work engines. Preserve explicit model choices, overrides and spending preferences.

### 2.2 Paths out of errors

| Structured result | Feedback | Actions |
| --- | --- | --- |
| No reusable login | “We couldn't find an account ready to use on this computer.” | Sign in, use an API or check again |
| Authorization canceled, expired or invalid | “Authorization didn't finish. Your conversations are safe.” | Reauthorize or switch accounts |
| Unreachable address, offline or timeout | “We can't reach the service. Check the connection and service address.” | Retain non-sensitive entries, retry, edit address or read local help |
| Allowance depleted or rate limited | Distinguish balance, rate limits and unknown errors using the service response | Show a retry time if supplied. Let the user choose another connection. Never silently switch paid accounts |
| Text works but the model is ineligible for main chat | Only for confirmed lack of support, “This model can respond to text but doesn't support the image input required for the main conversation.” | Choose another model on the connection, retain it for supported uses or switch connections |
| Inconclusive check | “We couldn't confirm whether this model can handle the main conversation.” | Retry or follow the actual selection result. Keep a timeout distinct from unsupported |
| Saved but activation failed or the response was lost | “Configuration saved. Checking whether it's active.” | Read server state, reuse the saved entry and avoid duplicate authorization |
| Chat ready, no external engine | “You can chat now. I can check tools when you need to work on a project.” | Go straight to Summon or continue in the Guide |

On a previously used host, preserve history, previous room, drafts and settings when a connection is lost. Offer “Repair connection”, keep local help available and mark actions that cannot currently be sent. Resume in place without replaying the welcome or importing history again.

<a id="panel"></a>

### 2.3 One interface across the window

Switch the root view in the same window. Keep the system title bar, current dimensions, zoom, theme and text size. The guide fills the client area without entering operating system full-screen mode. Remove the real room list, conversation and canvas from the visible layout, tab order and accessibility tree. Let work in progress continue.

**Layout.** Show one page at a time and introduce the chapter bar when practice begins. Connect AI first explains roles, then shows trusted setup in the same space. All three stories reuse the current release's paper avatars, sidebar, conversation cards, headers, messages, composer, details, progress and canvas controls. The desktop view uses normal client dimensions, with one sample sidebar.

```text
Sample · No messages sent     Connect AI    Weekend blossoms    Game design    Dinner    Back to Summon
────────────────────────────────────────────────────────────────────────────────────────────
Summon             │                     Summon
                   │
Focus              │       Moved to Weekend blossoms ›
 Weekend blossoms ─┼─┐
                   │ └ Where did our route go?
                   │   The related messages are together here.
                   │                         [Open Weekend blossoms →]
Rooms              │
Profile and quota  │   ＋  Ask a question…                                        ↑
```

This is midway through the second chapter. Summon is the only selectable conversation before the first sample message. Entries appear as the story creates them.

**Host exit controls.** “Back to Summon”, Esc and mobile system Back all invoke `go_hub`. Exit remains available during setup, with menus open, while practicing, during authorization, offline, before the page loads and after a load error. It requires no completion, save acknowledgement or reason. The host must identify and display the main room independently of loading the page. An external sign-in window handles its own keys while focused. Returning to Summon makes the exit available immediately.

| User action | Product behavior |
| --- | --- |
| Back to Summon | Leave the guide and select the real main room. Restore its own messages, scroll anchor, draft, attachments and canvas layout. Reading, drafting and opening setup remain possible without a model. Never send on exit |
| Select, shelve, send or inspect quota inside a sample | Update the sample only. Even the Summon row selects the sample main room. The host exit has its own location and label |
| Open the guide from Summon or Settings | Play the intro and open the welcome page. Exit to the main room with its draft intact |
| Leave during authorization | Clear unsubmitted sensitive fields and cancel operations that support cancellation. Respect the server's result for saves already submitted. Ignore obsolete callbacks for focus and navigation |
| Reopen | Open the guide from the main room or Settings. A connected model remains available |

On mobile, retain the native header and system Back. Use the remaining space for the page. Switch between the list and conversation using the client's own layout. Move the cue to the screen containing the target. Ship device instructions for users who have yet to connect a computer.

### 2.4 Show where to look, what to do and what changed

**Provide a usable sentence and wait for the person to act.** Start on a stationary first step. Point to one sample control with a short line and one prompt. Use the heading to explain the purpose, the body to say where to click or what to ask, and the button to name the action. Activating the target or the prompt button produces the same result. Move the cue to the result and wait again. Steps wait for input. A transition triggered by the user covers just one time change and settles on the next step.

- **Placement.** Resolve stable control identifiers against the current layout. Prefer empty chat space. Keep targets, entered text, recent answers, menus and exit controls visible. Scroll only the sample list to reveal a target. Recompute placement on resize. Dock the hint at an edge if space is scarce. If the control is unavailable, show the current path and allow skipping.
- **Interaction.** During ordinary instructions, keep the window undimmed and focus free. Users can dismiss a hint, explore freely and select “Continue guide”. Provide Back, chapter jumps, Start over and a permanent exit. Name the action and target for screen readers. Reading, switching windows and leaving never start the next task.
- **Motion.** Use a local outline and pointer to identify controls. Keep a Sample label visible. Guidance creates no history or usage. The black transitions below belong only to the sample WebView. They never cover live chat, configuration, authorization or actual progress.

**Give each exchange a natural pace.** All sample sends follow this sequence, including in-room questions, confirming project scope and accepting or declining a canvas. The Send button, Enter and the cue action use the same flow. Menus, navigation and history respond immediately.

| Time from sending | What appears in the conversation |
| --- | --- |
| Immediately | Clear the submitted example draft and show the user’s message first. Hide the cue. Keep the sidebar, the next draft and result cards from revealing the answer early |
| About 1 second | Show an acknowledgement with a check, avatar and name on that message. This confirms receipt alone. Room creation, scheduling or saving have separate outcomes |
| About 1.26 seconds | Use the same animated working avatar as live chat, with a short activity label such as “Checking the workspace”. Keep the area around the avatar clear |
| About 2.6 to 3.9 seconds | Replace the waiting indicator with the answer and corresponding interface changes. Wait about half a second before showing the next draft and cue, then wait for the user |

Each sample event specifies its timing. “Skip wait” reveals the reply immediately. Repeated sends cannot duplicate receipts. Exit, chapter selection or going back cancels pending animation and prevents late replies from appearing elsewhere. Reduced motion keeps the acknowledgement, progress ring and reply sequence with short fades. Supply a sample receipt if the saved view lacks one. Real conversations use [actual acknowledgements](../web/frontend/app/timeline.js), activity and reply events. The guide adds no delay to real chat and timers never establish actual receipt or completion.

**Illustrate the passage of time.** Fade the sample to a dark background with warm light, stars, fine orbital lines and an illustration for the new scene. Bring in the image, departure time, elapsed interval, destination time and cue in sequence. Fade in for about 300 ms, hold for 1.85 seconds and fade out for about 350 ms. Swap scenes under full cover. The intervals belong to story time and are independent of loading.

| Trigger | Interval | Illustration and motion | Destination |
| --- | --- | --- | --- |
| Friday 18:00, return after scheduling a reminder | 14 hours later | Sunrise, petals falling on a lake and shimmering water | Saturday 08:00, departure reminder in the main room |
| Saturday 08:00, acknowledge | 6 hours later | A floating gamepad with a pulsing heart | Saturday 14:00, back home to open the game project |
| Saturday 14:04, add a respawn request and view the sketch | 6 minutes later | Three stars light up over Lava Castle, light shines through the gate | Saturday 14:10, both reports and the level sketch |
| Saturday 14:10, finish exploring the project | 4 hours later | A tomato and eggs on a cutting board, a moving knife | Saturday 18:10, plan dinner in the main room |
| Saturday 18:13, select “Time to eat” | 30 minutes later | Steam rises from the tomato and egg rice bowl | Saturday 18:43, decide whether to save the recipe |

Click the black surface or press Space, Enter or Right to skip to the destination once. The transition shows only the scene and a skip hint. Esc still exits. Cancel pending updates and timers on exit. Back, chapter selection and resume go directly to a stable step. Reduced motion keeps all five illustrations, elapsed times and arrival times with shorter fades. Change the scene behind the fully opaque transition.

#### 2.4.1 Friday evening, a casual question becomes a plan

| Scene | What to say | Response and cue |
| --- | --- | --- |
| Only Summon is visible | “Where should I go this weekend?” | “I’d go to Lakeside Park on Saturday morning. See the cherry blossoms before the crowds arrive, then get pork wontons by the east gate. If it rains, try tea under the glass roof of the greenhouse next door.” |
| Follow up | “Which stretch has the blossoms? I’d like to take my parents and keep it easy.” | Recommend crossing the small bridge from the east gate and going as far as the bench by the lake for a view of the reflections. Avoid the uphill path to the west |
| Make a plan | “Saturday morning. A short walk and brunch on the way back.” | Summon separates Weekend blossoms and leaves a marker. Point to the marker or the new sidebar entry |
| Open the focus conversation | See preferences, route and time | Leave at eight, take a family photo, retrace the short path and have wontons at ten. Summon offers an eight o’clock reminder. Introduce the focus conversation here |
| Accept the reminder | “Yes, remind me at eight tomorrow to leave and bring water.” | Confirm time and details. Returning to Summon triggers the first fade to black |
| Saturday 08:00 | Receive the reminder in the main room | Bring water, enter through the east gate and turn around at the bench. Acknowledgement triggers the afternoon transition |

**Lead with a recommendation.** The setting is fictional. Give a concrete suggestion, a reason and a useful alternative, then adapt to what the person says. If the actual location is unknown, offer a half-day itinerary before asking for the departure city. Bloom dates, weather and opening hours need real evidence. Suggest the reminder, then schedule it once accepted.

Quick questions stay in Summon. Continued discussion or clear interest can turn a topic into a focus conversation, similar to a single thread in a development tool. Quiet topics are shelved automatically. Ask in Summon to find one or see it resurface when it becomes relevant. Work that needs several Bots can start in a dedicated room or grow from an existing thread.

**Automatic behavior.** The demo scripts several exchanges. Actual separation is a model decision based on meaning, existing topics and the need for follow-up. No turn count, keywords or message length trigger it. A `focus_handoff` marker links to the destination. Only related content moves. The user requests a reminder explicitly. Delivery happens when due. The sample clock never schedules a real job. Confirm a real schedule only on a creation receipt and track delivery separately.

#### 2.4.2 Saturday afternoon, design a level for a platform game

> “Take a look at my local platform game. Design a Lava Castle level where I jump over lava and collect three stars to open a gate. Start with the design and leave the code alone.”

1. **Propose a route in the main room.** Look up the registered `D:\Games\横版跳跃游戏` workspace and check for matching rooms. Summon suggests a practice jump followed by a moving platform. The confirmation card shows the directory, dedicated room, two Bots and read-only scope. Choose “Use this folder and start with a design” or “Leave it disconnected”. Declining allows discussion without file access.
2. **Create and hand off automatically.** Summon creates Game Level Design, attaches the project and conveys the objective, constraints and mechanics. No manual naming, staffing or repeated task request is needed. The attachment points to the original directory without copying code or importing conversation history.
3. **Meet the teammates.** The level designer uses AGY to check jump range. The gameplay programmer uses Claude Code to inspect stars, checkpoints and gates. When another room needs the same role, reuse a familiar Bot so preferences carry over while the work stays separate.
4. **Watch two jobs in progress.** Expand the progress indicator above the composer to see each teammate, engine, job and elapsed time. Team management staffs the room. Main conversations dispatch work. The user describes the objective.
5. **Change a requirement during work.** “Make it easier for beginners. After falling in lava, let players keep their stars and avoid starting over.” Summon asks the level designer to put a flag and takeoff space after the first gap and the gameplay programmer to keep collected stars. Both continue in the existing sessions.
6. **Show an animated plan.** Six minutes later both teammates report. The sample character can jump five tiles and the first gap is three. Collect a star on safe ground, reach the central checkpoint for the second, ride the moving platform, grab the last star and unlock the gate. A fall resumes at the latest checkpoint with all collected stars. This original animation illustrates the route. It does not run or edit a real project.
7. **Explain relevant controls.** Use the composer plus to attach a hand-drawn idea. The current chat connection determines whether to cover the lightning button. Adjust the step count accordingly.

**Teach acceleration only when available.** Show the lightning button and Chat switch when the current room reports `targets.chat.supported` and an accelerated tier under `chat_capabilities.tiers` is explicitly `supported`. Each work engine has its own setting. Recompute on a connection, model or room change. See [capability resolution](../capabilities/models/inference-speed.mjs) and [speed switches](../web/frontend/app/inference-speed.js).

- When supported, explain that lightning can speed up main model responses. Availability depends on the model and the connected API or imported subscription. Faster modes can use more quota or cost more. Promise no fixed speedup and leave the current setting unchanged.
- If unsupported, unknown, missing a model or unavailable, go straight from attachments to dinner. Remove the preview text and both steps from the progress total. Forward, Back and resume must bypass unavailable steps. The guide leaves real settings alone.
- In the offline sample Codex and the OpenAI API each have a supported tier. The DeepSeek example has no available acceleration and unknown samples also skip it. Use capability responses in production. Never infer availability from brand names.

**Describe actual results.** Reuse a matching room or promote an existing focus conversation in place. Ask which directory to use when matches are ambiguous and explain how to specify an unknown one. Treat creation, attachment, staffing and execution as distinct results. Resume any missed operations in the same room on partial success. Prefer an existing specialist. Obtain additional approval for changes to lasting roles, access or resources outside the agreed scope.

**Use evidence for concurrency.** Dispatch depends on authority, requested tools, allowance and capacity. Only display concurrency when runs overlap. Show waiting, login failures or a single ready engine accurately. Respect named tools. Separate progress, intermediate findings and completion. See [main room duties](../capabilities/bot-management/roles.mjs), [creation and handoff](../capabilities/platform/tool-execution.mjs), [team management](SUPERBOT.md), [room details](../web/frontend/app/room-details.js) and [task progress](../web/frontend/app/execution-drawer.js).

#### 2.4.3 Saturday evening, dinner becomes a personal panel

| User action | Summon and interface response |
| --- | --- |
| 18:10, back in Summon. “I want to keep dishes I liked together. Make a dinner room so I can find the recipes later.” | The direct request authorizes creation after a duplicate check. Open the new Dinner room. No code attachment or specialist team is needed |
| “What can I cook with tomatoes, eggs and leftover rice?” | At 18:13 suggest tomato and egg rice bowls. Two servings need two tomatoes, three eggs and two bowls of rice. Give the method. “Time to eat” advances half an hour |
| 18:43, “That was good! Save the recipe so I can make it again.” | Save ingredients, quantities, steps, source message and date. Confirm only after success. On failure offer retry or copying |
| Summon makes an offer | “Would you like a recipe panel? Next time, search for ‘egg’ instead of scrolling through chat.” Show both “Make a panel” and “Just keep the recipe” |
| Save only | Keep the recipe without creating a page or asking repeatedly. Answer subsequent queries from the room. The user can request a panel later |
| Accept | Build a custom room canvas from the saved content. When ready, point to Canvas at the upper right. If generation fails the recipe remains available and the page can be retried separately |
| Open Canvas | Search by title or ingredient, filter with chips, open the instructions and adjust servings. Offer clear filters on no results. Start with the one dish actually saved |
| Ask for a change in chat | “Add a Make again button and put favorites first.” Add a heart and a favorites filter to the same canvas. Let the user try saving, removing and filtering while retaining the recipe |
| Prepare to leave after trying favorites | A single tip above the canvas says “Want recipes first when opening this room? Set this canvas as home on this device under ⋯.” Keep only Finish guide as the tutorial action. Both favoriting and pinning are optional. Keep the menu closed |
| Select Finish guide | Summon’s avatar appears with soft light, stars and rays on black. Show “You’re all set. Enjoy!” and “Head back to the main room and tell Summon what you want to do.” Provide one Back to Summon action |
| Select Back to Summon or press Esc | Return to the host’s main room, preserve the existing draft and allow reopening. The finale waits for input. Early exit returns directly |

**Distinguish the destinations.** “Set this canvas as home on this device” affects only the default view for Dinner on this device. The guide briefly points out its location. Finishing or leaving uses `go_hub`. Completing the demo says nothing about actual authentication, saved configuration or project completion. Use static art and text for reduced motion.

**Scope.** The custom panel here is the Dinner room's Canvas. The global Panel entry in the profile menu is separate. A save request covers the record itself. A model can offer a page based on the need to retrieve information, existing pages and prior authority. Reuse an existing recipe page when possible. An explicit request to build one can proceed directly. Creating, editing and setting the canvas as home are distinct actions.

**Data and availability.** In production, save recipes in the room workspace and reference stable recipe identifiers from the canvas. Deduplicate retries. Keep favorites separate from the page template to preserve data through revisions. The conversation remains available if rendering fails. In the offline sample, search, servings, favorites and home selection affect only the example. See [room canvas](ROOM_CANVAS.md).

#### 2.4.4 Offer other topics on demand

Keep independent lessons on promoting a focus conversation, retrieving a shelved room, quoting, mentioning a member, pausing or stopping work, canvas split view, annotations, usage, settings and phone access. Open them when a user selects a control or asks a relevant question. Sample actions produce sample events. Free text never triggers a canned response. Real questions follow the message path in section 5.

### 2.5 Actions in the guide

- **Demo.** Start over resets sample state only. The demo reads no real accounts or rooms. It cannot send, create rooms, launch tasks, scan files, change settings or use model credits. Store chapter, step and content version per client and computer.
- **Real setup.** Connect AI starts with a local explanation. Selecting Connect a main model opens a trusted host-provided view in the same window. The offline prototype and stories say “Sample”. They have separate credential inputs and permissions. Users initiate real authorization.
- **Using the product.** “Try in Summon” transfers editable wording only, with no sample objects or permissions. “Ask Summon” references the topic and step and opens a separate draft as in section 5. Connected users can also navigate to the actual setting and decide what to change. Before connection, show the local short answer.

<a id="hub"></a>

## 3. From the guide to a first message in Summon

### 3.1 Ready for the first message

After the first model connection, send one ordinary message when leaving the guide. Use the final engine status. Skip the greeting if the room already has messages. Without a model, keep the draft and offer setup.

> Hi, I’m Summon. What can I help you with? Ask me to look something up, plan a weekend or work on a project. Just tell me here.

If no local engine is available, include directions to Settings → Models and engines in the same message. Use the normal chat delivery interface without waking a model, opening a scope picker or marking the message as awaiting a reply. Ask for permissions when a real task requires them. Keep prior conversations and choices.

Reinstallation preserves local records. Replace a single unanswered question in an otherwise empty main room only when the send record links it exclusively to the initial system greeting. Leave answered questions, permissions and messages of uncertain origin intact.

The following help topics are available on demand. Keep them out of the initial greeting.

| Entry | First action | If the user continues |
| --- | --- | --- |
| Try an example | Fill the sample composer with “Where should I go this weekend?” | Only “Try in Summon” transfers the wording to a real draft. Only Send creates a real message |
| Do I need to create a Bot? | Open a local answer, “Tell me your goal. Summon is already here.” | Offer “How is work divided?”, “How does a project room differ?” or an editable question |
| What can this computer do? | Show latest known tools, source and observation time | Check, sign in or ask about a tool as needed. Reading tool sessions needs its own scope |
| Pick up an existing project | Describe it, provide files or select a tool to list projects | Use the scope in section 6. Manual input works even when scanning is declined |
| Continue on my phone | Explain keeping the computer online, relay sign-in and host selection | Show connection status and offer the right settings. No automatic registration or pairing |
| Start on my own | Return to Summon and focus the composer | No message, model request or follow-up reminder |

**Exit and recovery.** Prioritize what the user has typed. If a draft exists, open the example separately, preserving text, attachments, reply target and task references. Close the welcome on server acceptance of the first real user message in the main room or explicit dismissal. Preserve drafts on cancellation, disconnection and failed sends. Help remains available in Settings.

### 3.2 Where the first task goes

Quick questions can finish in the main room. For an ongoing discussion or separate small job, Summon can move the relevant messages into a focus conversation and leave a link in place. Carry pending work over once. A user who wants a long project may start in a project room or promote the existing focus conversation. Reuse a suitable room where one exists.

Weekend blossoms retains the parents and brunch plans. Discussing the platform game in Summon keeps the trip out of the project's tasks. Resume shelved conversations through the room assistant. See [room types and shelving](ATTENTION_SURFACE.md).

### 3.3 When someone asks for a guided tour

Help offers three ways in. “Try a task” opens editable examples. “Understand this screen” explores rooms, members, models, tasks and usage in context. “Solve a problem” starts from connection, sign-in, messages, work or phone access. In chat, Summon can also teach through the user's actual goal. Each topic stands alone. Users can leave, continue or interrupt at any point.

| What to learn | Something to try | Takeaway |
| --- | --- | --- |
| Share material | “List actions and owners from the meeting notes I attached. Leave anything unspecified blank.” | How attachments travel with messages and how to ask for grounded answers |
| Discuss before committing | “I want to redesign the homepage. Show me two directions and wait for my choice before building.” | Separate ideas from execution authority. Continue in the same place when the user chooses the scope |
| Get another opinion | “Bring in someone familiar with mobile to critique this proposal.” | Summon can coordinate. Users can also mention an existing specialist without designing a team first |
| Change course | “Stop producing this item for now. Keep what's already finished.” | Where execution state lives and what remains after a confirmed stop |
| Pick up tomorrow | “What did we decide in yesterday's homepage review? What's still waiting for me?” | Resume in the original room or room assistant and distinguish decisions, suggestions and pending items |

Browsing shows illustrative results. “Try with my material” leads to a real conversation, with the destination and included material visible before sending. Give priority to the actual result. Continue teaching only if the user chooses to.

<a id="concepts"></a>

## 4. Explaining the terms people encounter

Answer “What do I do?” first. Explain the internal behavior as needed. Use consistent names across settings, usage, guide entries, chat answers and all three client implementations. Give each item a plain description. Keep technical keys in developer material and expandable details.

| User question | Term | Short answer |
| --- | --- | --- |
| Where do I talk? | Main room | Start something, ask quick questions and receive reminders and important updates |
| Can I keep a topic separate? | Focus conversation | Carry related messages out of the main room and come back at any time |
| Where do we work together over time? | Project room | Keep goals, materials, members, workspaces and deliveries together |
| Who is responsible? | Summon and specialist Bots | Summon can assemble and coordinate a team automatically. Members follow their responsibilities and choose engines by task |
| Which model understands my words? | Main model | The chat model actually selected for the main conversation. Select a connection and model separately from work engines |
| Who should see this message? | Fast read | Members assess relevance and whether the message should reach the conversation working on the issue |
| Who understands requests and replies? | Main conversation | Each Bot has one per room to understand context, make decisions, use tools and communicate |
| How can work continue while we chat? | Work conversations | Research, progress checks and staffing can proceed separately and report back |
| Who does the work? | Independent Pi and work engines | Pi can handle multi-step work independently. The main conversation can delegate directly to engines such as Codex |
| How do I know if work has stalled? | Task monitoring | Evaluate real activity and progress to decide whether follow-up is needed |
| Why do you remember things? | Background memory organization | Organize reusable information from existing records with its source and scope |
| What does the lightning bolt do? | Acceleration | Supported modes can speed up main model responses. The model, API or subscription determines availability, allowance and cost |

**Label changes.** Change the model section from “Chat roles” to “Model assignments” to avoid implying that the user is creating members. Use “Fast read”, “Main conversation” and “Independent Pi” in usage, removing sequence numbers and the ambiguous Chinese label “群主对话”. Keep the accounting keys `fast_read`, `conversation` and `pi_session`. Use “Focus conversation” across the sidebar, details and mobile apps. Preserve historical messages verbatim. The model interprets former names, abbreviations and informal language in context.

### 4.1 Sample answers

**“I have AGY and CC subscriptions. Can I choose them as the main model?”**

> Those subscriptions let each tool call its own model. I can ask a tool to investigate and get progress and results back. For chat I need to send each turn’s messages, history and tools directly to a model. I can’t currently make those requests using these tool sign-ins. Choose a supported Codex or Grok subscription or a model API. To use Claude for chat, connect the Anthropic API separately and check the model.

**“Is the level designer the same as AGY? Do I have to create a Bot first?”**

> The level designer is a Bot on your team. AGY is the tool they use to check jump distance today. The same teammate can work with you in another room, using whichever tool suits the task.

**“If I remove a teammate, can it come back on its own?”**

> Select the teammate and choose **Remove from room**. This affects only the current room. Their work in other rooms continues. If I want to invite them back, I’ll ask here first. They’ll rejoin once you confirm **Invite back**. You can also add them yourself by editing the room members. The Summon lead Bot always stays in the room.

**“What are Fast read and Main conversation? Which one do I talk to?”**

> Just type here. For example, when you say “Make it online”, Fast read helps identify whose work is affected. In the main conversation, the Bot handling that work checks the earlier discussion, decides what to change, updates any tools involved as needed and brings you the result.
>
> Both can share one suitable model. Start with the defaults. If Fast read later takes a large share of your allowance, consider assigning it a lower-cost model.

**“Is the main room the main conversation? Does my project room have one too?”**

> The main room is a place you open to chat. Each Bot has a main conversation in each room to understand the discussion, make decisions and reply. Your project room has them too. For the homepage review, just ask in the review room and I'll use that discussion.

**“Do three Bots mean three model subscriptions?”**

> Several members can share one connection or use different models. More participants can mean more requests and usage. Charges depend on your service and plan. Tell me what you're trying to do and we can bring in specialists as needed.

**“Why did one message lead to multiple calls? Is Fast read the speed switch?”**

> Several members may check whether your message concerns them. Someone may then work on it and reply. Usage counts the actual calls separately. Fast read helps decide where a message goes. The lightning switch changes inference speed. To say which calls your message caused, I'd need records linking them to it.

### 4.2 Follow-up questions

| Question | Useful answer |
| --- | --- |
| “My focus conversation disappeared. Is it gone?” | Check the visible shelving state, show how to resume from the room assistant and distinguish shelving, archiving and deletion |
| “I connected Codex. Why can't I edit a project?” | Check chat subscription, work engine availability, target workspace and write authority separately. Identify the missing step |
| “Why didn't this Bot respond?” | Inspect delivery, recipient, membership, in-flight work and available receipts. If the decision is unavailable, say so and show how to mention the member or reply to the message |
| “Will you work while I'm asleep?” | Check authority, stop state, unresolved dependencies, host availability and budget. Distinguish dispatched work from a new standing mandate |
| “Can you see another room?” | Explain authorized reference access under the same user, privacy and origins. Reading does not transfer another room's pending work or grant posting and write authority |
| “Can you forget the imported material?” | Locate imported copies, memory entries and sources. Explain how stopping future access differs from deleting existing records |
| “What's changed recently?” | Compare the selected computer and client versions. Cover shipped changes that apply and point to available controls |

<a id="ask"></a>

## 5. Questions in any room and Ask Summon

### 5.1 Questions typed in chat

1. Use the usual composer in the main room, focus conversations, project rooms and existing available direct chats. No special command, dedicated help group or mention is required. Reply to a message to ask “What does this mean?”
2. Keep the usual fast read and main conversation paths. AI interprets the user's words, references and situation to determine whether they want explanation, inspection, diagnosis, action or a combination. Code carries structured facts. Avoid keyword matching, length thresholds and a separate classifier call.
3. Give every answering member the same guide. Respect a direct mention. Otherwise the responsible member handles the question. Specialists can add material differences without repeating the same explanation. Local help remains available when there is no active member. Opening it adds nobody.
4. Start with the answer and one useful next step. Add an example, sources, limitations and a destination as appropriate. Publish through `send`. Keep consequences visible and make technical records expandable. Ordinary help creates no pending decision or nag.
5. A help question alone creates no project, new task goal, redispatch or automatic focus conversation. Answer “What's the main conversation?” in a busy project room while the existing work continues. An explicit request to investigate separately or start new work can proceed according to the new goal and existing authority.

### 5.2 Asking about a specific setting

Start with Model assignments, Usage, Work engines, Room details and members, Workspaces, Speed, and Relay and devices. Place an accessible question-mark button by each heading. Show a localized short explanation and “Ask Summon”. Open the editable question only when requested.

```text
Model assignments / Fast read                                   ?
Members check which work is affected. You can use the same model
as the main conversation.

  [How it works]  [My current model]  [Explain this usage]

  Send to    Homepage reviews · Current room                 Change
  ┌──────────────────────────────────────────────────────────────┐
  │ Can Fast read and Main conversation share a model?           │
  │ Is that how mine are configured now?                         │
  └──────────────────────────────────────────────────────────────┘
  Include   Model assignments › Fast read  ×       [Cancel] [Send]
```

- **Visible destination.** Prefer the source room when opening settings from a room. A global entry defaults to the selected computer's main room. Allow another writable room. For direct, private, archived or invalid sources, keep the original scope or ask the user to reselect. Never silently redirect to the main room.
- **Control over content.** The question draft is independent of regular chat. Include only the topic, surface, requesting client and permitted object. References are removable. Exclude unsaved forms, secrets, addresses, screenshots and other conversations. The short description is local. Show the destination before a real chat message is sent.
- **Return in place.** On wide layouts keep settings visible beside the exchange in the same room. On narrow screens use a page with a back action, preserving scroll and unsaved changes. “Open model assignments” can navigate only to a supported destination. If the target moves, access changes or the client lags, give a text path that respects access.
- **Applied versus edited.** Treat the setting seen on entry as a reference. Read effective state again for questions about current behavior. When edits are pending, state that the answer describes applied settings. Compare a proposed change only when the user explicitly shares a sanitized selection.
- **Protect active work.** A separate question draft inherits no selected task ID, attachments or mentions. Attach a call, task or member when the user specifically references it. If they rewrite the draft into a work request, their wording and actual authorization still apply.

### 5.3 Going from explanation to action

| User wording | Appropriate response |
| --- | --- |
| “Could I use something cheaper for Fast read?” | Explain trade-offs and currently available options. Leave settings unchanged |
| “Check whether my current setup makes sense.” | Inspect configuration, overrides, visible usage and capabilities. Identify what to retain or consider changing |
| “Use the model I selected for this Bot's Fast read. Leave its main conversation alone.” | Identify the Bot, saved model and scope. When authorized, use the settings workflow and read back the result |
| “Only change this room. Leave everything else alone.” | If only global settings or a shared Bot would change, explain that effect and preserve the current setting |
| “Also find out why the work engine won't sign in.” | Inspect available state. Delegate deeper investigation to Pi or a suitable engine if helpful. Explain the result and any user authorization still needed |

These are examples for semantic interpretation. Do not turn them into a matching table in code. Existing authorization continues within scope. Asking a question adds no authority.

<a id="consent"></a>

## 6. Personalization, projects and consent

“I design games and usually summarize review feedback” is enough background to tailor the current example. If onboarding offers to save that preference, show the proposed wording and its scope. The user can also describe only today's task and skip the profile.

| Choice | Access and changes | What the user should understand |
| --- | --- | --- |
| Inspect this computer | Detected tools, installation, enablement, sign-in and checks, with unknowns explicit | What is available and missing. No project or session content is read as a result |
| List projects | Index information needed for the selected tool. Explain possible access to names, locations, session titles and times | Candidates only. Allow cancellation. If discovery requires session content, explain and obtain that scope first or offer manual directory selection |
| Learn about selected projects | Read the selected sources, projects and sessions. List global rules separately, unchecked by default | Show sources, actual coverage and missing material. Answer from the reading without copying history to the knowledge base |
| Import searchable material | Once authorized, write the displayed scope to the specified knowledge location | Explain visibility, destination, successful and failed items and management. A request to learn about something does not authorize import |
| Create a room, add a specialist, save preferences | Show the room, duties, proposed content and scope individually | Allow a subset. Report actual changes and destinations. Preserve unselected items |

**Sample consent card**

> **Which projects should I learn about?**
>
> You selected Codex. For this step I'll read records from the projects you check. Relevant content may be sent to the model handling this request. I'll use it here. Normal chat and tool records follow the existing retention rules.
>
> □ Homepage reviews　□ Mobile redesign　□ Include this tool's global rules
>
> **Read selected projects** · **Describe manually** · **Skip reading**

An empty selection makes no scan request. Explain the consequences of importing, changing settings, writing long-term memory and forming a team separately. Use existing choice or confirmation cards where a decision is genuinely outstanding. Reuse explicit, valid authority that covers the operation. Use sign-in flows or a `secret` card for credentials. Never ask for plaintext in chat.

**Enforce the scope through execution.** Bind user, computer, operation, sources, project references, global rules choice and authorization revision. Check authority on the server for work sessions as well as main conversations. Stop unexecuted steps if the user revokes access, switches hosts, loses access to the target or supersedes the card. Retry only failed imports without duplicating successful items. Chat remains available if consent is declined. Revoking future access does not automatically delete imported copies, chat records or original files.

<a id="return"></a>

## 7. Existing users, mobile and multiple devices

| Entry | Default destination | How to learn again |
| --- | --- | --- |
| First use of full local desktop | Window-wide guide with a persistent return to Summon | Main room header and Settings → Help |
| Previously used host, upgrade or reinstall with retained data | Recent work | “Meet Summon again” and “What's changed” without repeating setup |
| Local web client | Follows the connected computer's state and existing access controls | Use the shared setup flow with local configuration rights. Otherwise offer relevant help |
| Remote web or Summon Bot Lite | Sign in to the relay and choose a work computer | Show that computer's status and guide. No host setup on the viewing device |
| iOS and Android | Use the same relay account, select an online computer and continue in the room | Native explanations, questions and return path. Local connection help when offline |

### 7.1 Continue on a phone

On the computer explain “This computer runs your tasks. Keep it online, sign in to the same relay account on your phone and select this computer.” Show its shareable display name and connection state. Offer Android package and iOS TestFlight destinations from current release configuration. If the phone cannot find it, distinguish signed out, account mismatch, offline, unpaired and unknown where evidence permits. For someone with no host yet, offer desktop installation instructions and a sample.

### 7.2 Someone wants another tour

- **Meet Summon again.** Revisit the welcome, example, model assignments or project setup. Start with a sample and require an explicit transition to a real message. Preserve rooms, members, connections, data and authorization.
- **What's changed.** Cover applicable changes between the last viewed release and the current release, with effects and destinations. When there is no baseline, label them “Current release highlights”. Avoid forced tours and repeated greetings.
- **“Show me how Summon works these days.”** Explain in the current room using what the person is doing. Start with room organization, choosing models or available capabilities and follow their questions.
- **Separate review and repair.** Help replaces “Preview onboarding” across entry points including desktop actions. Samples use bundled data, make no service calls and save no settings. Real changes start in “Manage model connections”.

Clients share the selected host's first-use state. Reading position, hint visibility and unsent drafts stay scoped to the client and computer. Switching computers releases temporary references to the previous one. Late results belong to the original computer and room.

<a id="manual"></a>

## 8. A product guide that ships with each release

### 8.1 Content location

Use the existing bundled capability directory. Add bilingual topics and `index.json` under `bundled-skills/settings/references/guide/`. Both the model and the interface use this product reference. Tool instructions stay in the settings skill. No support Bot or manual import of repository documentation is needed.

| Topic group | Initial coverage | Further reading |
| --- | --- | --- |
| `start` | Prerequisites, first steps and previewing an example | Connection page, built-in Summon and main room |
| `rooms`, `team` | Where to talk, retrieval and when to involve specialists | [Room organization](ATTENTION_SURFACE.md) · [Team roles](SUPERBOT.md) |
| `models` | Fast read, main and work conversations, Pi, monitoring and memory organization | [Model assignments](MODEL_CONNECTIONS.md) |
| `usage` | Multiple calls, caching, speed, allowance and billing evidence | [Speed and quota](INFERENCE_SPEED.md) |
| `engines`, `workspaces` | Connections versus engines, directories, attachments, results, delegation and stopping | [Connections and engines](AGENT_CONNECTION_SUPPORT.md) |
| `memory`, `privacy` | Project history, room records, cross-room lookup, cloud models, credentials and deletion | [Credentials and redaction](SECURITY_ARCHITECTURE.md) |
| `ongoing`, `canvas` | Reminders, background work, budgets, pausing mandates and room canvas | [Initiative](PROACTIVE_ASSISTANCE.md) · [Room canvas](ROOM_CANVAS.md) |
| `devices`, `trouble` | Phone pairing, failed connections, engine sign-in, stalled work and diagnosis | [Clients](CLIENT_ARCHITECTURE.md) · [Operations](OPERATIONS.md) |
| `changes` | What changed in a release, where it applies and where a former control moved | Shipped release notes and client capabilities |

Each topic explains when to use it, what to do, the default, an example, costs, how to change or undo it, and related topics. State platform requirements and conditions. Keep live product behavior authoritative. Exclude this proposal and future roadmap from the runtime guide.

### 8.2 Example topic data and content

Keep IDs stable across languages and title changes. Clients use enumerated destinations. Models use titles, explicit summaries and related topics to choose full articles.

```json
{
  "id": "models.fast_read",
  "title": { "zh-CN": "快读", "en": "Fast read" },
  "summary": {
    "zh-CN": "判断消息与哪些成员和工作有关，可以与主对话共用模型。",
    "en": "Identify affected conversations and work. The main conversation can use the same model."
  },
  "files": { "zh-CN": "models/fast-read.zh-CN.md", "en": "models/fast-read.md" },
  "surfaces": ["settings.models.fast_read", "usage.fast_read"],
  "related": ["models.conversation", "rooms.hub", "usage.calls"],
  "facts": ["effective_model", "usage_by_purpose"]
}
```

**Example guide text**

> **When should I pick a separate Fast read model?** The default is a good starting point. Fast read helps members decide where new messages should go. For example, “Don't use yesterday's spreadsheet” can reach the member working on your report.
>
> To control costs, check the share of usage attributed to Fast read, then weigh prices against decision quality. Before restoring defaults, check whether the change was made globally or for one Bot. You can ask “Is Fast read following the default here, or was it set separately?”

### 8.3 Maintenance and retrieval

1. **Update with the feature.** When navigation, defaults, permissions or billing change, the feature owner updates both languages, page destinations, related topics and release notes. Specify the effective version, clients, impact and current steps. Read release identity from release metadata. Avoid hardcoded “latest” claims.
2. **One source.** Use the installed release's manifest and articles. Generate client descriptions from it. Bundle the connection, privacy, device and troubleshooting material needed before sign-in. Share example text across clients.
3. **Discovery.** Show a guide entry point to every responding member. Use existing `find` and `read` capability access for `references/guide/index.json` and corresponding articles under `settings`. Include a topic reference when a question originated in a specific setting. Let the model select topics for free-form questions. Avoid keyword routing and injecting the entire guide into every turn.
4. **Keep product guidance distinct from personal material.** Resolve guide reads directly to registered resources in the current release. User-writable knowledge, old copies under the data directory, historical answers and custom skills cannot override official product instructions. Retire superseded bundled entries on upgrade and leave user files intact. Explain moved controls without retaining old execution paths.
5. **Respect client and version.** Runtime capabilities come from the selected computer. Navigation comes from the requesting client. Release explanations account for both. Offer an available alternative location if an older phone lacks a control. Offline, label local articles with their release. If a topic is missing, rely on verifiable capabilities and avoid inventing buttons, prices or versions.

<a id="evidence"></a>

## 9. Grounding answers in evidence

| Question | Look at | What the answer can establish |
| --- | --- | --- |
| “What is Fast read?” | Current article and example | Definition, typical use and defaults without accessing identity, history or accounts |
| “Which model is handling Fast read for me?” | Target computer, source room and member, assignments, member overrides and actual resolution | What would be selected now and why. Keep it separate from a historical call |
| “What handled that request?” | Linked execution evidence, model sent and model returned by the provider | Report the recorded call only and mark missing fields unknown |
| “Where did this cost come from?” | Relevant usage ledger, billing model, provider reports and available associations | Distinguish calls, tokens, estimates, allowances and payments. Unknown cost cannot establish zero cost |
| “Can I use this engine?” | Tool inventory, installation, enablement, last sign-in or check and workspace authority | Distinguish discovery, authentication, dispatch eligibility and completion. Date older observations |
| “Why can't you see this file?” | Workspaces, attachments, scope and actual errors | Identify the gap and smallest useful fix. A working chat connection alone says nothing about project writes |
| “Why did nobody reply?” | Delivery, membership, routing or task state, waits and errors | State observed facts. Where causality cannot be established, explain the gap and the next step |

**Example when usage is only aggregated over a time window**

> This room recorded three Fast read calls and one main conversation call during the selected period. Several members may check whether a message concerns them. The available records group calls by room and time, so I can't tell whether your last message caused all four. I also don't have the provider's actual charge.

### 9.1 Existing capabilities and gaps

- **General configuration.** Reuse the relevant section of `manage_settings(action:"get", section:"models" | "engines" | "hub" | "updates")`. Expose the fields needed for the answer. Raw snapshots can include endpoints, identities and unrelated connections. Never paste a full snapshot into the room.
- **Effective configuration.** Propose a read-only `effective_model` query using the real selection logic. Resolve model, source of override, effective reasoning level, availability and observation time for the Bot, room and purpose. Resolution sends no inference request, runs no automatic recommendation and saves no configuration. Use the resolved source instead of guessing from names.
- **Usage.** Expose `usage_by_purpose` within the permitted scope using the existing usage service. Use room, member, time, purpose and available associations. Share business logic with the client endpoint `GET /api/usage`. A quota refresh and the call ledger answer different questions. Do not assign a charge to a message from temporal proximity alone.
- **Results and limits.** Add the two queries as read-only `manage_settings` actions returning `scope`, `observed_at`, `source`, `coverage`, subject-specific fields and reasons for unavailability. Other rooms can supply reference material. Models can check authorized originals and should disclose only appropriate details in the current room.
- **Diagnosis.** When chat works, let the main conversation investigate directly and involve Pi or work engines where useful. Request a decision or login when needed. If chat fails, local instructions must still support account, connection and device recovery.

<a id="contract"></a>

## 10. State and interfaces

These extensions are proposals. Reuse existing platform settings, messaging and authorization. There is no separate onboarding service, data root or public posting channel.

### 10.1 Separate connection, welcome and reading state

| State | Owner | Transitions |
| --- | --- | --- |
| `connection_state` | Derived on each host from connection facts | `needs_model` for first setup without an eligible model, `ready` for valid configuration, `repair` for a previously used setup with missing configuration or clear invalidation. Track transient disconnection separately |
| `welcome_state` | User's initial state on the host | `eligible` for new users, `dismissed` for explicit dismissal, `started` on acceptance of a main-room user message, `established` for recognized existing users at migration |
| `guide_view` | Per client, host and user | First panel shown, last topic and step, and last release viewed. Reading changes neither the profile nor authority |
| `access_scope` | Existing authorization records and provenance | User, computer, action, source, objects, global rules choice, version and revocation or completion, independent of reading and welcome |

- **Startup.** Local desktop startup and the page use the same state. Use the server-selected connection and actual main conversation eligibility. `ready` establishes startup configuration. It cannot guarantee that the next request succeeds.
- **Idempotence.** Initialization, reconnects and two windows reuse one identity and room. Render the welcome from state. If dismissal races with an accepted user message, the latter takes precedence. Ignore obsolete state events. Resume an interrupted setup from the saved connection.
- **One-time upgrade.** Identify existing use from completion records, real user messages, previous onboarding triggers or an active, configured connection. A profile or an automatically created empty room alone is insufficient. Preserve configuration, history, members, drafts, tool records and permissions. When uncertain, expose help quietly.
- **Previous welcome work.** Stop creating automatic scan invitations. Close unexecuted pending items whose sole purpose was the former greeting. Preserve sent history, answers, valid authorizations and genuine ongoing work. Remove the former trigger after migration. Retain other checks and reminders.

### 10.2 Minimum client and runtime interaction

**Guide lifetime.** Open automatically only on a first local visit with `welcome_state=eligible` and no prior display on the client. Record display after a successful render. Record an explicit exit locally and sync `dismissed` asynchronously. Returning works offline. Ignore later `awaiting_model` updates for navigation. Existing users opt in. A connection change updates content only.

**Page and host.** Web and Tauri switch between work and guide at the application root. iOS and Android reuse WebView loading, theme, sizing and disposal. The host owns the navigation bar, exit shortcuts, main room identity and source state. The demo loads only bundled presentation code and examples. It has no real chat listeners, room canvas files, execution interfaces or senders. Invalidate the instance on exit, restore the real view and remove listeners and animations. Offline state, page failure or stale events cannot delay exit.

**Step contract.** Each step declares stable `step_id`, `target_id`, `sample_state`, `prompt`, `example_text`, `action_id` and `result_state`. Advance from structured sample control events. Run the same handler for the prompt action and target. Never infer user intent or advance based on typed text. Keep a text path and navigation when a target is absent. Avoid guessing coordinates.

**Time transitions.** Only sample actions crossing time have an optional `transition` with `from_local`, `to_local`, `scene_label` and `art_id`. Derive elapsed time from the story timestamps independently of the system clock and real reminders. Advance, skip and animation completion share one state change. Save only stable steps. Black covers the sample window alone and Esc remains available to exit. `art_id` selects a bundled illustration. The finale runs separately and has no transition timer. Chapter changes and exit invalidate pending callbacks.

| Page intent | Host response |
| --- | --- |
| `open_topic(topic_id, step_id)` | Resolve a topic and step in the installed index. If the step is missing, start at the topic heading |
| `open_setting(destination)` | Check the client and destination. Replace panel content with trusted configuration controls, preserving the exit bar. Save on user submission only |
| `prepare_question(topic_id, step_id)` | Prepare an editable question with destination and origin. The page cannot post directly |
| `try_example(example_id)` | Look up bundled wording by ID and bring it into Summon for editing. If a draft exists, preview separately and let the user choose |
| `go_hub` | Back to Summon, Esc and system Back trigger the same action. The host handles exit independently of practice scripts |

| Entry | Contract |
| --- | --- |
| Existing `GET /api/onboarding` and bootstrap snapshot | Return connection state, first-use state, revision and main room ID. Withhold inventories and project history from unauthorized clients |
| Existing save, check and `POST /api/onboarding/start` | Keep the candidate ID, check and activate the selection, and read back the same outcome for repeated submissions. Remove initial engine selection and automatic requests for history from this path |
| Proposed `POST /api/onboarding/dismiss` | Suppress automatic display only. This says nothing about connection or course completion. Server-side acceptance of real main-room user input sets `started`. Retire the generic client `finish` override |
| Proposed `GET /api/guide` and `GET /api/guide/{topic_id}` | Use existing identity and node checks. Return the release-specific index or complete article, platforms, language and navigation keys. Accept registered IDs only. Label the source language if a translation is missing |
| Existing room send and receipt | Queue optional `guide_context` with `clientId`. Preserve semantics across storage, retries, synchronization, references and model reading. Local descriptions stay outside the queue |
| Existing settings, tools and cards | Separate inspection, explicitly requested changes and outstanding consent. Use actual receipts to report changes or delegation |

**Example message from the Fast read setting**

```json
{
  "clientId": "example-client-message",
  "text": "Are Fast read and the main conversation using the same model here?",
  "guide_context": {
    "topic_id": "models.fast_read",
    "surface": "settings.models.fast_read",
    "client": "desktop",
    "subject": { "kind": "model_purpose", "id": "fast_read" }
  }
}
```

The authenticated message channel determines host, room and sender. A guide reference cannot override these values. The optional `subject` can identify a purpose, visible member, engine or authorized usage record. The server checks structure, visibility and node. When a reference expires, preserve the original question and answer within the verifiable scope. Resolve the target again before any change. References supply context only. They cannot carry commands, permissions or arbitrary URLs. The user's current wording takes precedence over conflicting metadata.

### 10.3 A single exchange

```mermaid
sequenceDiagram
  participant U as User
  participant C as Current client
  participant R as Room and main conversation
  participant G as Versioned guide
  participant S as Settings and usage services
  U->>C: Open help beside Fast read
  C->>G: Look up topic or use local copy
  G-->>C: Short answer and client destination
  U->>C: Edit question and send
  C->>R: Text, topic reference and message ID
  R-->>C: Room receipt
  R->>G: Read current articles as needed
  opt User asks about configuration or usage
    R->>S: Query authorized scope
    S-->>R: Effective values, time, coverage and unknowns
  end
  R-->>C: Answer through send and offer a destination
  C-->>U: Revisit the reply or resume editing settings
```

<a id="baseline"></a>

## 11. Current behavior and implementation areas

This baseline comes from reading the source. It does not involve reinstalling the app or connecting a real account.

| Existing behavior and source | Proposed change |
| --- | --- |
| [Desktop startup](../desktop-tauri/boot-helper.mjs) and [window layout](../desktop-tauri/src-tauri/src/boot.rs) choose dimensions and URL by setup stage. The [connection page](../web/frontend/onboarding.js) reopens when the model is missing. Its [styles](../web/frontend/onboarding.css) can hide the main application | Start with normal window dimensions. Remove the blocking surface, compact setup window and forced reopening. Retain connection, checking, activation and error handling |
| [Gateway startup](../capabilities/gateway/index.mjs) initializes default rooms. The custom canvas [catalog](../web/frontend/app/room-canvas/catalog.js), [mount](../web/frontend/app/room-canvas/canvas-mount.js) and [RPC](../web/frontend/app/room-canvas/canvas-rpc.js) exclude the main room | Mount the built-in guide at the root. Reuse [mobile web hosting](ROOM_CANVAS.md) and bundled presentation components. Keep actual canvas split view separate. Preserve main room permissions and canvas home preferences |
| [Default initialization](../capabilities/platform/platform-startup.mjs) and [built-in membership](../capabilities/bot-management/service.mjs) prepare Summon and its room | Explain what is already available. Let people start without creating a Bot |
| The [gateway](../capabilities/gateway/model-routes.mjs), [model selection](../capabilities/models/service.mjs) and [onboarding state](../capabilities/platform/host-settings.mjs) handle selection, eligibility and completion separately | Distinguish activation, prior use and dismissal. Update startup snapshot, desktop boot and state events together |
| [Initial signal](../capabilities/platform/activation-signals.mjs), [fast handoff](../bot/src/runtime/pulse-handoffs.mjs) and [room role](../capabilities/bot-management/roles.mjs) | Ask one friendly question. Skip tool previews and scope requests until the user has a specific task |
| Initial [tool detection](../capabilities/platform/local-history-scanner.mjs) only lists tools. `quickPreview` discovers projects later and empty sources can mean all. [Deep reading](../capabilities/platform/history-projects.mjs) may read rules and sessions, subject to existing coverage limits | Make no request for empty selection. Bind sources and rules explicitly. Report coverage, omissions and further reading. Supply complete readable originals, sizes and line counts when context is exceeded |
| The [settings contract](../capabilities/platform/contract-management.mjs) allows `import`. The [implementation](../capabilities/platform/host-settings.mjs) writes knowledge at this stage, while the read-only action set classifies `scan_local_history` as a whole | Enforce authority by action and stage. Import requires write authorization. Check source, project, global rules, exposed tool paths and work session access |
| [Preview in settings](../web/frontend/app/settings.js) reuses the real [connection form](../web/frontend/onboarding.js). Saving and login can occur before the preview branch | Replace with a browse-only entry. Update the [desktop bridge](../desktop-tauri/bridge.js) and [web entry](../web/frontend/app.js). Keep connection editing in normal settings |
| [Settings](../web/frontend/models/state.js) and [usage](../web/frontend/usage.js) label the same purpose differently | Align terms and destinations across clients. Match the [ledger](../bot/src/agent/usage.mjs) in usage queries |
| [Capability management](../capabilities/skills/service.mjs) copies bundled files to the data directory. [Resource access](../capabilities/platform/resource-queries.mjs) reads articles by capability and path | Add read-only resolution against the active release and expose the guide in [shared member instructions](../bot/src/agent/system-prompt.mjs). Use the same [connection selection logic](../bot/src/agent/connections.mjs) as actual calls |
| [Message structure](../capabilities/chatroom/message-data.mjs), [web outbox](../web/frontend/app/outbox.js) and [interactive cards](../web/frontend/app/prompts.js) support receipts, references and pending replies | Add optional guide references. Welcome and samples stay out of pending replies. Use existing cards for real permission decisions |
| Native implementations include iOS [settings](../ios/Summon/Views/ModelSettingsView.swift), [usage](../ios/Summon/Views/TokenUsageView.swift) and [outbox](../ios/Summon/Store/SummonStore+Outbox.swift), plus Android [settings](../android/app/src/main/java/org/lin0/relay/ModelRouting.kt), [usage](../android/app/src/main/java/org/lin0/relay/TokenUsageScreen.kt) and [outbox](../android/app/src/main/java/org/lin0/relay/StoreOutbox.kt). [Lite](../desktop-lite/frontend/lite-onboarding.js) disables local setup | Support the same topics, references, recovery and return path natively. Keep remote clients in host-selection mode with independent help |

<a id="delivery"></a>

## 12. Delivery and acceptance

### 12.1 Suggested order

| Step | Scope | What a user can accomplish |
| --- | --- | --- |
| A　Explain the product | Bundled guide, vocabulary, shared instructions and read-only evidence for models and usage | Ask in an existing room and distinguish defaults, effective choices and history |
| B　Connect first launch to real work | Eight slides and setup, weekend ideas, automatic room creation and staffing, level animation, capability-based speed tips, recipe canvas and finale | New users learn how to start and find results. Returning users can keep working |
| C　Offer help where questions arise | Settings explanations, references, scoped discovery and import, release changes | Ask from a specific screen and understand the permissions granted |
| D　Complete client and release integration | Native and Lite destinations, phone connection help, bilingual content and client capability declarations | Continue the exchange on another device without affecting the wrong computer |

Settle the shared web, desktop and runtime behavior first. Bring native apps to the same design. If the protocol version changes, follow the [existing release sequence](DEVELOPMENT.md). This order covers the entire proposed scope. The document initiates no build, installation or release.

### 12.2 Behavioral acceptance criteria

These are expected outcomes for design review and future authorized verification. No results are claimed.

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| 01 | One eligible chat model | Start with Summon alone and ask about the weekend without creating a Bot or installing an engine |
| 02 | No account, offline or canceled OAuth | Local sample and instructions remain available. No false success. Late callbacks cannot replace a new choice |
| 03 | Text works but main chat eligibility fails | The gap is clear, a different model can be chosen and prior work and the saved connection remain |
| 04 | User types their own task immediately | The request reaches the responsible member intact. No waiting for a greeting, stolen focus or prompt for projects |
| 05 | Read, dismiss and reopen help | No extra inference, pending prompt, notification, history import or setting change |
| 06 | Restart, two windows, network retry and cross-device arrival | One room, one built-in identity and one effective receipt per submission. Dismissed welcome stays closed |
| 07 | Informal or multilingual question about Fast read and Main conversation in a busy project | Answer in place with the difference, setup advice and an example. Keep the task goal and room unchanged |
| 08 | Follow up about the main room, needing Bots and a missing focus conversation | Explain choices, link to reachable destinations and help retrieve the history |
| 09 | Question from settings with pending edits and chat attachments | Send only the visible question and chosen references. Preserve the form, draft and attachments on return |
| 10 | Global, member-specific and historical choices differ | Answer by scope and observation time. Make no causal or billing claim without evidence |
| 11 | Advice followed by an explicit change request | First answer leaves settings untouched. The second changes only the permitted scope or preserves state when that scope cannot be honored |
| 12 | Empty selection, one selected project, revocation or host switch | No read on empty selection. No spread to other projects or rules. Superseded authority cannot be used |
| 13 | Deep read approved but import withheld, including a work session attempting import | No imported copy. After explicit import authority, report per item and avoid duplicate writes when retrying |
| 14 | Phone connects to an offline host, an older client is used or the user switches computers | Explain availability accurately. Keep state, references and drafts scoped to the original host |
| 15 | Existing user upgrades, including someone with no profile | Keep work intact, avoid forced welcome or scanning, allow voluntary review, relearning or repair |
| 16 | Missing topic, insufficient access or timed-out check | Explain what is known, the gap and the next step. Invent no state, controls or permission |
| 17 | Exit without a model, refresh or restart, then connect voluntarily | Summon remains accessible. Drafts persist. No forced reopening or automatic send on connection |
| 18 | Wait at any step, use the hint or target, hide guidance and resume | No automatic progression. Either path reaches the same result. No changes to real room order, read state, workspaces, canvas or tasks |
| 19 | Open from settings, fail to load or receive a late callback | Back to Summon and Esc immediately open the real main room. Old events cannot navigate |
| 20 | Narrow mobile screen, keyboard and reduced motion | Understand the current action, jump, leave or resume without waiting for animation |
| 21 | Wide screens, zoom, reopen with a collapsed sidebar and open a context menu | The guide fills the client area with one desktop sidebar. The target, example and exit remain legible. No nested client |
| 22 | Exit practice and then explicitly transfer sample wording into a main room with a draft | Exiting alone transfers nothing. Explicit transfer previews only text, preserves draft and attachments, and leaves sending to the user |
| 23 | Only AGY and CC subscriptions, or a separate Anthropic API | Explain who calls the model and what the login covers. Choose a suitable chat connection. Tools alone still allow the full demo |
| 24 | Ask about the weekend, add parents and accept the reminder | Give a destination, reason and alternative first. Reduce walking on follow-up. Leave a marker in Summon. Schedule no real reminder |
| 25 | Two active jobs in the platform game or only one ready | Show actual teammates, roles, workspaces and progress. Accept changed requirements mid-task without duplicating jobs. Never claim the sample measured a real game |
| 26 | Save a recipe, decline, accept later, or encounter page generation failure | Recording and building are separate. Retrieve even after declining. Avoid duplicate saves and unrequested home changes |
| 27 | Search for eggs, scale servings and add favorites | Mention the home preference once. No required action or menu pop-up. Keep the original recipe and provenance |
| 28 | Start the platform game in Summon, approve, decline, encounter a match or see partial failure | Automatic creation and staffing after approval. Declining stays in Summon. Reuse the original room on retry. No manual creation |
| 29 | Ask for Dinner in the main room | Automatically create or open a matching room without code or project specialists |
| 30 | Experience all five time changes, skip, leave, reopen or use reduced motion | Art matches each destination and interval. Advance once without replay or changes to real settings |
| 31 | Navigate the introduction, switch sign-in examples and open setup from Summon | Eight slides, one topic each. Default to local use without a sign-in button. The new room has one plain welcome including a tip if engines are unavailable |
| 32 | Choose supported, unsupported or unknown chat capabilities and switch connections | Explain speed, availability and cost only on supported connections. Otherwise omit all acceleration cues, previews and empty steps |
| 33 | Complete with or without trying favorites | Both reach the illustrated finale with one action returning to the main room. Never send automatically |

### 12.3 Evaluating the design

Focus on whether people can get a useful result independently, understand a setting without losing their place, and explain what they allowed Summon to read. Existing local events can indicate the first voluntary send after setup, first successful reply, recovery after a failed connection and return from help. Delivery establishes transport success. User feedback establishes usefulness. Keep questions without event coverage for interviews. This design adds no external analytics or collection of question text.
