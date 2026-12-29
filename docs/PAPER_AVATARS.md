[English](PAPER_AVATARS.md) | [简体中文](PAPER_AVATARS.zh-CN.md)

# Bloub Vector Paper Avatars

Web, Tauri Desktop, iOS, and Android share a unified Bot avatar system combining the **Bloub vector animation engine** with **Summon Bot paper-collage textures**. All platforms share the same shapes, palettes, backing sheets, fine paper fibers, and eye cutouts. Bots use paper avatars only. Personal accounts can still upload photos.

## 1. Shapes & Paper Palettes

Defined centrally in `capabilities/shared/avatar-style.mjs`:

- **Summon Blue · Cloud** is the default for the lead Bot, the user avatar and the new Bot preview. It pairs the `nuage` shape with `#68BBEB` paper, `#E1E5E9` backing, `#414955` ink and `#F7F8FA` eyes. Only the Summon lead Bot editor shows a dedicated button for this preset.
- **8 geometric shapes**: `cercle` (circle), `galet` (pebble), `squircle`, `capsule`, `triangle`, `hexagone` (hexagon), `nuage` (cloud), `goutte` (drop).
- **12 paper presets**: `olive`, `sage`, `clay`, `apricot`, `ochre`, `mist`, `violet`, `rose`, `graphite`, `kraft`, `stone`, and `natural`, paired with `#E6DDC8` backing paper, `#414A3C` ink, and `#FFFBF0` paper base (with custom HEX overrides supported).

Select a Bot from the room members. On desktop, click **Edit Bot** or the large profile avatar. On mobile, the editor opens directly. Name and appearance are at the top. Preview changes here, then save to update this Bot across rooms. Cancel or go back to discard unsaved edits.

For regular Bots, expand **Advanced** to edit public duties and behavior instructions. The Summon lead Bot permits only name and appearance changes.

On desktop and web, a regular Bot’s profile sidebar lists its rooms and lightweight conversations. Shelved rooms stay collapsed until you expand **Shelved**. Each row shows the room’s work status and the teammate involved when available. Select a row to open that room. Direct chats and disabled rooms are excluded. The Summon lead Bot’s sidebar omits this list.

## 2. Runtime States & Motion

Runtime status drives only facial expression and motion—never mutating the Bot's chosen shape or paper color:

| Runtime State | Animation & Expression |
| --- | --- |
| `idle` | Subtle eye drift and natural blinking |
| `think` / `work` | Focused gaze; `work` adds the native orbiting ring tracks |
| `wait` | Curious expression |
| `done` | Blink followed by happy expression (plays once after work completes) |
| `error` | Sad expression |
| `paused` | Sleepy expression |

## 3. Source Files & Cross-Platform Export

- `capabilities/shared/avatar-style.mjs`: shared shapes, palettes, and normalization.
- Standalone Bloub avatar generator project (maintained externally): wraps the Bloub engine, builds the Web bundle (`web/frontend/avatars.js`), and exports the 20 FPS native vector motion catalog (format v3) via `node export-paper.mjs --target <path/to/Summon-Bot>`.
- iOS `PaperLibrary.swift` & Android `PaperAvatars.kt`: native Canvas renderers interpolating shared vector geometry and eye transforms directly (no frame bitmaps or WebViews).

Committed cross-platform outputs in this repository:
- `web/frontend/avatars.js`
- `ios/Summon/Resources/paper-avatars.json` & `Bloub-LICENSE.txt`
- `android/app/src/main/assets/paper-avatars.json` & `Bloub-LICENSE.txt`

## 4. Performance & Licensing

- Web avatars use `requestAnimationFrame` with a minimum draw interval of about 29.4 ms (`1000 / 34`). The display refresh rate affects the actual frame rate. Drawing pauses off-screen or in the background. Native mobile clients respect app lifecycle transitions and the system Reduce Motion setting.
- Bloub MIT license terms are preserved in `ios/Summon/Resources/Bloub-LICENSE.txt` and `android/app/src/main/assets/Bloub-LICENSE.txt`.
