[English](ROOM_CANVAS.md) | 简体中文

# 群画布与审阅协作

在群聊里审十二张图，聊到第十张时，很难记住第三张选了哪一版。画布把候选图、排序和批注放在固定位置，群聊保留要求、讨论和结论。换一批素材时，可以复用页面，把选择留在群工作区。

## 从群聊打开画布

在普通协作群里，可以要求 Bot “把这批图做成并排审稿页，记录入选项，返修前让我确认”。适合反复筛选、比较、调参的工作，Bot 也可以先征求同意再搭建。Web、桌面端（Tauri）、iOS 与 Android 都能从群顶栏打开同一份自定义 HTML 画布。各端可以单独设置群首页。画布加载失败时，客户端会自动退回群聊。

## 在手机上切换群聊和画布

点群聊右上角的「画布」，页面从右侧滑入。画布顶栏中间显示群名。点左侧「‹ 群聊」或使用 Android 系统返回键，画布滑出，回到原来的群聊位置。右上角「…」有三项操作。

- **重新加载**会先检查主机上的画布。有新版时获取新版，版本未变时刷新当前本地页面。
- **群聊设置**打开当前群的设置。
- **设置成首页**让本设备下次进入该群时先打开画布。选择「取消设为首页」即可恢复群聊首页。

手机竖屏时画布占满顶栏下方的空间。横屏或平板宽屏可在右侧同时查看群聊，收起后点右侧边缘的箭头重新展开。平板宽屏可拖动分隔条调整宽度，双击恢复默认宽度。两端均不显示右下角浮条，主题变量 `--summon-canvas-fab-bottom` 为 `0px`。

原生客户端只在受限的 WebView 中运行自定义画布，iOS 使用 `WKWebView`，Android 使用 `WebView`。聊天、输入框、推送和文件选择都由原生客户端处理。

## 在 Web 和桌面端对照审阅

审图时经常需要对照原话。分屏布局把画布放在左侧，群聊放在右侧。要核对长批注时可以拖宽聊天栏，检查整张图时可以收起。画布菜单支持切换页面、套用内置工作台模板和回滚历史版本。

窗口较窄时，展开聊天栏会自动收起左侧群列表。打开群详情会暂时隐藏聊天栏。收起聊天栏后，可以从画布右下角查看未读或待决定提示、展开对话或改页面。客户端按节点和群分别记住[聊天栏的收起状态](../web/frontend/app/room-canvas/split-pane.js)。

宿主通过主题变量 `--summon-canvas-fab-bottom` 告知页面浮条所需的底部预留高度。点击「改页面」时，宿主会附带当前视口尺寸、布局形态与明暗主题，方便 AI 针对当前设备调整布局。

## 页面和数据为什么分开

| 群默认工作区中的位置 | 用途 |
| --- | --- |
| `canvas/index.html`、`canvas/<name>.html` | 每页是自包含 HTML。内联脚本和样式，素材按需读取，方便重新生成单个页面。 |
| `canvas/data/` | 独立保存批注、参数和选择。各页共享这个目录，按用途给文件命名。 |
| `canvas/.history/` | 经平台文件接口覆盖页面时留存历史。引擎直接写磁盘时需自行保存原页面。 |

把画布留在群默认工作区，避免审稿工具进入挂接的项目源码。恢复 HTML 时，批注数据仍有自己的版本。默认首页偏好保存在当前客户端，其他设备可自行选择。

## 页面怎样与宿主通信

宿主在受限沙箱容器（Web/桌面 iframe、iOS `WKWebView`、Android `WebView`）中加载页面，注入同一套 `window.SummonCanvas` 共享运行时。页面可以运行脚本，内容安全策略限制外部请求，且不暴露登录凭据与本地文件访问。通过以下接口访问当前群的数据，无需在页面里写登录凭据或拼接 API 地址。

| 接口 | 行为 |
| --- | --- |
| `getRoomState()` | 读取群快照，按需取文件正文。 |
| `listFiles(ws, dir, opts)` | 浏览允许访问的工作区。`room` 指群默认工作区，支持游标或 `{ all: true }`。 |
| `readFile(ws, path)` | 返回字节、Blob 等信息。也接受群文件或附件的目标对象。 |
| `readData(name)` | 读取数据文件，自动解析 JSON，文件不存在时返回 `null`。 |
| `writeData(name, data, opts)` | 在数据目录中写单个文件，沿用读取到的修订号（首次从不存在文件写入时自动带上 `revision: null` 防并发覆盖）或显式传入 `revision`。遇到 409 冲突时应重读并合并后重试。 |
| `sendToBot({ text, targetBot })` | 从用户点击发起发送请求，由宿主展示确认。 |
| `onRoomChange(listener)` | 监听群变化，返回取消订阅的函数。 |

例如，在用户勾选图片时保存选择。先读再写，使宿主能带上已知的文件版本。

```js
async function selectImage(imageId) {
  const api = window.SummonCanvas
  const review = await api.readData('review.json') ?? {}
  return api.writeData('review.json', { ...review, [imageId]: true })
}
```

## 为什么还要确认发送

勾选候选图只表达偏好，直接派工可能产生费用或覆盖成品。`sendToBot` 由前台画布发起，指定成员必须在群内。自动选择时优先找唯一活跃或等待任务的群内负责人，再寻找画布负责人。用户在宿主中确认、改到输入框编辑或取消。找不到负责人时，可在群里手动 @ 成员。

[页面发现与恢复](../web/frontend/app/room-canvas/catalog.js) · [沙箱](../web/frontend/app/room-canvas/canvas-mount.js) · [共享 SDK](../web/frontend/app/room-canvas/sdk.js) · [运行时打包脚本](../scripts/build/room-canvas-runtime.mjs) · [读写与投递](../web/frontend/app/room-canvas/canvas-rpc.js) · [宿主操作](../web/frontend/app/room-canvas/sandbox-host.js) · [iOS 画布宿主](../ios/Summon/Views/RoomCanvasRuntime.swift) · [Android 画布宿主](../android/app/src/main/java/org/lin0/relay/RoomCanvasRuntime.kt)
