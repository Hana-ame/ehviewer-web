# EhViewer PWA

纯前端 Progressive Web App (PWA)，基于 [Hana-ame/EhViewer](https://github.com/Hana-ame/EhViewer/) 的代理后端协议与 Material Design 2 经典操作习惯全面复刻。零构建依赖，原生 ES Modules + Service Worker + 完整自动化测试套件。

## 核心特性

### 1. 完整对接 `Hana-ame/EhViewer` 后端协议
- **主代理端点**：默认对接 `https://ex.4545810.xyz`（可在设置页随时修改）。
- **动态 `/endpoint` 热更新**：启动时按 `EndpointUpdater.kt` 协议请求 `https://ex.4545810.xyz/endpoint`，并对主/备域名执行 `HEAD` 探活与自动切换。
- **缩略图直连（不使用第三方代理）**：`Service Worker` 与前端图片层均直接按原始地址加载缩略图（`referrerPolicy="no-referrer"`），不内置任何第三方图片代理。
- **浏览器 CORS 兼容 + 演示模式**：支持配置自定义 CORS 代理前缀（例如 Cloudflare Worker `https://your-worker.workers.dev/?url={url}`），并内置可切换的离线演示模式以便零网络体验全部 UI 与阅读器功能。

### 2. EhViewer 经典 Material Design 2 操作习惯
- **左右双侧抽屉**：左边缘右滑打开主导航（首页/订阅/热门/排行榜/收藏/历史/下载/设置 + E-Hentai/ExHentai 切换），右边缘左滑打开**快速搜索**侧栏。
- **悬浮搜索栏 & 展开面板**：10 分类色块切换、高级搜索位掩码 (`f_sh`/`f_sto`/`f_sfl`/`f_sfu`/`f_sft`)、最低星级、页数范围、本地图片 SHA-1 以图搜图、搜索历史。
- **列表 / 网格 / 瀑布流三视图** + 悬浮刷新/日期跳转 FAB + 卡片长按/右键菜单（立即阅读、本地收藏、离线下载、相似画廊、上传者搜索、复制画廊链接、在浏览器打开原站、从浏览历史移除）。
  - **首页瀑布流（Waterfall）**：默认视图；`src/core/waterfall.js` 按容器宽度与缩略图大小（小/中/大）计算列数，按缩略图真实宽高比（缺失时按 gid 取确定性比例）与标题行数估算卡片高度，把卡片依次流入当前最矮列（`eh-gallery-waterfall` / `eh-masonry-col` / `eh-card-wf`），窗口尺寸变化自动重排。
  - **无限滚动**：列表页每页渲染后挂载 `IntersectionObserver` 哨兵（`rootMargin: 600px`）与「加载更多」按钮，滚到底自动拉取 `next` 游标并追加卡片（瀑布流保留既有列与高度累计）；末页显示「已全部加载」。翻页用 builder 副本，刷新/切视图仍回到查询第 1 页；切视图直接重排已加载卡片，不重新请求。
  - **启动页**：设置里可选冷启动打开 首页 / 订阅 / 热门 / 排行榜（对应 EhViewer `launch_page`）。
- **详情页**：封面、元数据、评分弹窗、内置中文标签翻译 (`EhTagTranslation`)、评论与发评、雪碧图/大图预览网格；超过 20 页的画廊可点「加载更多预览」按 `?p=N` 继续拉取后续预览组。收藏夹只保留本地收藏（`AppStore.localFavorites`，一键收藏/移出）。
  - **预览网格对齐 EhViewer**：`previewNum`（0–200，默认 60，0=不显示）控制详情内嵌预览数量，`previewSize`（1–10，默认 3）按 `40px × N` 设置预览格宽（与 `Settings.previewSize` 一致）。
  - **全屏预览页（复刻 `GalleryPreviewsScene`）**：点击任意预览进入全屏编号预览网格，滚到底自动/手动加载后续预览组，工具栏「跳转」弹出滑块 + 页码输入框跳到第 N 页并高亮目标格，点预览格直接打开阅读器到该页，`Esc` 或 ← 返回。
  - **评论设置**：`showGalleryComments` 可整体隐藏评论区；`commentThreshold`（默认 -101 禁用）隐藏分数 ≤ 阈值的评论并提示隐藏条数（对应 EhViewer `comment_threshold`）。
  - **下载链接与分享**：详情页展示 Torrent 种子（含数量）与 Archive 归档下载按钮、「🌐 原站」与「🔗 分享链接」（Web Share API，回退复制链接）；详细信息弹窗补充 Torrent / Archive 地址。
- **全屏阅读器**：支持 **右→左 (日漫)**、**左→右**、**上下条漫**、**双页跨页** 四种模式；3 区点击热区（自适应 RTL/LTR）、双击缩放、键盘快捷键 (`←`/`→`/`Space`/`R` 换节点重载/`+`/`-`/`0`/`F` 全屏/`S` 保存本页/`Esc`)、RTL 进度滑块、WakeLock 屏幕常亮、阅读进度自动续读。
  - **保存本页**：HUD「💾 保存本页」与 `S` 键下载当前页图片（CORS 受限时回退新标签打开原图）；`F` 键切换全屏。
  - **屏幕方向（`screen_rotation`）**：设置可选 系统默认 / 竖屏 / 横屏 / 自动旋转，进入阅读器时按 Screen Orientation API 尝试锁定、退出时释放。
  - **列表阅读进度**：已读画廊在卡片缩略图底部显示进度条（悬浮提示「已读至 x/y 页」），列表模式额外显示文字进度。
  - **阅读器设置（对齐 EhViewer `read_settings`）**：默认页面缩放 (`page_scaling`)、开页位置 (`start_position`，影响缩放时对齐/变换原点)、阅读背景黑色/白色/灰色 (`read_theme`，HUD 内可循环切换)、打开阅读器时全屏 (`reading_fullscreen`)、自动翻页间隔 (`turn_page_interval`，HUD 一键启停，0=关闭)、自定义屏幕亮度与亮度滑块 (`custom_screen_lightness` / `screen_lightness`，通过 `#reader-dim` 遮罩实现)。
  - **阅读状态栏**：可按开关组合显示「当前页/总页数 · 时钟 · 电量（Battery Status API）· 本页停留时间」，每秒刷新；HUD 底部新增亮度滑块、自动翻页、阅读背景三个控件。
  - 任意页数都能读：详情页只内嵌前 20 页预览，第 21 页起通过 `PreviewCache` 按 `?p=N` 预览分组解析每页的 pageUrl / pToken（同 `SpiderQueen.getPTokenFromInternet`）；已知 showKey 时优先走 `showpage` JSON API，失败回退 `/s/<pToken>/<gid>-<n>` 页面。
  - 条漫模式：`IntersectionObserver` 懒加载 + 占位高度、滚动同步当前页/进度/滑块/hash、切换模式或跳页自动定位，其余模式预加载相邻页图片。
- **PWA 离线能力**：支持安装到桌面、App Shell 离线启动、画廊整本离线缓存至 Cache API（下载记录保存每页 `imageUrls` 清单，可断点续传），离线阅读直接读缓存清单、完全不依赖网络；设置/收藏/历史/过滤规则 JSON 导入导出。
  - **下载管理**：下载可随时暂停/继续/重试、单条删除（同步清理对应缓存）、「清空全部」；下载页顶部汇总本数/页数/缓存张数/占用大小，并可一键申请持久化存储 (`navigator.storage.persist`) 防止浏览器自动清理离线内容。
  - **图片抓取策略**：不使用任何第三方 CORS 图片代理。离线下载先直连 `fetch(url, { mode:'cors', credentials:'omit', referrerPolicy:'no-referrer' })`：图片源自身回 `Access-Control-Allow-Origin` 时读到真实字节写入缓存（占用统计与 ZIP 导出可用）；源站不允许 CORS 时回退直连 `no-cors`（与 `<img>` 同路径，opaque 响应仍可离线上图，但 JS 读不到字节，`bytes` 记 0，`via:'opaque'`）。
  - **不再提供「导出 ZIP」按钮**：因为没有第三方 CORS 代理后，hath.network 等不给 ACAO 的图源只能存成 opaque（JS 读不到字节、占用统计记 0），无法离线打包成 ZIP；为免误解，下载列表已移除该按钮与页面侧 `export.js` / `zip.js` 接线（模块文件暂留作工具库）；`sw.js` 预缓存与 `.eh-dl-export` 样式残留也已清理。
  - **下载设置（对齐 EhViewer `download_settings`）**：并发下载数 `downloadThread`（1–8，工作池并发）、下载延时 `downloadDelay`（毫秒，避免限流）、下载超时 `downloadTimeout`（秒，`AbortController` 中断单张图片请求）、预载图片页数 `preloadPages`；「清理冗余」(`clean_redundancy`) 删除离线缓存中已不被任何下载清单引用的图片。
- **设置页对齐 EhViewer 分组**：后端配置 / Cookie / 首页与列表浏览（启动页、默认视图、列表与网格缩略图大小、缩略图显示标题、显示页数、显示评论、评论阈值、预载页数、详情预览数量 `preview_num`、预览大小 `preview_size`）/ 外观与阅读习惯 / 阅读器（含屏幕方向 `screen_rotation`）/ 下载（含「全部继续」恢复可续传任务）/ 隐私（清除本机搜索历史、图案保护 `security`）/ 关于（版本、作者与上游、源码、问题反馈）/ 黑名单过滤器 / 数据备份。
  - **图案保护（Pattern Lock）**：设置 → 隐私可绘制 3×3 解锁图案（至少 4 点，两次确认；只保存 SHA-256 哈希，源码见 `src/core/pattern-lock.js` 与 `src/ui/pattern-lock-view.js`）；下次启动显示全屏锁屏，绘制正确图案解锁，输错提示并允许重试；「忘记图案」可经确认后清除本机全部数据解除锁定。
- **收藏 / 历史 / 下载增强**：本地收藏支持关键字搜索（标题、日文标题、上传者、标签、备注）与排序（最近收藏 / 评分 / 页数 / 标题）；浏览历史支持搜索与匹配计数；下载页支持按状态筛选（全部 / 下载中 / 已暂停 / 已完成）与「全部继续 (N)」一键恢复暂停任务；列表/网格/瀑布流卡片显示阅读进度条。

### 3. 多分支 EhViewer 操作习惯复刻（Round 6：彩E / Epix 绿E MOD / SXJ 绿E + nhentai 借鉴）
- **卡片增强（nhentai 风格）**：画廊卡片左上角显示语言角标（中/日/英…）；标题下显示最多 3 个标签 chip（受 `thumbnailTags` 开关控制）；右上角心形快捷收藏按钮（🤍/❤️，一键加入/移出本地默认收藏夹，`quickFavoriteButton`）；左下角快捷离线下载按钮（⬇，未下载且未读时显示，`quickDownloadButton`，对应 Epix 绿E MOD 列表「直接下载」）；阅读进度条与文字按进度由红到绿渐变（Epix）。
- **主题色（彩E / EhViewer-Overhauled 风格 MD3）**：设置 → 外观可选 8 套主题色（teal / purple / blue / green / orange / pink / red / indigo，默认 teal），实时切换 `--primary` 系列 CSS 变量与 `data-accent`。
- **下载列表增强（Epix + SXJ）**：下载页工具栏支持排序（添加顺序 / 标题 / 页数 / 已下载页数 / 完成进度，`downloadSort`）与「批量选择」模式（全选/取消全选、开始所选、暂停所选、删除所选并确认）；进入批量后每张下载卡显示复选框。遇到 509 / IP 封禁（带宽耗尽、Sad Panda、temporarily banned 等）自动停止所有正在进行的下载任务并提示，所有任务标为已暂停，对应 Epix 绿E MOD「509 停止下载全部」。
- **阅读器增强（nhentai + Epix）**：顶部工具栏新增页码输入框（输入页码回车/失焦即跳转）；「⚙ 阅读设置」底部快捷面板可即时切换 页面适配 (Page Fit) / 阅读方向与布局 / 预加载页数（含 0=关闭，`preloadPages` 支持 0–10）/ 阅读背景；读到最后一页继续翻页或自动翻页到末页时，可自动打开下一本画廊（`autoOpenNext`，按下载队列或当前列表顺序取下一本，仅 `replaceState` 不重复打开）。
- **详情页增强（SXJ）**：点击标题复制画廊标题；点击封面打开大图弹窗（`#cover-dialog-img`）；存在阅读进度时显示「↺ 重置进度」（`clearReadingProgress`）；评论支持黑名单用户名（`commentBlacklist`，换行/逗号/分号分隔，忽略大小写，与分数阈值叠加，并在评论区提示按阈值/黑名单隐藏条数，逻辑见 `src/core/comment-filter.js`）。
- **Cookie 剪贴板导入（SXJ）**：设置 → Cookie 新增「📋 从剪贴板导入 Cookie」，解析 `ipb_member_id` / `ipb_pass_hash` / `igneous`（`src/core/cookies.js` 的 `parseCookieString` / `extractEhCookies`，兼容 `Cookie:` 前缀、引号、换行分隔）。
- **历史记录数量**：设置 `historySize`（20–1000，默认 200）控制浏览历史上限，超出自动裁剪。
- **存储与缓存**：状态存储升级为 `ehviewer_pwa_state_v3`（未发布，不做旧数据兼容）；Service Worker 缓存升级 `ehviewer-shell-v8`（App Shell 新增 `src/core/cookies.js`、`src/core/comment-filter.js`）。

### 4. Round 7：阅读器拖拽 / 预加载 / 下载增强 / 移动网络提醒
- **图片放大后可拖动**：阅读器放大（倍率按钮 / 双击 / `+` `-`）后，可在页面上用鼠标或手指拖拽平移缩放后的图片；平移范围按 `startPosition`（center / 四角）与舞台尺寸做边界钳制，不会拖出视口；拖拽结束会拦截一次误触点击（不会误翻页/误切 HUD）；翻页、切换阅读模式/缩放模式时自动重置缩放与平移。
- **预加载后面 x 张图片**：设置 → 首页与列表「预加载后面 x 张图片 (preload_image)」与阅读器「⚙ 阅读设置」均可设置 0–10 张（0=关闭）；普通模式与上下条漫模式都会在当前页之后预加载 x 张（并保留上一页），通过独立 `Image` 预热浏览器缓存；条漫滚动换页时也会持续向后预加载。
- **下载列表增强（NekoInverter / Epix）**：汇总区新增「全部开始（倒序）」（`download_start_all_reversed`）与「全部停止 (N)」；批量选择条新增「选择已读」「选择已下载」；排序新增 添加时间（旧→新）与 标题（Z→A）。
- **移动网络下载提醒（SXJ 绿E）**：设置新增 `mobileNetworkWarning`（默认开），检测到 `navigator.connection.type === 'cellular'` 时离线下载前弹窗确认是否消耗流量。
- Service Worker 缓存升级 `ehviewer-shell-v9`。

### 5. Round 8：下载管理 / 搜索过滤 / 阅读同步下载（SXJ 绿E + Epix 绿E MOD）

- **下载占用大小 + 按占用大小排序（SXJ）**：离线下载任务累计每页图片字节数并持久化到下载记录 `bytes`，下载卡片显示「· 1.2 MB」等占用大小；排序新增「按占用大小」（降序）。
- **下载页拖拽排序（SXJ）**：设置 → 下载新增 `downloadDragSort`（默认开）；下载列表卡片可拖拽，拖到目标卡片位置即调整顺序并自动切换到「手动排序（拖拽）」模式，手动顺序持久化在下载记录数组中（`AppStore.reorderDownloads`）；关闭设置后卡片不可拖拽。
- **按分类筛选下载内容（SXJ）**：开始离线下载时记录画廊 `category`，下载页工具栏出现 `#dl-category` 分类下拉（只列出当前下载中实际存在的分类），可与状态筛选、排序、批量选择叠加。
- **阅读时同步下载（SXJ）**：设置 → 下载新增 `syncDownloadOnRead`（默认关）；开启后在阅读器打开尚未下载的画廊时自动加入离线下载队列并提示「阅读时同步下载：已加入离线下载队列」（已下载或正在下载的不重复加入）。
- **批量选择增强（Epix 绿E MOD）**：批量条新增「选择以下所有」——从首个已选条目起把其下所有可见条目全选；「选择已读」收紧为至少读过 2 页（阅读进度页码 ≥ 1）才计入已读。
- **搜索关键词过滤换行符（SXJ）**：构建 `f_search` 前通过 `sanitizeSearchKeyword` 直接移除 `\r` / `\n`（普通列表与收藏列表搜索均生效，对应「直接移除换行符而非替换为空格」）。
- **移除第三方 CORS 图片代理（2026-12-27）**：按用户指令彻底移除第三方图片代理；`offline.js` 改为直连 `cors` 尝试 → `no-cors` 回退，`export.js` 不再补抓 opaque 条目，`sw.js` 的 ehgt 缩略图只直连缓存，设置页移除 ehgt 回退开关；Service Worker 缓存升级 `ehviewer-shell-v16`。随后 Round 14b 移除下载列表的「导出 ZIP」按钮及 `app.js` 的导出接线（`exportDownloadZip` / `buildDownloadZip` / `saveBlob`），避免用户误以为 opaque 缓存也能导出。
- Service Worker 缓存升级 `ehviewer-shell-v10`。

### 6. Round 9：搜索补全 / 多标签组合搜索 / 下载搜索 / 归档对话框（SXJ 绿E）

- **搜索输入补全（SXJ）**：搜索框获得焦点或输入时在下方弹出补全建议（`#search-suggest`），合并本机搜索历史与快速搜索关键字（按输入子串过滤，去重，最多 8 条）；点击或回车直接执行普通搜索；支持 `Escape` 关闭、失焦延迟隐藏。
- **多标签搜索组合页面（SXJ）**：搜索面板新增「组合搜索」标签页（`#input-combo-queries`，每行一个搜索条件，自动去重忽略空行），点击开始搜索后并行请求每个条件的首页结果、按 GID 合并去重显示在同一列表页（`app.runCombinedSearch` → `ListSceneController.renderCombinedSearch`）；结果页顶部显示各条件标签（点击可单独搜索该条件）与「N 个条件 · 合并去重后共 M 本」统计，单个条件失败不影响其他条件并在下方列出失败原因。
- **下载页搜索（SXJ 下载搜索控制器）**：下载工具栏新增 `#dl-search` 标题搜索框，输入即筛选当前下载列表（可与状态筛选、分类筛选、排序、批量选择叠加），筛选时保持输入焦点，无结果空状态会显示所搜关键词。
- **下载超时默认改为 10 秒（SXJ 2026/12）**：`downloadTimeout` 默认值 60 → 10 秒（设置页与下载任务读取默认同步调整）。
- **识别被劫持的图片链接（SXJ 2026/12）**：`offline.js` 新增 `isHijackedImageBody`，当直连 CORS 返回的「图片」实际是 HTML/XML 错误页或 JSON 错误载荷时不写入离线缓存、不当作成功，直接回落 `no-cors` 直连；全部失败时返回 `{ ok:false, hijacked:true }`。
- **归档下载对话框（SXJ）**：详情页「Archive 归档下载」不再直接跳转，而是弹出对话框显示画廊名称、页数/大小与配额提示（页面无余额时以站点侧栏配额为准），提供「下载原图归档 (`or=1`)」「下载重采样归档 (`or=0`)」以及「复制链接」。
- **筛选规则本地导入 / 导出（SXJ）**：设置 → 黑名单过滤器新增「导出筛选规则」与「导入筛选规则」；导入支持本应用导出的 `{version, filters:[...]}` / 规则数组，以及 EhViewer 风格 `{title:[], uploader:[], tag:[], tag_namespace:[]}` 映射格式，按 模式+文本 去重后合并入现有规则。
- Service Worker 缓存升级 `ehviewer-shell-v11`。

### 7. Round 10：标签筛选 / 标签高亮 / 收藏夹只保留本地

- **标签筛选（Tag Filter）**：新增 `src/core/tag-rules.js` 规则引擎与设置页「标签筛选与高亮」分组；支持「包含（只显示含该标签）」与「排除（隐藏含该标签）」两种规则，多条包含规则为「或」，排除优先。格式：`namespace:tag` 精确匹配、`namespace:` 匹配整个分类、只写 `tag` 匹配任意分类同名标签；规则应用到首页/热门/搜索/组合搜索/本地收藏列表，列表页顶部显示 `#tag-filter-active-bar` 可单条移除或一键清除。
- **标签高亮（Tag Highlight）**：设置页可添加高亮标签与颜色（可随时改色/启用/删除）；匹配的卡片标签 chip（`eh-lang-badge` / `eh-card-tag`）与详情页 `.eh-tag-chip` 着色并加 `eh-tag-highlighted`（彩色边框 + 半透明底色 + 加粗）。
- **详情标签右键菜单增强**：在画廊详情右键任意标签，可直接「加入包含筛选」「加入排除筛选」「高亮/取消高亮此标签」（原「搜索此标签 / 黑名单过滤 / EhWiki 定义」保留）。
- **收藏夹只保留本地的**：移除 10 个云端收藏槽位 UI 与接口调用——详情页「收藏」按钮改为一键切换本地收藏（不再弹槽位选择框，不调用 `engine.addFavorites`）；收藏页去掉云端槽位标签与云端分页（`FavListUrlBuilder` / `getFavSlotNames` / `FAVORITE_SLOT_COLORS` 均已移除），只展示 `localFavorites`，支持搜索、排序与标签筛选。
- Service Worker 缓存升级 `ehviewer-shell-v12`（预缓存新增 `src/core/tag-rules.js`）。

### 8. Round 11：搜索模式 / 下载排序与进度重置 / 阅读器翻页键 / 站点设置入口

- **搜索模式（EhViewer SearchLayout）**：搜索面板普通搜索标签页新增 4 个模式单选：`普通搜索`、`订阅搜索`（只在 Watched 订阅中搜索）、`指定上传者`（`/uploader/{name}`）、`指定标签`（`/tag/{tag}`），以及 ❓ 搜索模式说明弹窗。指定上传者 / 指定标签模式与 EhViewer 一致只使用输入框关键词、忽略分类与高级搜索条件；快速搜索应用时会同步回填模式单选。高级搜索新增 EhViewer 页数范围校验（`search_sp_err0..3`：最小值 ≤ 1000、最大值 ≥ 10、范围至少 20 页、起止比例 ≤ 0.5），校验失败用 snackbar 提示而不抛出未捕获异常。
- **下载排序扩展**：新增按作者 A→Z / Z→A、按分类 A→Z / Z→A、随机打乱 5 种排序（下载目录排序下拉同步出现），与原有添加时间/标题/页数/已下载页/进度/大小/手动排序并列。
- **下载项「重置阅读进度」**：下载卡在存在本地阅读进度时显示「重置阅读进度」按钮，点击后 `store.clearReadingProgress(gid)` 清除该画廊阅读进度并刷新按钮。
- **设置页站点入口**：设置 → 账号区块补充 `我的标签 (My Tags)`（`{host}mytags`）与 `E-Hentai 网站设置 (UConfig)`（`{host}uconfig.php`）按钮，新标签页打开当前站点对应页面；账号区块标题去掉「云端收藏」字样（收藏夹仅本地）。
- **默认排行榜榜单（`default_top_list`）**：设置页首页分组新增「默认排行榜榜单」下拉（日/月/年/总排行），启动列表页、导航到 Toplist 与点击榜单 pill 时读写该设置并记住用户选择（EhViewer 默认 `15` 日排行）。
- **阅读器翻页增强（`volume_page` / `reverse_volume_page`）**：设置页阅读器分组新增「音量键 / PageUp PageDown 翻页」与「反转音量键翻页方向」开关。开启后支持 `PageUp` / `PageDown`、`Home` / `End`（首尾页）以及浏览器可派发的 `AudioVolumeUp` / `AudioVolumeDown`（`VolumeUp` / `VolumeDown`）按键翻页，默认音量下键=下一页、音量上键=上一页，反转后相反；输入框聚焦时不拦截按键。分页模式（非 Webtoon 且图片未放大）下鼠标滚轮 / 触控板双指滚动也可翻页，320ms 节流，Webtoon 与放大拖拽状态保留原生滚动。
- Service Worker 缓存升级 `ehviewer-shell-v13`。

### 9. Round 12：隐藏当前后端无效的排行榜与站点入口

- **隐藏整个排行榜系列**：当前代理端点未代理 `toplist.php`，日排行（`tl=15`）、月排行（`13`）、年排行（`12`）、总排行（`11`）全部返回无关页面。抽屉导航「排行榜」、热门页顶部榜单切换 pill、设置页「默认排行榜榜单 (`default_top_list`)」、启动页「排行榜」选项全部隐藏；`#toplist` 路由与已保存的 `launchPage='toplist'` 自动回落首页（`TOP_ROUTES` 移除 `toplist`，`normalizeSourceRoute` 回退 `home`）。
- **隐藏 My Tags / UConfig 入口**：经当前代理打开 `/mytags` 返回「月岛 - 匿名版」、`/uconfig.php` 返回无关的「LocalStorage 列表控制器」页面，设置页两个站点按钮及说明一并隐藏。
- 协议层 `LIST_MODE.TOPLIST` / `TOPLIST_SCOPES` 常量保留（供归档和协议单测），不再有任何 UI 入口。
- Service Worker 缓存升级 `ehviewer-shell-v14`。

### 10. Round 13：半颗星渲染 / 预览全部页数 / 离线下载退出

- **半颗星评分显示**：`renderStars()` 改为双层星条（灰色底 `★★★★★` + 按 `rating / 5` 百分比裁剪的 `eh-star-fill`），不再使用字体支持不稳定的 `⯪` 半星字形；4.35 显示 87%、3.5 显示 70%，可精确显示任意半星/小数评分。
- **Gallery 预览加载全部页数**：`preview_num` 只限制首次渲染的预览数量；点击「加载更多预览」后会突破初始上限并持续按 20 页一组懒加载 `?p=n` 预览组，直到 `d.pages`（例如 74 页可完整加载到 74/74），不再卡在默认 60 页。
- **离线下载 / 顶层子页退出**：`goBack()` 在没有 `sceneStack` 时从离线下载/设置/收藏/历史固定返回首页，不再原地重载导致 ← 无反应；从下载页「离线阅读」直接打开阅读器后关闭会回到下载页，不再强制跳详情并触发网络请求。
- Service Worker 缓存升级 `ehviewer-shell-v15`。

### 11. Round 15：搜索框标签输入提示（EhSyringe 风格）

- **内置完整中文标签库**：新增 `data/ehtags.json`（由 `EhTagTranslation/Database` 最新 `db.text.json` 生成，45,278 条标签的紧凑 `[命名空间, key, 中文名]` 列表，sha `33576e65…`，协议 CC BY-NC-SA 3.0），以及 `src/core/tag-cjk-dict.js`（EhSyringe 汉字异体字映射）；Service Worker 预缓存（现为 `ehviewer-shell-v18`），离线可用。
- **标签输入提示引擎**：新增 `src/core/tag-suggest.js`，移植 EhSyringe `suggest` 评分与匹配规则——支持命名空间过滤（`language:chi` / `l:chi`，以及 female/f、artist/a、cosplayer/cos 等别名，也支持中文命名空间 `语言:chi` / `女性：巨乳` 与全角冒号）、英文 key 与中文翻译匹配、中文/日文汉字异体字转换、多词后缀匹配（如输入 `big breasts` 自动命中 `f:"big breasts"`），按命名空间权重和匹配位置/长度评分排序。
- **搜索框弹出中英对照提示**：搜索框输入时在 `#search-suggest` 弹出标签建议：左侧显示「语言：汉语」「女性：巨乳」等中文名，右侧显示英文 key，命中字符用 `<mark>` 高亮；空输入仍显示搜索历史与快速搜索，输入时历史/快速搜索匹配仍排在最前（保留一键搜索习惯）。
- **键盘与插入规则**：↑/↓ 选择候选项、Enter 插入选中标签（不直接发起搜索），点击标签同样插入；插入为 EhSyringe 风格短命名空间（`l:chinese`、`f:"big breasts"`）并自动补空格，可继续输入下一个标签后回车搜索；按住 Ctrl/Meta 时列表显示排除前缀 `- ` 并插入 `-f:"big breasts"` 排除标签；Escape 或失焦关闭补全。
- **测试**：新增 `tests/round15-tag-suggest.test.mjs`（数据完整性、命名空间/分词/异体字、检索评分、插入/排除、懒加载与接线），全套 141 项自动化测试通过；Service Worker 缓存升级 `ehviewer-shell-v18`（移除未使用的 `zip.js` / `export.js` 预缓存）。

## Cloudflare Pages 部署

- **在线地址（自定义域名）**：<https://ehwv.moonchan.xyz/>（Cloudflare Pages 自定义域名 + 自动 HTTPS）。
- **Pages 项目**：`ehviewer-web`，连接 GitHub 仓库 `Hana-ame/ehviewer-web` 的 `main` 分支，push 后由 Cloudflare Pages 自动编译部署。
- **构建配置**：根目录留空，构建命令 `npm test && npm run build`，输出目录 `dist`；Cloudflare Pages 在 Node 22 构建环境中先跑全部自动化测试（141 项），再生成 `dist/`（含 `css/`、`src/`、`icons/`、`data/` 全部运行时文件）并发布。
- **自动部署**：仓库 `main` 分支 push 后由 Cloudflare Pages GitHub 集成自动触发构建部署；自定义域名通过 Pages 项目域名绑定与同账号 CNAME 记录（`ehwv.moonchan.xyz` → `ehviewer-web.pages.dev`，橙云代理）接入。
- **本地构建**：`npm run build` 会清空并生成 `dist/`（仅包含运行时文件：`index.html`、`manifest.webmanifest`、`sw.js`、`_headers`、`css/`、`src/`、`icons/`、`data/`），同时校验 `index.html` 的静态引用与 `sw.js` 的 `APP_SHELL_ASSETS` 是否全部存在。
- **`_headers`**：对 `/sw.js`、`/index.html`、`/manifest.webmanifest` 设置 `Cache-Control: no-cache`，附加 `X-Content-Type-Options: nosniff` 与 `Referrer-Policy: strict-origin-when-cross-origin`。
- GitHub Pages（`https://hana-ame.github.io/ehviewer-web/`）仍由 `.github/workflows/deploy.yml` 保留自动部署。

## 本地运行与测试

需要 Node.js 18+（无需 `npm install`）：

```bash
# 运行全部自动化测试（PWA规范、Service Worker、后端协议、解析器、阅读器、端到端HTTP服务）
npm test

# 启动本地静态服务器体验 PWA
npm run serve
# 打开 http://localhost:8080
```
