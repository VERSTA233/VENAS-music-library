# VENAS / MusicLib：项目交接记录

记录日期：2026-11-26（Asia/Shanghai）。

本记录根据当前代码、Git 状态、现有文档与历史对话整理，不是整个聊天的逐字导出。用于新电脑/新会话快速接手；不包含数据库、音频、凭据或已安装技能。本次仅导出文档，没有运行应用或重新执行测试，没有读写生产库。

## 1. 接手入口与当前版本

先读同目录 `AGENTS.md`，然后检查实际仓库。旧电脑路径：

| 项目         | 核对结果                                               |
| ---------- | -------------------------------------------------- |
| Git 远程     | `git@github.com:VERSTA233/VENAS-music-library.git` |
| main HEAD  | `0f35bcf`，提交说明“可视化调整”                              |
| main 工作区   | 干净；本地 `origin/main` 跟踪引用同为 `0f35bcf`               |
| Windows 分支 | `feat/windows-support`，HEAD `8f38975`              |
| 分支分叉点      | `0af1abf`；main 在此基础上多 2 个提交，Windows 多 1 个提交        |

上表是本地 Git 核对结果，本次没有 fetch 远程。不要继续沿用“main 有很多未提交可视化修改”的旧摘要：那些修改已进入 `0f35bcf`。Windows 的上述单文件改动仍需单独保留；仅 clone 远程不会带过去。

main 的 `f56193d` 删除了 `本地播放器搭建.md`、`tag.md` 的版本跟踪并增加忽略规则；不涉及删除 Git 历史。Windows 已有相应删除/忽略处理。

## 2. 项目目标与技术栈

VENAS 是个人本地音乐库管理器和播放器：Append 整理入库、歌曲/专辑/艺术家/厂牌/Tag 管理、歌词与可视化、加权随机、音频标签回写、完整性检查、M3U 导出和网易云 NCM 导入。

当前主要依赖：Electron 43、electron-vite 5 / Vite 7、React 19、TypeScript 7、Tailwind CSS 4、Zustand 5、Motion 12、Lucide、better-sqlite3 12、electron-store 11、music-metadata 11、sharp、wanakana。精确安装版本以 `package-lock.json` 为准。

- 标签：FLAC 由 TypeScript 结构化复制写入；MP3/WAV/Ogg/M4A 由 C++17 + TagLib 2.x 工具处理。
- 编码检查：项目构建脚本准备精简 FFmpeg，不等于播放引擎每次启动 ffmpeg 进程。
- macOS 系统媒体控制：Objective-C++ Node-API 模块。
- NCM 解码：用户提供外部 `ncmdump` / `ncmdump.exe`，不由 npm 自动供应。

## 3. 架构与主要修改入口

```text
React views / components / Zustand stores
  ├─ 播放引擎：Chromium Web Audio / HTMLAudioElement
  │    └─ venas-media 协议 → 主进程按 Range 读取音频
  └─ window.api → preload → IPC handlers
       ├─ db/queries → SQLite
       ├─ library → 文件、封面、导入、维护任务
       └─ worker / 原生工具 → 标签回写、完整解码检查
```

| 路径                                                         | 负责内容 / 常用入口                                                |
| ---------------------------------------------------------- | ---------------------------------------------------------- |
| `src/main/index.ts`                                        | 启动、窗口、音频后端配置、音乐库初始化、媒体协议与主进程生命周期                           |
| `src/main/ipc/index.ts`                                    | IPC 注册和业务编排；变更接口时同时看 preload、shared 类型                     |
| `src/main/db/schema.ts`、`db/index.ts`                      | schema、WAL/外键、旧库兼容迁移                                       |
| `src/main/db/queries/`                                     | songs、songInfo、songList、artists、albums、labels、tags 查询与关联更新 |
| `src/main/library/`                                        | ingest/reload/deleteSong、封面、孤儿清理、迁移、导出、标签与扫描任务             |
| `src/main/mediaProtocol.ts`                                | 音频路径验证、MIME、Range/seek                                     |
| `src/main/settings.ts`                                     | electron-store 设置与会话；不是歌曲数据库                               |
| `src/main/audioOutput.ts`                                  | macOS AVFoundation / AUHAL 选择                              |
| `src/main/nowPlaying.ts`、`src/native-media/venas_media.mm` | main 分支的系统媒体命令与 Now Playing 同步                             |
| `src/preload/`                                             | 类型化、受限的 `window.api` 桥接                                    |
| `src/shared/`                                              | 类型、颜色、排序、搜索、Tag 顺序与艺术家选择公共规则                               |
| `src/renderer/src/App.tsx`                                 | 主外壳、侧栏导航、全屏层、会话恢复和全局快捷键                                    |
| `src/renderer/src/views/`                                  | Music、Append、Artist、Album、Tag、Tools、Inspect、Settings       |
| `src/renderer/src/stores/`                                 | libraryStore、navStore、playerStore、listSortStore            |
| `src/renderer/src/playback/`                               | PlaybackEngine、AudioEngine、音频可视化、实际聆听累计和加权随机               |
| `src/renderer/src/components/`                             | 共享表单、列表、选择器、弹窗、两个播放器布局与控制、任务面板                             |
| `src/renderer/src/hooks/`                                  | 精确播放订阅、封面加载/可见性、任务进度、弹层关闭、主视图过渡                            |
| `src/renderer/src/thumbnailCache.ts`                       | 列表缩略图共享加载、引用释放和精确失效                                        |
| `src/renderer/src/assets/`                                 | main.css、colors.css、audio-visualizer.css                   |
| `scripts/`                                                 | 原生工具构建、Node/Electron/UI 测试启动器                              |
| `tests/`                                                   | 隔离数据库、文件、播放、标签、列表性能与 UI 回归                                 |
| `resources/`、`out/`、`dist/`                                | 构建工具资源、编译输出、安装包；不是手工维护的业务源码                                |

现有可复用入口：

- `toMusicPlayerTrack()` 在 `playerTracks.ts`，供 Music/Artist/Album/Tag 使用；Append 的转换独立。
- `SongList`、`SongListToolbarActions`、`BrowseToolbarActions`、`ListSortControl`、`SortMenu`。
- `SongForm` 供入库与歌曲编辑共享；Artist/Album/Tag/LabelPicker 各维护对应选择语义。
- `PlaybackControls`、`PlaybackProgress`、`QueuePanel`、`VolumeControl`、`playbackHelpers.ts` 为两个播放器共享。
- `PlaybackFade` 为切歌信息渐变共享层；`SettingsPage`、`SettingRow`、`TaskProgressPanel` 为设置/任务共享布局。
- `docs/architecture.md` 有更完整的文件职责表，但存在少量过时链接，见第 12 节。

## 4. 运行数据与迁移

音乐根目录与系统根目录可分开配置。旧电脑的两者曾均为 `/Users/dxm/Music/VENAS`；这是历史定位信息，新电脑应通过配置重新选择，不能当作通用常量。

```text
<音乐根目录>/
├── Append/                         待整理音频和 LRC
└── Music/                          已入库音频；数据库只存 file_name
    └── Playlist/<Tag 类型>/<Tag>.m3u

<系统根目录>/.system/
├── database/
│   ├── music.db
│   ├── music.db-wal / music.db-shm  SQLite 运行期文件
│   └── backups/                    每日备份，保留最近 3 份
├── assets/
│   ├── artist_pictures/<id>.jpg
│   ├── album_pictures/<id>.jpg
│   └── song_pictures/<id>.jpg
└── tools/                          ncmdump；Windows 可另放 sqlite3.exe
```

- `config.json` 在 Electron userData。macOS 通常为 `~/Library/Application Support/VENAS/config.json`，Windows 为 `%APPDATA%/<应用名>/config.json`；实际以 `app.getPath('userData')` 为准。
- 配置保存目录、音量/静音、无缝开关、macOS 输出后端、播放队列/位置/随机轮次、导航会话、列表排序。恢复会话不自动出声；搜索词和临时编辑弹窗不跨重启保存。
- 音乐根目录切换：扫描目标 Music 中的匹配与缺失项，确认后改配置并重启，绝不移动音频。
- 系统目录切换：目标已有 `.system` 时先只读打开数据库并执行 `quick_check`，确认 `songs` 表存在且数据库健康后直接接管并更新配置，不复制、不删除旧目录；目标没有 `.system` 时才排他维护、关闭 DB、复制到目标卷临时目录、逐文件大小/数量/SHA-256 校验、命名为 `.system`、更新配置，再清理旧目录并重启。目标 `.system` 存在但数据库缺失/损坏时拒绝切换；旧目录清理失败时保留旧副本。
- 不恢复常规 `.system/cache`、`assets/ui`、`logs` 目录。临时任务目录有独立用途，不能一概当垃圾删除。
- 迁移真实库前退出应用/完成安全数据库备份，不能在 WAL 活跃时随手只拷 `music.db`。音乐库数据不随 Git clone 迁移。

## 5. 数据模型与关系语义

当前 schema 的主要表：

| 表                            | 关键语义                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| `songs`                      | title、length、lyric、唯一 file_name；bpm 是兼容遗留列，应用不再使用                                            |
| `song_info`                  | score 0–100、歌曲评论、首次/最近聆听日期、add_time                                                          |
| `artists`                    | Person/Group/Label；名字允许重复但不允许空白；有序成员 ID 存 `member_ids` JSON，空为 NULL                          |
| `artist_aliases`             | canonical_artist_id、alias_artist_id、alias_type；复合主键且 UNIQUE(alias_artist_id)，双方仍是 artists 记录 |
| `albums`                     | title、release_date、album_type、total_discs；旧 label_id 仅供兼容迁移                                  |
| `album_labels`               | 有序多厂牌关联，主键 (album_id, label_id)                                                              |
| `song_artists`               | 歌曲署名、role、artist_order，主键 (song_id, artist_id, role)；没有 artist_credit                        |
| `album_songs`                | 专辑关联、disc_number、track_number                                                                |
| `album_artists`              | 有序专辑艺术家关联                                                                                    |
| `tags`                       | 唯一 name、tag_type、description、picture                                                         |
| `song_tags`                  | (song_id, tag_id)、sort_order、Tag 内独立 comment                                                 |
| `audio_tag_write_state`      | 标签写入成功/失败和哈希记录，见第 9 节                                                                        |
| `audio_integrity_scan_state` | 编码检查状态，见第 10 节                                                                               |

SQLite 开启 WAL 和外键。`db/index.ts` 会移除与复合主键首列重复的旧索引，保留 artist_id、song_id、label_id、tag_id 的反向查询索引。多厂牌迁移在事务内复制旧 label_id 并清空旧值，避免重启把用户已清空的厂牌重新补回。

重要规则：

- 无艺术家歌曲可入库和编辑；日期允许年、年月、年月日，不补造未知月日。Single/EP 在歌曲表单中将碟号与总碟数设为 1。
- `add_time` 当前使用入库前源音频的 mtime，不是点击入库的时刻。文件名与曲名彼此独立。
- ArtistPicker：Enter/新增显式创建，Tab/候选按 ID 选已有；绿色为已关联，黄色为新建/改名后与已有名字重复，红色为未匹配的新项。默认新类型 Person。
- 同次入库中，歌曲艺术家与专辑艺术家规范化名字相同则共用记录，以歌曲艺术家的 ID/Person 或 Group 类型为主。实现入口 `createIngestArtistSelectionResolver()`。
- 厂牌只从 Label 类型搜索；LabelPicker 当前是名称数组，Enter 提交输入名，Tab 取首候选。它不具备 ArtistPicker 同等的“显式新建同名 ID”能力，不能把历史要求当成已完整实现。
- UI 角色建议为 Primary、Featured、Composer、Vocalist、Remixer；Producer 已不在选项中，不能据此断言数据库永远没有该值。
- 保存空的专辑艺术家必须真正清空，不自动从歌曲艺术家补回。专辑支持多个有序厂牌。
- 别名类型 UI 为 alias / former name，数据库 alias_type 不做两值 CHECK。A→B、B→C 时统一 A/B→C，保留各自类型；预览提示合并链，禁止自身/循环。空目标可取消别名。
- 点击别名仍进入别名主页，显示 `a.k.a. 主艺名`；主艺名主页汇总别名歌曲。别名不等于合并，合并才转移关联并删除源记录。
- Group/Label 可编辑成员，成员名可跳转且无下划线；循环成员关系被拒绝，Label 本身不能成为其他团队成员。
- 自动孤儿清理针对本次编辑/删除影响对象：先删无歌曲专辑，再检查艺术家/厂牌。现有 song_artists、album_artists、album_labels、别名或被团队作为成员的关系会阻止自动删除；不要只查直接歌曲数量。
- 早期“国家为空且无头像才删艺术家”的限制不再是当前自动清理条件。Inspect 的手动清理和自动清理判定也不是同一函数。
- 图片清理随对应实体删除；检查孤立图片只报告，不自动全量删图。

## 6. 浏览、编辑、封面与性能

- Music 全部歌曲在同一页，无分页。搜索曲名、艺术家、专辑、厂牌，支持日语罗马字/平片假名匹配。
- Music、艺术家主页/厂牌歌曲复用音乐库顺序、首字母、添加时间、最近聆听、评分排序；Artist/Album 一级列表为库顺序、名字、歌曲数。排序和升降序持久化，见 shared/listSorting、listSortStore。
- 专辑详情固定按碟号/音轨号，左列显示 track，行中不重复专辑封面。未知专辑艺术家显示以厂牌为后备，再显示未知艺术家。
- Tag 有搜索，无歌曲排序选单；详情按 song_tags.sort_order，可拖动持久化。普通 Tag 按名称，Month/Year 按有效年月时间序。
- 侧栏切栏目表示重新进入：清理返回栈/搜索。通过歌曲信息链接跳详情后返回，应保留来源搜索和编辑草稿。重启恢复最近栏目/分类详情，但不恢复搜索词。
- 入库页艺术家/专辑绿色标志和已选 Tag 可跳转，再返回保留草稿；歌曲信息中可跳转字段用下划线和足够点击区域，全屏艺术家/专辑则不加下划线。
- 替换音频随保存提交，可编辑文件名；应真正移动选定文件，成功后删除源位置文件。当前先暂存旧文件，失败恢复；不要改成先不可恢复删除旧文件。两工作树默认选择 Append，但 Windows 尚未提交这一改动。
- 入库后播放会话切到 Music 路径，正在播放的瞬间可继续使用原已加载源；相关入口 migratedAppendSources、playerStore、AudioEngine。
- 播放封面优先读音频内嵌图，失败回退缓存，再占位。已有缓存缺失时，播放可重建；源内嵌图变了但缓存仍存在，不会保证自动覆盖该缓存。
- 专辑共享 `.system/assets/album_pictures` 图片；手动上传可覆盖，后续普通入库不会覆盖已存在的专辑图。无专辑歌曲有独立 song_pictures。
- 艺术家/厂牌没上传头像时，从相关歌曲现有封面随机选图；不另生成 artist_pictures 文件。缓存失效/重新获取后可能换图，不是永久固定随机结果。
- 当前已有列表缩略图内存缓存：目标 96 项/24 MiB，淘汰闲置条目，使用中的引用受保护，因此不是全时硬上限。共享 pending 请求和 IntersectionObserver，释放/失效时回收 URL。
- `useListPlayback` 精确订阅 + memo 行避免进度驱动全列表；封面按实体 ID 失效；编码扫描发布问题增量而不是每次全量查询/克隆/传输。

## 7. 播放、歌词、系统控制

### 播放路径

- 核心是渲染进程 Chromium，不是独立 FFmpeg 播放器。
- 缓冲路径：读文件、decodeAudioData、AudioBufferSourceNode，支持下一首预解码/无缝排程。
- 流式路径：HTMLAudioElement 读取 venas-media URL，可接 Web Audio 分析；无缝关闭、大文件/PCM 预算超限、元数据或解码不适用时走此路径。
- 当前文件预算 128 MiB、PCM 总预算 256 MiB；不要为了完整波形取消限制导致大库内存风险。
- macOS 底层输出与上述缓冲/流式是两个维度。Settings 可选 AVFoundation / AUHAL；默认 AVFoundation，AudioContext latencyHint 为 playback。旧 AUHAL 休眠后固定约 5 秒等待是引入选项的背景，重建上下文不等于能消除底层延迟。

### 队列与进度

- 只有顺序列表循环与随机两种模式；随机是每轮无放回加权打乱，不是每次独立抽取。
- 权重 `w = 1 + 3*d/(d+14)`，d 按本地日历日差；未播放或日期无效为 4。当队列大于一首，新轮首曲不能等于上轮末曲。
- 实际累计听满总时长 60% 时记录本次 last_heard_date；重复片段可累计，暂停/等待/seek 跳跃不计入。
- 双击当前曲目也要从头真实重播并更新来源队列；seekRequest 包含 nonce、trackKey，不能只将 UI currentTime 置零。保留同曲时长使进度条立即可拖。
- 进度条共用 PlaybackProgress：固定数字宽度、等宽补零、横向 18×10px 圆角滑块、淡色未播放轨道；拖动预览与引擎确认位置分开，避免旧值闪回。
- 音频引擎必须处理实际 advancing、暂停、结束和系统休眠恢复，不能以 UI 计时器代替音频时钟。
- 当前仍有 8ms 点击抑制淡变（CLICK_FADE_SECONDS）。历史上多轮无效尝试已回滚，之后用户实测认可过这一方向；不能把现在的短淡变误当全部应删的遗留代码。

### 歌词与全屏

- LRC 当前句高亮并居中；第一句开始前不高亮，定位在视窗约 62% 高度。上下边缘渐隐，无可见硬边框。
- 鼠标可滚动，暂停时不自动拉回；任意带时间戳行都可双击跳转，不要求命中中线。无中线待选高亮、无跳转小圆点。
- 双击的第二次 mousedown preventDefault，保留普通拖选复制。歌词跟随/人工浏览/暂停浏览由 reducer 管理。
- 当前源码自动返回为 4000ms；历史要求为 5 秒，差异单列在第 12 节，未在本次更改。
- 全屏封面、歌名、艺术家、专辑维持左对齐；长曲名最多两行，艺术家/专辑过长可悬浮往返滚动。当前标题提示与滚动延迟都为 1500ms，历史要求曾为 2000ms。
- 全屏控制在进度上方；进度右侧音量在三个点左侧。底栏当前右侧是音量、三点信息、队列，不能按更早顺序擅自恢复。

### macOS 媒体控制

- main 通过 MPRemoteCommandCenter / MPNowPlayingInfoCenter 接收耳机/系统媒体命令，AudioEngine 同步 store 和 Now Playing。
- 历史仅注册 globalShortcut MediaPlayPause 的尝试没有完整解决线控，可能同步触发后台播放器；用户最后确认原生系统媒体方案可用。不要重新叠加旧快捷键绕行方案。
- 用户曾录制暂停/seek 的“啪”声并实测，修复有效性需要听感验证，不能仅以类型检查通过宣称无声。

## 8. 无歌词可视化与近期 main 更新

- 无歌词显示频谱、可 seek 的波形、GENRE/MOOD 和 DYNAMIC/LEVEL/SAMPLE RATE 三栏；不加入 BPM，不加位深第四栏，不显示可视化悬浮解释。
- DYNAMIC 当前是峰值/RMS 的 crest factor，单位 dB，不是整曲响度范围算法；LEVEL 是 RMS dBFS，不是 LUFS 或声压 dB。两者每 400ms 更新，不能用标签替代算法。
- 状态为 PAUSED/PLAYING/LOADING（原 WAITING 已替换），PLAYING 提亮；Genre/Mood 可导航。
- main `0f35bcf`：右侧可视化尺寸不再取决于左侧实际标题高度，上缘与封面对齐，下缘固定到双行标题的信息区基线；小/矮窗口另有适配。
- 切歌波形先向中线收拢，匹配新曲目内容后上下展开；快速切换可取消，按曲目和 contentVersion 防止旧结果串入。
- 封面、标题、艺术家、专辑和可视化数值有渐变；GENRE/MOOD/DYNAMIC/LEVEL/SAMPLE RATE 标题与分割线固定，不随切歌淡出。数值每 400ms 更新不逐次播放整段切歌动画。
- 共享 PlaybackFade 约 120ms 淡出、240ms 淡入，支持 reduced-motion。全屏已复用 VolumeControl。
- 仍存在明确限制：缓冲路径有整首 640-bin 波形；流式只累计播放经过的部分。等待动画结束也不会得到整曲波形。后台整文件波形分析只是建议，没有实现，不要声称此差异已解决。

## 9. 工具：Playlist、NCM、标签回写

### Tag Playlist

- 手动生成全部 Tag 到 `Music/Playlist/<类型>/<Tag>.m3u`，当前扩展名仍为 `.m3u`，不是 `.m3u8`。
- UTF-8 内容、相对路径、Tag 内 sort_order 顺序（相同值按 song_id）。音乐库扫描不将 Playlist 子目录作为音频扫描范围。
- 同一只读事务抓取 Tag/歌曲/关联快照，不重新解析音频。生成前检查音频关联，缺失时列出并询问继续，继续则跳过缺失项。
- 在同一 Music 目录的 `.Playlist.generating-*` 完整生成并验证，再替换旧目录；替换失败恢复 `.Playlist.backup-*`。每次完整重建，旧已删除 Tag 不遗留。
- 结果区分类型数、歌单数、独立歌曲数、重复计入的歌曲条目数、跳过项，并可打开目录。

### 网易云导入

- Settings 选择下载目录；Append 右上角按钮导入，只处理根层，不递归。
- NCM 成功解码并导入 Append 后才删除源 NCM；根层 MP3/FLAC/LRC 移动到 Append。音频失败保留源文件与相关歌词，继续处理其余项。
- 新增音频以类似歌曲信息的弹窗展示，不把歌词当新增歌曲展示。
- main 工具为 `.system/tools/ncmdump`；Windows 分支为 `ncmdump.exe`，工具二进制须匹配平台。

### 音频标签回写

- Tools 一键写入原音频；任务在主进程运行，实时进度跨页面保留，停止请求会等当前歌曲完成。
- 支持 FLAC、MP3、WAV、Vorbis OGG、M4A；扫描可识别 AAC/APE 不代表写入器支持。OGG 不含 Opus、链式、多逻辑流等情况。
- 在数据库快照对应的导出值中计算 metadata_hash；file_hash 是完整文件 SHA-256。只听歌通常不改变文件内容哈希；改标签、封面、音频或换文件会改变。
- `audio_tag_write_state(song_id, status, metadata_hash, file_hash, writer_version, error_info, file_size, file_mtime_ms, file_ctime_ms)`；没有 file_revision、started_at、succeeded_at。status 为 pending/writing/succeeded/failed。
- 标签写入任务并行核对（4 路），实际写入仍串行；文件指纹 size/mtime/ctime 命中时跳过完整读取。旧库启动时通过 `ALTER TABLE` 无损补上指纹列。
- 仅 status=succeeded 且导出元数据哈希、写入规则版本匹配时，再比较文件 size/mtime/ctime 指纹；指纹相同直接跳过，不读取文件内容。指纹缺失或变化时回退完整 SHA-256；旧记录首次哈希确认后会补写指纹。当前 AUDIO_TAG_WRITER_VERSION 为 `1-tdrc-grp1`。中断/不确定成功必须重试。
- 哈希不是数据库整行：不影响导出字段的变更不一定触发；Tag 变化若影响 Genre/Mood/Work/Theme 导出值会触发。更改写入语义应考虑提升 writer_version。
- 一般字段数据库空则保留文件旧值。因此删掉所有 Mood 后，重新处理也不等于清空旧 MOOD；这是当前空值规则，不应误报为哈希失效。
- 两个清空例外：数据库无专辑，清空文件 ALBUM 与 ALBUMARTIST；有专辑但无专辑艺术家，也清空 ALBUMARTIST。日期按原精度写，不造月日。
- 歌曲艺术家按顺序、不论角色/feat 拼接；其他多值用无空格 `/`。写歌词保留 LRC 时间戳和换行。评论来源是 song_info.comment，不是 song_tags.comment。

| 信息           | FLAC / Vorbis OGG      | MP3 / WAV ID3v2.4      |
| ------------ | ---------------------- | ---------------------- |
| 标题 / 艺术家     | TITLE / ARTIST         | TIT2 / TPE1            |
| 专辑 / 日期      | ALBUM / DATE           | TALB / TDRC            |
| 曲目           | TRACKNUMBER            | TRCK                   |
| 碟号 / 总碟数     | DISCNUMBER / DISCTOTAL | TPOS，例如 1/2            |
| Genre / Mood | GENRE / MOOD           | TCON / TMOO            |
| 专辑艺术家        | ALBUMARTIST            | TPE2                   |
| 厂牌 / Work    | LABEL / WORK           | TXXX:LABEL / TXXX:WORK |
| Theme 分组     | GROUPING               | GRP1                   |
| 歌词 / 评论      | LYRICS / COMMENT       | USLT / COMM            |
| 专辑类型         | RELEASETYPE            | TXXX:RELEASETYPE       |

GRP1 是用户确认的兼容扩展；ID3 官方内容分组帧为 TIT1，不能称 GRP1 为官方标准帧。TDRC 在 Mp3tag 中对应 YEAR，早期 TDRL 测试不是最终方案。M4A 使用 ©nam/©ART/©alb/©day、aART、©wrk、©grp、©lyr、©cmt、trkn/disk，LABEL/MOOD/RELEASETYPE 使用 com.apple.iTunes 自由字段，精确映射看 `scripts/audio-tag-writer.cpp`。

评论最终规则（替代早期“comment 始终清空”）：

- MP3 仅清理含字面量 `163 key` 的 COMM/ID3v1 comment；DB 评论非空则 UTF-8 COMM（und、空描述）覆盖 COMM。
- FLAC 仅清理含 `163 key` 的 DESCRIPTION；DB 评论非空覆盖 COMMENT。DB 评论空或纯空白保留普通评论。
- WAV/OGG/M4A 不执行该 `163 key` 清理；网易云导入的清理是另一职责，不能直接套用。

安全流程：同目录 `.venas-tag-write-<songId>` 暂存，保留旧文件硬链接，写副本、校验标签及音频/封面未变、fsync、rename 替换、提交后校验，再记 succeeded。未知暂存内容拒绝自动删除；必要时留 original.bin 供恢复。拒绝符号链接、已有多硬链接等不安全源。

文件属性限制：代码恢复 mode、atime/mtime，但替换 inode 未恢复 birthtime，所以不能保证创建时间不变；后续哈希读取也可能再影响 atime。FAT/exFAT 的硬链接限制、Windows 正在播放时替换行为仍需实机验证。历史 macOS 播放中写入，用户反馈无中断，但这不是所有格式/平台的保证。

## 10. Inspect 与编码检查

- 左下分三项：Tools（Playlist/音频标签）、Inspect（音乐库检查/数据库终端/编码检查）、Settings（播放与存储）。
- 检查项含缺失音频、缺失缩略图（先重建再列失败项）、未关联图片、无歌曲专辑、无歌曲艺术家/厂牌、重名艺术家/厂牌。空记录结果可经用户确认清理；`.DS_Store` 不当作孤立图片。
- `audio_integrity_scan_state(song_id, status, file_hash, scanner_version, error_info)` 存编码检查状态；启动注册 IPC 时清空，结果只服务当前运行周期。
- 同一次应用运行中，仅 status=ok 且文件哈希/规则与解码器版本一致才跳过。problem/scanning/failed 下一次重扫，不永远缓存问题。
- 扫描流式解码，不保存整首 PCM。主进程发布进度计数与 issueChanges 增量；新订阅取完整快照。
- FLAC 有可信 STREAMINFO 时，PCM MD5、采样数与完整解码成功一并通过，可抑制尾部多余数据造成的诊断；未知/全零 MD5 不能假装通过。
- 已识别的内嵌封面图片尺寸提示可忽略；M4A `stream 0, timescale not set` 仅在确认封面与音频时间信息条件符合时过滤，不是无条件屏蔽该错误。
- 以前库内多首 FLAC 报 invalid sync code/header，不能直接归因于回写；需要区分尾部垃圾、音频实际损坏、封面流诊断。工具无法运行/未完成与文件有问题必须区分。

## 11. Windows 分支差异与构建验证

`feat/windows-support` 的 `8f38975` 已实现、但未 Windows 实机验证：

- 删除 macOS Now Playing/媒体按键/耳机线控的原生模块、构建与 IPC/渲染订阅，不移除应用内控制、空格或休眠逻辑。
- Windows 原生标题栏最小化/最大化/关闭，深色主题；保留系统窗口行为。
- 新 `src/main/databaseTerminal.ts`：优先 `.system/tools/sqlite3.exe`，再 PATH；用 PowerShell 独立交互终端运行数据库。通过环境数据传路径，不拼接用户路径进命令源码。better-sqlite3 不提供 sqlite3.exe。
- `.system/tools/ncmdump.exe`；外部进程隐藏控制台，正确报告缺失工具。
- `tests/windowsSupport.test.ts` 和 `node scripts/test-node.mjs windows-support`。
- 未包含 main `0f35bcf` 的近期可视化、PlaybackFade、全屏音量等更新。不能认为两个分支功能完全同步，也不要直接用整个 Windows 旧树覆盖 main。

构建基本流程：先按当前分支 README 安装 Node LTS、工具链，`npm ci`，再 `npm run typecheck` / `npm run dev`。macOS 标签构建需要 TagLib/pkg-config 与 Xcode Command Line Tools；Windows 标签工具依赖 MSYS2 UCRT64/TagLib，原生 npm 包可能需要 C++ Build Tools/Python。

```sh
# 编译后运行，仍非独立安装器
npm run build
npx electron .

# macOS Apple Silicon 打包（Intel 改 --x64）
npx electron-builder --mac dmg --arm64 --publish never

# Windows x64 本机打包；先在该机完成 npm run build
npx electron-builder --win nsis --x64 --publish never
```

`predev/prebuild` 会构建标签写入器、检查器；main 还会构建原生媒体模块。不要通过删除这些步骤让命令“表面成功”。新机器不能复用 Mac node_modules 或原生二进制。

本次可核对到的相关测试入口（选择性执行，不是在本文生成时已经运行）：

```sh
npm run typecheck
npm run test:playback
npm run test:playlist
npm run test:artist-ingest
npm run test:artist-aliases
npm run test:covers
npm run test:thumbnails
npm run test:lists:ui
npm run test:visualization:ui
npm run test:audio-integrity
npm run test:audio-tags:task
node scripts/test-node.mjs list-sorting
node scripts/test-ui.mjs tests/fullPlayerVisualizationUi.tsx --app-styles
```

其他标签格式/故障、成员、表单、列表排序 UI 用 `package.json` 和 `scripts/test-node.mjs` 对照选取。测试可能依赖已构建 worker 与 resources；先看测试入口，不把缺工具当业务回归。

历史验证记录：此前 main 的类型检查、构建、可视化/全屏相关 UI 测试曾通过；Windows 改动曾在 Mac 做类型检查、electron-vite build、3 项 Windows 配置测试、41 项播放测试及 2 项历史/1 项格式测试和隔离主视图 UI 检查。它们不是本次重新执行结果，更不是 Windows 实机验证；接手者应按当前 checkout 重跑相关项。

## 12. 已知差异、遗留与不能误判的历史

以下为 2026-11-26 快照；第 13 节记录了 2026-12-09 的新状态：

| 项目          | 当前代码 / 待确认                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------ |
| 歌词返回等待      | 历史要求 5 秒，SyncedLyrics 当前 4000ms；不知是否后续手动调整，需询问后再改                                                            |
| 长文本延迟       | 历史要求最终 2000ms，FullPlayer 当前标题提示与艺术家/专辑滚动均 1500ms                                                             |
| 曲名省略号前空格    | 艺术家/专辑自定义 ` ...`，标题用原生 line-clamp，不能保证标题满足历史空格要求                                                             |
| 厂牌同名新建      | LabelPicker 传名称、后端匹配，尚不能宣称实现与 ArtistPicker 一样的显式同名新实体选择                                                      |
| 文档旧链接       | 已修复（2026-12-09）：README 已指向 docs/field-mapping.md；architecture 已移除已删规划文档及旧映射条目 |
| README 排序说明 | 已修复（2026-12-09）：README 已列出最近聆听/评分 |
| 流式整曲波形      | 未实现后台全文件分析，播放到哪才补哪里的波形仍属当前限制                                                                                 |
| 创建时间        | 标签原子替换未保证 birthtime 保留                                                                                       |
| Windows     | 部分验证（2026-12-09）：NCM 工具路径、windowsHide、数据库终端、暗色系统标题栏已实现；标签写入/播放中替换/安装器仍待实机回归；main 视觉改动已通过重建分支带入 |

历史方案的最终状态：

- 不恢复“删除别名 artist，把显示名塞进 artist_credit”的第一版；当前是两个 artists 外键关联。
- 不恢复全屏拖拽下拉、拖拽横线、歌词中线选择点、仅双击中线句跳转、自动待选行提亮。
- 不恢复 TDRL 作为日期最终方案、COMMENT 无条件清空、或把 MP3 GRP1 说成官方 TIT1。
- 曾经回滚过早期封面缓存尝试，但后来已加入现有有界 thumbnailCache；不能因为旧的“回滚缓存”消息把当前实现删除。
- 曾经回滚过平滑播放条样式/seek 尝试，当前仍有平滑显示和独立 seek 预览；应按现代码回归，不做整文件历史回滚。
- 曾撤回早期解码扫描构想，后来已正式实现 Inspect 扫描；不要据更早拒绝删除现有功能。
- 对暂停/seek 电声曾数次失败撤回，后有用户认可的短淡变；对耳机线控早期失败方案已被原生媒体方案替代。

## 13. 2026-12-09 Windows 迁移更新

- 当前开发目录为 `C:\Coding\VENAS-Music-Library`；实际音乐/系统根目录为 `C:\Users\VERSTA\Music\VENAS`，`music.db` 与 `ncmdump.exe` 位于其 `.system` 下；`sqlite3.exe` 位于 `C:\Path\sqlite` 且已在 PATH 中。
- 本地 `feat/windows-support` 已基于当前 `main` 内容重建，旧的 `8f38975` Windows 提交不再作为分支内容使用；本次提交后强制更新远程同名分支。
- 已补 Windows NCM 工具路径：Windows 读取 `.system/tools/ncmdump.exe`，macOS 仍为 `ncmdump`；NCM 解码进程使用 `windowsHide`，失败提示包含实际工具路径。
- 新 `src/main/databaseTerminal.ts`：Windows 优先 `.system/tools/sqlite3.exe`，其次从 PATH 查找；通过环境变量和 PowerShell `Start-Process` 打开独立终端，避免把路径拼进命令源码。macOS 仍使用 Terminal/osascript。
- Windows 使用隐藏标题栏 + 透明 `titleBarOverlay`，原生最小化/最大化/关闭按钮直接叠在应用顶栏上；顶栏为按钮预留 32px，并在 `win32` 下设置 `nativeTheme.themeSource = 'dark'`。macOS 保留 `hiddenInset` 与 Now Playing。
- 网易云导入同时处理选定目录及其 `VipSongsDownload` 子目录的根层文件；两处根层的 `.txt` 说明文件会在导入前自动删除，结果弹窗显示清理数量。
- Append 无内嵌封面的 MP3/FLAC/WAV/M4A 支持单击空白封面选择图片写入：临时副本写入并校验音频哈希后原子替换，只重新读取该条。封面写入不依赖入库数据库。
- 当前 Windows `ncmdump.exe` 不支持 `--output`，只接受输入文件并在源文件旁输出。导入会先把 NCM 复制到 `.system/tools/.venas-ncmdump-*` 临时目录（有本地封面时写入补丁副本），直接执行 `ncmdump <副本>`，再移动解码结果，避免污染网易云下载目录。临时目录不能以 `.ncmdump-` 开头，否则该工具会误认成批处理目录并改写到不存在的 `.flacdump-*`。
- 系统目录切换不再拒绝已有 `.system`：数据库健康时直接接管，保留旧系统目录作为备份；只有目标没有 `.system` 时才复制当前系统数据创建新目录。
- 开发模式下切换音乐/系统目录不再调用 `app.relaunch()`：electron-vite 的渲染服务器会随旧进程退出，重拉会得到没有页面的 VENAS。现在开发模式退出并提示重新运行 `npm run dev`；打包版仍自动重启。
- 已加 `app.requestSingleInstanceLock()`：第二个进程直接退出，第一个进程通过 `second-instance` 恢复并聚焦已有窗口；打包版自动重启前先释放单实例锁，避免新进程拿不到锁。
- 已更新 `README.md` 与 `docs/architecture.md` 的过期条目：修正标签映射链接、歌曲排序说明、`ncmdump.exe`/`sqlite3.exe` 工具位置，以及已删除文档和缺失源码/测试条目。
- 本次已执行：`npm run typecheck` 通过；`npm run test:windows-support` 5 项通过。未执行：真实 NCM 解码、数据库终端窗口点击验证、Windows 标签写入/播放中替换、Windows 安装包打包。
- `package.json` / `package-lock.json` 保留 Windows 下 `npm install` 产生的 `allowScripts` 与依赖锁定更新；`tsconfig.*.tsbuildinfo` 为本地构建产物，已删除并继续由 `.gitignore` 忽略。

