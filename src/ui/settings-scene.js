/* Settings Scene: Backend endpoints (ex.4545810.xyz / ex.moonchan.xyz), /endpoint probe, CORS proxy, Cookies, Theme, EhFilter */

import {
  ACCENT_COLORS,
  DEFAULT_PROXY_ENDPOINT,
  LAUNCH_PAGE_OPTIONS,
  PRESET_ENDPOINTS,
  READER_START_POSITIONS,
  READING_MODE,
  READ_THEME_OPTIONS,
  SCALE_MODE,
  SCREEN_ROTATION_OPTIONS,
  VIEW_MODE_META,
} from '../core/constants.js';
import { FILTER_MODE } from '../core/filter.js';
import { extractEhCookies } from '../core/cookies.js';
import { escapeHtml, showSnackbar } from './components.js';
import { openPatternDisable, openPatternSetup } from './pattern-lock-view.js';

export class SettingsSceneController {
  constructor({ store, filter, endpointUpdater, onThemeChange, onAccentChange = null, onEndpointChange, onCleanRedundancy = null, onSearchHistoryCleared = null, onSecurityChanged = null }) {
    this.store = store;
    this.filter = filter;
    this.endpointUpdater = endpointUpdater;
    this.onThemeChange = onThemeChange;
    this.onAccentChange = onAccentChange;
    this.onEndpointChange = onEndpointChange;
    this.onCleanRedundancy = onCleanRedundancy;
    this.onSearchHistoryCleared = onSearchHistoryCleared;
    this.onSecurityChanged = onSecurityChanged;
  }

  render(root) {
    const s = this.store.state.settings;
    const activeEp = this.store.getActiveEndpoint();
    const launchPage = LAUNCH_PAGE_OPTIONS.some((o) => o.id === s.launchPage) ? s.launchPage : 'home';
    root.innerHTML = `
      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>Hana-ame/EhViewer 真实后端配置</span></h3>
        <div class="eh-setting-row" style="flex-direction:column;align-items:stretch">
          <label for="set-endpoint"><strong>主代理端点 (默认 ${DEFAULT_PROXY_ENDPOINT})</strong></label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            ${PRESET_ENDPOINTS.map(
              (ep) => `<button type="button" class="eh-pill eh-ep-preset ${activeEp === ep ? 'active' : ''}" data-ep="${ep}">${ep}</button>`
            ).join('')}
          </div>
          <div style="display:flex;gap:8px;margin-top:8px">
            <input id="set-endpoint" class="eh-input" value="${escapeHtml(s.proxyEndpointPrimary)}" />
            <button id="btn-save-endpoint" class="eh-btn eh-btn-primary">保存</button>
            <button id="btn-probe-endpoint" class="eh-btn">探测 /endpoint</button>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px">
            当前生效：<code>${escapeHtml(activeEp)}</code>
            ${s.proxyEndpointRemote ? ` · 备用端点：<code>${escapeHtml(s.proxyEndpointRemote)}</code>` : ''}
          </div>
        </div>
        <div class="eh-setting-row" style="flex-direction:column;align-items:stretch">
          <label for="set-cors-proxy"><strong>浏览器 CORS 转发代理前缀 (纯前端跨域方案)</strong></label>
          <input id="set-cors-proxy" class="eh-input" style="margin-top:6px" placeholder="例如 https://your-worker.workers.dev/?url={url}" value="${escapeHtml(s.corsProxyPrefix || '')}" />
          <div style="font-size:11px;color:var(--text-muted);margin-top:4px">
            若浏览器因跨域 (CORS) 拦截后端响应，可部署 Cloudflare Worker 并填入 <code>https://&lt;worker&gt;/?url={url}</code>，然后点击上方「保存」。
          </div>
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>离线模拟模式 (仅开发调试，默认关闭)</strong>
            <div style="font-size:12px;color:var(--text-muted)">默认关闭并始终请求真实后端；开启后仅返回本地静态测试样例</div>
          </div>
          <input type="checkbox" id="set-mock-mode" ${s.mockMode ? 'checked' : ''} />
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>账号 Cookie 登录 (E-Hentai / ExHentai)</span></h3>
        <div style="display:grid;gap:8px">
          <input id="set-cookie-uid" class="eh-input" placeholder="ipb_member_id" value="${escapeHtml(s.cookies.ipb_member_id || '')}" />
          <input id="set-cookie-pass" class="eh-input" placeholder="ipb_pass_hash" value="${escapeHtml(s.cookies.ipb_pass_hash || '')}" />
          <input id="set-cookie-igneous" class="eh-input" placeholder="igneous (ExHentai 必需)" value="${escapeHtml(s.cookies.igneous || '')}" />
          <button id="btn-save-cookies" class="eh-btn eh-btn-primary">保存 Cookie</button>
          <button id="btn-import-cookie-clipboard" class="eh-btn eh-btn-text" type="button">📋 从剪贴板导入 Cookie (SXJ)</button>
          <div style="font-size:11px;color:var(--text-muted)">复制浏览器/其他客户端导出的 <code>ipb_member_id=…; ipb_pass_hash=…; igneous=…</code> 后点按钮自动填入。</div>
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>首页与列表浏览（EhViewer 列表设置）</span></h3>
        <div class="eh-setting-row">
          <span>启动页 (launch_page)</span>
          <select id="set-launch-page" class="eh-input" style="width:auto">
            ${LAUNCH_PAGE_OPTIONS.map(
              (o) => `<option value="${o.id}" ${launchPage === o.id ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>
        </div>
        <div class="eh-setting-row">
          <span>默认视图（列表模式 / 缩略图模式）</span>
          <select id="set-view-mode" class="eh-input" style="width:auto">
            ${['waterfall', 'grid', 'list']
              .map(
                (id) =>
                  `<option value="${id}" ${s.viewMode === id ? 'selected' : ''}>${VIEW_MODE_META[id].label}${id === 'waterfall' ? ' (Waterfall)' : id === 'grid' ? ' (Thumbnail Grid)' : ' (Detail List)'}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="eh-setting-row">
          <span>列表缩略图大小（详情模式）</span>
          <select id="set-list-thumb-size" class="eh-input" style="width:auto">
            <option value="small" ${s.listThumbSize === 'small' ? 'selected' : ''}>小</option>
            <option value="medium" ${s.listThumbSize === 'medium' ? 'selected' : ''}>中</option>
            <option value="large" ${s.listThumbSize === 'large' ? 'selected' : ''}>大</option>
          </select>
        </div>
        <div class="eh-setting-row">
          <span>网格 / 瀑布流缩略图大小（缩略图模式）</span>
          <select id="set-grid-thumb-size" class="eh-input" style="width:auto">
            <option value="small" ${s.gridThumbSize === 'small' ? 'selected' : ''}>小</option>
            <option value="medium" ${s.gridThumbSize === 'medium' ? 'selected' : ''}>中</option>
            <option value="large" ${s.gridThumbSize === 'large' ? 'selected' : ''}>大</option>
          </select>
        </div>
        <div class="eh-setting-row">
          <span>缩略图模式显示画廊标题</span>
          <input type="checkbox" id="set-thumb-title" ${s.thumbShowTitle ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>显示画廊页数</span>
          <input type="checkbox" id="set-show-pages" ${s.showGalleryPages ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>卡片显示标签 (nhentai 风格)</strong>
            <div style="font-size:12px;color:var(--text-muted)">瀑布流 / 网格卡片标题下方显示最多 3 个标签</div>
          </div>
          <input type="checkbox" id="set-thumbnail-tags" ${s.thumbnailTags !== false ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>卡片快捷下载按钮 (Epix 绿E MOD)</strong>
            <div style="font-size:12px;color:var(--text-muted)">未下载且未读过的画廊卡片缩略图左下角显示 ⬇，点击直接加入离线下载</div>
          </div>
          <input type="checkbox" id="set-quick-download" ${s.quickDownloadButton !== false ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>卡片快捷收藏按钮 (nhentai 风格)</strong>
            <div style="font-size:12px;color:var(--text-muted)">缩略图右上角显示 🤍/❤️，点击切换本地默认收藏</div>
          </div>
          <input type="checkbox" id="set-quick-favorite" ${s.quickFavoriteButton !== false ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>历史记录数量上限 (SXJ 绿E)</strong>
            <div style="font-size:12px;color:var(--text-muted)">20–1000，默认 200</div>
          </div>
          <input type="number" id="set-history-size" class="eh-input" style="width:96px" min="20" max="1000" value="${Number(s.historySize ?? 200)}" />
        </div>
        <div class="eh-setting-row">
          <span>显示画廊评论</span>
          <input type="checkbox" id="set-show-comments" ${s.showGalleryComments ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>评论分数阈值 (comment_threshold)</strong>
            <div style="font-size:12px;color:var(--text-muted)">隐藏分数 ≤ 此值的评论；-101 表示禁用</div>
          </div>
          <input type="number" id="set-comment-threshold" class="eh-input" style="width:96px" value="${Number(s.commentThreshold ?? -101)}" />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>预加载后面 x 张图片 (preload_image)</strong>
            <div style="font-size:12px;color:var(--text-muted)">阅读时向后预加载的图片张数（0–10，0=关闭）</div>
          </div>
          <input type="number" id="set-preload-pages" class="eh-input" style="width:96px" min="0" max="10" value="${Number(s.preloadPages ?? 3)}" />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>画廊详情页预览图最大数量 (preview_num)</strong>
            <div style="font-size:12px;color:var(--text-muted)">0–200，默认 60；0 表示不显示预览</div>
          </div>
          <input type="number" id="set-preview-num" class="eh-input" style="width:96px" min="0" max="200" value="${Number(s.previewNum ?? 60)}" />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>画廊详情页预览图大小 (preview_size)</strong>
            <div style="font-size:12px;color:var(--text-muted)">1–10，预览格最小宽度 = 40px × 数值（默认 3）</div>
          </div>
          <input type="number" id="set-preview-size" class="eh-input" style="width:96px" min="1" max="10" value="${Number(s.previewSize ?? 3)}" />
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>外观与阅读习惯</span></h3>
        <div class="eh-setting-row">
          <span>主题外观 (Material Design 2)</span>
          <select id="set-theme" class="eh-input" style="width:auto">
            <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>深色 (Dark)</option>
            <option value="light" ${s.theme === 'light' ? 'selected' : ''}>浅色 (Light)</option>
            <option value="amoled" ${s.theme === 'amoled' ? 'selected' : ''}>纯黑 (AMOLED)</option>
          </select>
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>主题色 (彩E Material 3 配色)</strong>
            <div style="font-size:12px;color:var(--text-muted)">Material Design 3 强调色方案，立即应用到全站</div>
          </div>
          <select id="set-accent-color" class="eh-input" style="width:auto">
            ${ACCENT_COLORS.map(
              (o) => `<option value="${o.id}" ${s.accentColor === o.id ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>
        </div>
        <div class="eh-setting-row">
          <span>优先显示日文标题</span>
          <input type="checkbox" id="set-jpn-title" ${s.showJpnTitle ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>启用内置中文标签翻译</span>
          <input type="checkbox" id="set-tag-trans" ${s.tagTranslation ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>默认阅读方向</span>
          <select id="set-reading-mode" class="eh-input" style="width:auto">
            <option value="${READING_MODE.RTL}" ${s.readingMode === READING_MODE.RTL ? 'selected' : ''}>右到左 (日漫)</option>
            <option value="${READING_MODE.LTR}" ${s.readingMode === READING_MODE.LTR ? 'selected' : ''}>左到右</option>
            <option value="${READING_MODE.WEBTOON}" ${s.readingMode === READING_MODE.WEBTOON ? 'selected' : ''}>上下条漫</option>
            <option value="${READING_MODE.DOUBLE}" ${s.readingMode === READING_MODE.DOUBLE ? 'selected' : ''}>双页跨页</option>
          </select>
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>阅读器 (read_settings)</span></h3>
        <div class="eh-setting-row">
          <span>默认页面缩放 (page_scaling)</span>
          <select id="set-scale-mode" class="eh-input" style="width:auto">
            <option value="${SCALE_MODE.FIT_SCREEN}" ${s.scaleMode === SCALE_MODE.FIT_SCREEN ? 'selected' : ''}>适应屏幕</option>
            <option value="${SCALE_MODE.FIT_WIDTH}" ${s.scaleMode === SCALE_MODE.FIT_WIDTH ? 'selected' : ''}>适应宽度</option>
            <option value="${SCALE_MODE.FIT_HEIGHT}" ${s.scaleMode === SCALE_MODE.FIT_HEIGHT ? 'selected' : ''}>适应高度</option>
            <option value="${SCALE_MODE.ORIGINAL}" ${s.scaleMode === SCALE_MODE.ORIGINAL ? 'selected' : ''}>原始尺寸</option>
          </select>
        </div>
        <div class="eh-setting-row">
          <span>屏幕方向 (screen_rotation)</span>
          <select id="set-screen-rotation" class="eh-input" style="width:auto">
            ${SCREEN_ROTATION_OPTIONS.map(
              (o) => `<option value="${o.id}" ${s.screenRotation === o.id ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>
        </div>
        <div class="eh-setting-row">
          <span>开页位置 (start_position)</span>
          <select id="set-start-position" class="eh-input" style="width:auto">
            ${READER_START_POSITIONS.map(
              (o) => `<option value="${o.id}" ${s.startPosition === o.id ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>
        </div>
        <div class="eh-setting-row">
          <span>阅读背景 (read_theme)</span>
          <select id="set-read-theme" class="eh-input" style="width:auto">
            ${READ_THEME_OPTIONS.map(
              (o) => `<option value="${o.id}" ${s.readTheme === o.id ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>
        </div>
        <div class="eh-setting-row">
          <span>阅读时全屏 (reading_fullscreen)</span>
          <input type="checkbox" id="set-reading-fullscreen" ${s.readingFullscreen ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>屏幕常亮 (keep_screen_on)</span>
          <input type="checkbox" id="set-keep-screen-on" ${s.keepScreenOn ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>最后一页后自动打开下一本 (Epix 绿E MOD)</strong>
            <div style="font-size:12px;color:var(--text-muted)">在最后一页继续翻页时，自动打开当前列表/下载队列中的下一本画廊</div>
          </div>
          <input type="checkbox" id="set-auto-open-next" ${s.autoOpenNext ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>自动翻页间隔（秒，turn_page_interval）</strong>
            <div style="font-size:12px;color:var(--text-muted)">0 = 关闭；在阅读器 HUD 点「自动翻页」后按此间隔翻页</div>
          </div>
          <input type="number" id="set-auto-turn" class="eh-input" style="width:96px" min="0" max="600" value="${Number(s.autoTurnInterval ?? 0)}" />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>音量键 / PageUp PageDown 翻页 (volume_page)</strong>
            <div style="font-size:12px;color:var(--text-muted)">开启后按音量键（若浏览器支持）或 PageUp/PageDown 翻页</div>
          </div>
          <input type="checkbox" id="set-volume-page" ${s.volumePage ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>反转音量键翻页方向 (reverse_volume_page)</strong>
            <div style="font-size:12px;color:var(--text-muted)">默认音量下键=下一页，音量上键=上一页；开启后相反</div>
          </div>
          <input type="checkbox" id="set-reverse-volume" ${s.reverseVolumePage ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>自定义屏幕亮度 (custom_screen_lightness)</span>
          <input type="checkbox" id="set-custom-lightness" ${s.customScreenLightness ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>屏幕亮度 (screen_lightness)</span>
          <span style="display:flex;align-items:center;gap:8px">
            <input type="range" id="set-lightness" min="0" max="100" value="${Math.max(0, Math.min(100, Number(s.screenLightness ?? 50)))}" style="width:140px" />
            <span id="set-lightness-val" style="min-width:36px;text-align:right">${Math.max(0, Math.min(100, Number(s.screenLightness ?? 50)))}%</span>
          </span>
        </div>
        <div class="eh-setting-row">
          <span>阅读状态栏显示时钟 (gallery_show_clock)</span>
          <input type="checkbox" id="set-hud-clock" ${s.galleryShowClock ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>阅读状态栏显示进度 (gallery_show_progress)</span>
          <input type="checkbox" id="set-hud-progress" ${s.galleryShowProgress ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>阅读状态栏显示电量 (gallery_show_battery)</span>
          <input type="checkbox" id="set-hud-battery" ${s.galleryShowBattery ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <span>阅读状态栏显示页面间隔 (gallery_show_page_interval)</span>
          <input type="checkbox" id="set-hud-interval" ${s.galleryShowPageInterval ? 'checked' : ''} />
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>下载 (download_settings)</span></h3>
        <div class="eh-setting-row">
          <div>
            <strong>并发下载数 (download_thread)</strong>
            <div style="font-size:12px;color:var(--text-muted)">最多同时下载 N 张图片（1–8）</div>
          </div>
          <input type="number" id="set-dl-thread" class="eh-input" style="width:96px" min="1" max="8" value="${Number(s.downloadThread ?? 3)}" />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>下载延时（毫秒，download_delay_2）</strong>
            <div style="font-size:12px;color:var(--text-muted)">每次请求后等待指定毫秒，避免触发站点限流</div>
          </div>
          <input type="number" id="set-dl-delay" class="eh-input" style="width:96px" min="0" max="30000" step="100" value="${Number(s.downloadDelay ?? 1000)}" />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>下载超时（秒，download_timeout）</strong>
            <div style="font-size:12px;color:var(--text-muted)">单张图片下载超过此时间则放弃并继续后续页</div>
          </div>
          <input type="number" id="set-dl-timeout" class="eh-input" style="width:96px" min="5" max="600" value="${Number(s.downloadTimeout ?? 10)}" />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>移动网络下载提醒 (SXJ 绿E)</strong>
            <div style="font-size:12px;color:var(--text-muted)">检测到移动网络时，开始离线下载前先确认是否消耗流量</div>
          </div>
          <input type="checkbox" id="set-mobile-network-warning" ${s.mobileNetworkWarning !== false ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>下载页拖拽排序 (SXJ 绿E)</strong>
            <div style="font-size:12px;color:var(--text-muted)">在下载列表长按/拖动卡片调整顺序，自动切换到手动排序</div>
          </div>
          <input type="checkbox" id="set-download-drag-sort" ${s.downloadDragSort !== false ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>阅读时同步下载 (SXJ 绿E)</strong>
            <div style="font-size:12px;color:var(--text-muted)">在阅读器打开尚未下载的画廊时，自动加入离线下载队列</div>
          </div>
          <input type="checkbox" id="set-sync-download-on-read" ${s.syncDownloadOnRead ? 'checked' : ''} />
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>清理下载冗余 (clean_redundancy)</strong>
            <div style="font-size:12px;color:var(--text-muted)">清理离线缓存中不在下载列表里的图片</div>
          </div>
          <button id="btn-clean-redundancy" class="eh-btn">清理冗余</button>
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>隐私 (privacy_settings)</span></h3>
        <div class="eh-setting-row">
          <div>
            <strong>清除设备上的搜索记录 (clear_search_history)</strong>
            <div style="font-size:12px;color:var(--text-muted)">移除本机保存的搜索历史记录</div>
          </div>
          <button id="btn-clear-search-history" class="eh-btn">清除</button>
        </div>
        <div class="eh-setting-row">
          <div>
            <strong>评论黑名单 (SXJ 绿E)</strong>
            <div style="font-size:12px;color:var(--text-muted)">按评论用户名屏蔽，多个用逗号或换行分隔（不区分大小写）</div>
          </div>
          <button id="btn-save-comment-blacklist" class="eh-btn">保存</button>
        </div>
        <textarea id="set-comment-blacklist" class="eh-input" rows="2" placeholder="例如：spammer123, annoying_user" style="width:100%">${escapeHtml(s.commentBlacklist || '')}</textarea>
        <div class="eh-setting-row">
          <div>
            <strong>图案保护 (security)</strong>
            <div style="font-size:12px;color:var(--text-muted)">启动时要求绘制 3×3 图案解锁；忘记图案需清除站点数据。当前：${s.securityPattern ? '已开启' : '未开启'}</div>
          </div>
          <button id="btn-pattern-setup" class="eh-btn">${s.securityPattern ? '修改图案' : '设置图案'}</button>
          ${s.securityPattern ? '<button id="btn-pattern-disable" class="eh-btn">关闭</button>' : ''}
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>关于 (about)</span></h3>
        <div class="eh-setting-row"><span>版本</span><span>EhViewer PWA 1.3.0</span></div>
        <div class="eh-setting-row"><span>作者 / 上游项目</span><a href="https://github.com/Hana-ame/EhViewer" target="_blank" rel="noopener">Hana-ame/EhViewer</a></div>
        <div class="eh-setting-row"><span>PWA 源码</span><a href="https://github.com/Hana-ame/ehviewer-web" target="_blank" rel="noopener">Hana-ame/ehviewer-web</a></div>
        <div class="eh-setting-row"><span>问题反馈</span><a href="https://github.com/Hana-ame/ehviewer-web/issues" target="_blank" rel="noopener">GitHub Issues</a></div>
        <div style="font-size:12px;color:var(--text-muted);padding-top:8px">本应用为纯前端学习交流项目，不存储任何画廊数据；所有内容均来自你所配置的第三方后端代理。</div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>黑名单过滤器 (EhFilter)</span></h3>
        <div style="display:flex;gap:6px;margin-bottom:10px">
          <select id="flt-mode" class="eh-input" style="width:auto">
            <option value="${FILTER_MODE.TITLE}">标题</option>
            <option value="${FILTER_MODE.UPLOADER}">上传者</option>
            <option value="${FILTER_MODE.TAG}">标签</option>
            <option value="${FILTER_MODE.TAG_NAMESPACE}">标签命名空间</option>
          </select>
          <input id="flt-text" class="eh-input" placeholder="输入过滤关键字..." />
          <button id="btn-add-filter" class="eh-btn eh-btn-primary">添加</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <button type="button" id="btn-export-filters" class="eh-btn">导出筛选规则</button>
          <label class="eh-btn" style="display:inline-block">导入筛选规则 <input id="input-import-filters" type="file" accept=".json,.txt,application/json" style="display:none" /></label>
        </div>
        <div id="filter-rules-list"></div>
      </section>

      <section class="eh-settings-group" id="tag-rules-section">
        <h3 class="eh-section-title"><span>标签筛选与高亮 (Tag Filter / Highlight)</span></h3>
        <div class="eh-tag-rules-block">
          <div style="font-weight:600;font-size:13px;margin-bottom:6px">筛选标签 — 包含 / 排除</div>
          <div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">
            <select id="tag-filter-mode" class="eh-input" style="width:auto" title="筛选模式">
              <option value="include">包含（只显示）</option>
              <option value="exclude">排除（隐藏）</option>
            </select>
            <input id="tag-filter-text" class="eh-input" style="flex:1;min-width:160px" placeholder="标签，如 language:chinese / female: / chinese" />
            <button id="btn-add-tag-filter" class="eh-btn eh-btn-primary">添加</button>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px">格式：namespace:tag 精确匹配；namespace: 匹配整个分类；只写 tag 匹配任意分类同名标签。多条包含规则为“或”，排除优先。</div>
          <div id="tag-filter-list"></div>
        </div>
        <div class="eh-tag-rules-block" style="margin-top:14px">
          <div style="font-weight:600;font-size:13px;margin-bottom:6px">高亮标签</div>
          <div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;align-items:center">
            <input id="tag-highlight-text" class="eh-input" style="flex:1;min-width:160px" placeholder="要高亮的标签，如 language:chinese" />
            <input id="tag-highlight-color" type="color" value="#ffb300" title="高亮颜色" style="width:44px;height:36px;padding:2px;border-radius:6px;border:1px solid var(--divider);background:var(--surface)" />
            <button id="btn-add-tag-highlight" class="eh-btn eh-btn-primary">添加</button>
          </div>
          <div id="tag-highlight-list"></div>
        </div>
      </section>

      <section class="eh-settings-group">
        <h3 class="eh-section-title"><span>数据备份与 PWA 缓存</span></h3>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <button id="btn-export-backup" class="eh-btn">导出 JSON 备份</button>
          <label class="eh-btn" style="display:inline-block">导入 JSON 备份 <input id="input-import-backup" type="file" accept="application/json" style="display:none" /></label>
          <button id="btn-clear-sw-cache" class="eh-btn">清理缩略图缓存</button>
        </div>
      </section>
    `;

    root.querySelectorAll('.eh-ep-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ep = btn.dataset.ep;
        this.store.setPrimaryEndpoint(ep);
        this.onEndpointChange();
        showSnackbar(`已切换主端点：${ep}`);
        this.render(root);
      });
    });

    root.querySelector('#set-mock-mode')?.addEventListener('change', (e) => {
      this.store.setSetting('mockMode', e.target.checked);
      this.onEndpointChange();
      showSnackbar(e.target.checked ? '已开启离线模拟模式' : `已切换至真实后端 (${this.store.getActiveEndpoint()})`);
    });

    root.querySelector('#btn-save-endpoint')?.addEventListener('click', () => {
      const val = root.querySelector('#set-endpoint')?.value;
      const saved = this.store.setPrimaryEndpoint(val);
      this.store.setSetting('corsProxyPrefix', root.querySelector('#set-cors-proxy')?.value.trim() || '');
      this.onEndpointChange();
      showSnackbar(`已保存后端配置：${saved}`);
      this.render(root);
    });

    root.querySelector('#btn-probe-endpoint')?.addEventListener('click', async () => {
      showSnackbar('正在请求 /endpoint 探测可用后端...');
      const res = await this.endpointUpdater.checkAndUpdate();
      this.onEndpointChange();
      showSnackbar(`探测完成，当前生效：${res.active}`);
      this.render(root);
    });

    root.querySelector('#btn-save-cookies')?.addEventListener('click', () => {
      this.store.setCookies({
        ipb_member_id: root.querySelector('#set-cookie-uid')?.value.trim() || '',
        ipb_pass_hash: root.querySelector('#set-cookie-pass')?.value.trim() || '',
        igneous: root.querySelector('#set-cookie-igneous')?.value.trim() || '',
      });
      this.onEndpointChange();
      showSnackbar('Cookie 已保存');
    });

    root.querySelector('#btn-import-cookie-clipboard')?.addEventListener('click', async () => {
      try {
        if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) throw new Error('unsupported');
        const text = await navigator.clipboard.readText();
        const parsed = extractEhCookies(text);
        if (!parsed.ipb_member_id && !parsed.ipb_pass_hash && !parsed.igneous) {
          showSnackbar('剪贴板中未找到 ipb_member_id / ipb_pass_hash / igneous');
          return;
        }
        this.store.setCookies(parsed);
        this.onEndpointChange();
        showSnackbar('已从剪贴板导入并保存 Cookie');
        this.render(root);
      } catch (_) {
        showSnackbar('无法读取剪贴板（需浏览器授权），请手动粘贴到上方输入框');
      }
    });

    root.querySelector('#set-theme')?.addEventListener('change', (e) => {
      this.store.setSetting('theme', e.target.value);
      this.onThemeChange(e.target.value);
    });

    root.querySelector('#set-accent-color')?.addEventListener('change', (e) => {
      this.store.setSetting('accentColor', e.target.value);
      if (this.onAccentChange) this.onAccentChange(e.target.value);
      showSnackbar('主题色已切换');
    });

    root.querySelector('#set-jpn-title')?.addEventListener('change', (e) => {
      this.store.setSetting('showJpnTitle', e.target.checked);
    });

    root.querySelector('#set-tag-trans')?.addEventListener('change', (e) => {
      this.store.setSetting('tagTranslation', e.target.checked);
    });

    root.querySelector('#set-reading-mode')?.addEventListener('change', (e) => {
      this.store.setSetting('readingMode', e.target.value);
    });

    // 首页与列表设置
    const bindSelect = (sel, key) => {
      root.querySelector(sel)?.addEventListener('change', (e) => {
        this.store.setSetting(key, e.target.value);
        showSnackbar('设置已保存');
      });
    };
    const bindCheck = (sel, key) => {
      root.querySelector(sel)?.addEventListener('change', (e) => {
        this.store.setSetting(key, e.target.checked);
      });
    };
    const bindNumber = (sel, key, { min = -Infinity, max = Infinity, fallback = 0, integer = true } = {}) => {
      root.querySelector(sel)?.addEventListener('change', (e) => {
        let val = integer ? parseInt(e.target.value, 10) : Number(e.target.value);
        if (Number.isNaN(val)) val = fallback;
        val = Math.max(min, Math.min(max, val));
        e.target.value = String(val);
        this.store.setSetting(key, val);
        showSnackbar('设置已保存');
      });
    };
    bindSelect('#set-launch-page', 'launchPage');
    bindSelect('#set-view-mode', 'viewMode');
    bindSelect('#set-list-thumb-size', 'listThumbSize');
    bindSelect('#set-grid-thumb-size', 'gridThumbSize');
    bindCheck('#set-thumb-title', 'thumbShowTitle');
    bindCheck('#set-show-pages', 'showGalleryPages');
    bindCheck('#set-show-comments', 'showGalleryComments');
    bindCheck('#set-thumbnail-tags', 'thumbnailTags');
    bindCheck('#set-quick-download', 'quickDownloadButton');
    bindCheck('#set-quick-favorite', 'quickFavoriteButton');
    bindNumber('#set-history-size', 'historySize', { min: 20, max: 1000, fallback: 200 });
    bindCheck('#set-auto-open-next', 'autoOpenNext');
    bindNumber('#set-comment-threshold', 'commentThreshold', { min: -101, max: 100000, fallback: -101 });
    bindNumber('#set-preload-pages', 'preloadPages', { min: 0, max: 10, fallback: 3 });
    bindNumber('#set-preview-num', 'previewNum', { min: 0, max: 200, fallback: 60 });
    bindNumber('#set-preview-size', 'previewSize', { min: 1, max: 10, fallback: 3 });

    // 阅读器设置
    bindSelect('#set-screen-rotation', 'screenRotation');
    bindSelect('#set-scale-mode', 'scaleMode');
    bindSelect('#set-start-position', 'startPosition');
    bindSelect('#set-read-theme', 'readTheme');
    bindCheck('#set-reading-fullscreen', 'readingFullscreen');
    bindCheck('#set-keep-screen-on', 'keepScreenOn');
    bindCheck('#set-volume-page', 'volumePage');
    bindCheck('#set-reverse-volume', 'reverseVolumePage');
    bindNumber('#set-auto-turn', 'autoTurnInterval', { min: 0, max: 600, fallback: 0 });
    bindCheck('#set-custom-lightness', 'customScreenLightness');
    bindCheck('#set-hud-clock', 'galleryShowClock');
    bindCheck('#set-hud-progress', 'galleryShowProgress');
    bindCheck('#set-hud-battery', 'galleryShowBattery');
    bindCheck('#set-hud-interval', 'galleryShowPageInterval');
    const lightnessSlider = root.querySelector('#set-lightness');
    lightnessSlider?.addEventListener('input', () => {
      const v = Math.max(0, Math.min(100, Number(lightnessSlider.value) || 0));
      const lab = root.querySelector('#set-lightness-val');
      if (lab) lab.textContent = `${v}%`;
      this.store.setSetting('screenLightness', v);
    });

    // 下载设置
    bindNumber('#set-dl-thread', 'downloadThread', { min: 1, max: 8, fallback: 3 });
    bindNumber('#set-dl-delay', 'downloadDelay', { min: 0, max: 30000, fallback: 1000 });
    bindNumber('#set-dl-timeout', 'downloadTimeout', { min: 5, max: 600, fallback: 10 });
    bindCheck('#set-mobile-network-warning', 'mobileNetworkWarning');
    bindCheck('#set-download-drag-sort', 'downloadDragSort');
    bindCheck('#set-sync-download-on-read', 'syncDownloadOnRead');
    root.querySelector('#btn-clean-redundancy')?.addEventListener('click', async () => {
      if (this.onCleanRedundancy) await this.onCleanRedundancy();
    });

    // 隐私设置
    root.querySelector('#btn-save-comment-blacklist')?.addEventListener('click', () => {
      const val = root.querySelector('#set-comment-blacklist')?.value || '';
      this.store.setSetting('commentBlacklist', val.trim());
      showSnackbar(val.trim() ? '已保存评论黑名单' : '已清空评论黑名单');
    });
    root.querySelector('#btn-clear-search-history')?.addEventListener('click', () => {
      this.store.clearSearchHistory();
      this.onSearchHistoryCleared?.();
      showSnackbar('已清除搜索记录');
    });
    root.querySelector('#btn-pattern-setup')?.addEventListener('click', () => {
      openPatternSetup({
        store: this.store,
        onChanged: () => {
          this.onSecurityChanged?.();
          this.render(root);
        },
      });
    });
    root.querySelector('#btn-pattern-disable')?.addEventListener('click', () => {
      openPatternDisable({
        store: this.store,
        onChanged: () => {
          this.onSecurityChanged?.();
          this.render(root);
        },
      });
    });

    const renderFilters = () => {
      const host = root.querySelector('#filter-rules-list');
      const labels = ['标题', '上传者', '标签', '命名空间'];
      if (!this.filter.rules.length) {
        host.innerHTML = '<div style="color:var(--text-muted);font-size:12px">暂无过滤规则</div>';
        return;
      }
      host.innerHTML = '';
      this.filter.rules.forEach((r) => {
        const row = document.createElement('div');
        row.className = 'eh-setting-row';
        row.innerHTML = `
          <span>[${labels[r.mode] || '规则'}] ${escapeHtml(r.text)}</span>
          <div style="display:flex;gap:8px;align-items:center">
            <input type="checkbox" ${r.enable ? 'checked' : ''} class="flt-toggle" />
            <button class="eh-icon-btn flt-del">✕</button>
          </div>
        `;
        row.querySelector('.flt-toggle')?.addEventListener('change', () => {
          this.filter.toggleRule(r.id);
          this.store.setFilters(this.filter.rules);
        });
        row.querySelector('.flt-del')?.addEventListener('click', () => {
          this.filter.removeRule(r.id);
          this.store.setFilters(this.filter.rules);
          renderFilters();
        });
        host.appendChild(row);
      });
    };
    renderFilters();

    root.querySelector('#btn-add-filter')?.addEventListener('click', () => {
      const mode = Number(root.querySelector('#flt-mode')?.value || 0);
      const text = root.querySelector('#flt-text')?.value || '';
      if (this.filter.addRule(mode, text, true)) {
        this.store.setFilters(this.filter.rules);
        root.querySelector('#flt-text').value = '';
        renderFilters();
        showSnackbar('已添加过滤规则');
      }
    });

    // Round 10: tag filter rules + tag highlight rules
    const renderTagRules = () => {
      const filterHost = root.querySelector('#tag-filter-list');
      if (filterHost) {
        const rules = this.store.getSetting('tagFilterRules', []);
        filterHost.innerHTML = '';
        if (!rules.length) {
          filterHost.innerHTML = '<div style="font-size:12px;color:var(--text-muted)">暂无标签筛选规则（应用到首页 / 热门 / 搜索 / 收藏列表）</div>';
        }
        rules.forEach((rule) => {
          const row = document.createElement('div');
          row.className = 'eh-rule-row eh-tag-filter-rule-row';
          row.dataset.ruleId = rule.id;
          row.innerHTML = `
            <label class="eh-rule-label" style="display:flex;align-items:center;gap:6px;flex:1;min-width:0">
              <input type="checkbox" class="eh-tag-filter-enable" ${rule.enabled === false ? '' : 'checked'} />
              <span class="eh-pill ${rule.mode === 'include' ? 'is-include' : 'is-exclude'}" style="font-size:11px">${rule.mode === 'include' ? '包含' : '排除'}</span>
              <span style="word-break:break-all">${escapeHtml(rule.pattern)}</span>
            </label>
            <button type="button" class="eh-btn eh-btn-text eh-tag-filter-remove">删除</button>
          `;
          row.querySelector('.eh-tag-filter-enable').addEventListener('change', (e) => {
            const next = this.store.getSetting('tagFilterRules', []).map((r) => (r.id === rule.id ? { ...r, enabled: e.target.checked } : r));
            this.store.setSetting('tagFilterRules', next);
          });
          row.querySelector('.eh-tag-filter-remove').addEventListener('click', () => {
            const next = this.store.getSetting('tagFilterRules', []).filter((r) => r.id !== rule.id);
            this.store.setSetting('tagFilterRules', next);
            renderTagRules();
          });
          filterHost.appendChild(row);
        });
      }
      const hlHost = root.querySelector('#tag-highlight-list');
      if (hlHost) {
        const rules = this.store.getSetting('tagHighlights', []);
        hlHost.innerHTML = '';
        if (!rules.length) {
          hlHost.innerHTML = '<div style="font-size:12px;color:var(--text-muted)">暂无高亮规则（在卡片标签与画廊详情标签上着色）</div>';
        }
        rules.forEach((rule) => {
          const row = document.createElement('div');
          row.className = 'eh-rule-row eh-tag-highlight-rule-row';
          row.dataset.ruleId = rule.id;
          row.innerHTML = `
            <label class="eh-rule-label" style="display:flex;align-items:center;gap:6px;flex:1;min-width:0">
              <input type="checkbox" class="eh-tag-highlight-enable" ${rule.enabled === false ? '' : 'checked'} />
              <span style="width:12px;height:12px;border-radius:3px;background:${escapeHtml(rule.color || '#ffb300')};display:inline-block;flex:none"></span>
              <span style="word-break:break-all">${escapeHtml(rule.pattern)}</span>
            </label>
            <input type="color" class="eh-tag-highlight-color-edit" value="${escapeHtml(rule.color || '#ffb300')}" title="修改颜色" style="width:34px;height:30px;padding:1px;border-radius:4px;border:1px solid var(--divider);background:var(--surface)" />
            <button type="button" class="eh-btn eh-btn-text eh-tag-highlight-remove">删除</button>
          `;
          row.querySelector('.eh-tag-highlight-enable').addEventListener('change', (e) => {
            const next = this.store.getSetting('tagHighlights', []).map((r) => (r.id === rule.id ? { ...r, enabled: e.target.checked } : r));
            this.store.setSetting('tagHighlights', next);
          });
          row.querySelector('.eh-tag-highlight-color-edit').addEventListener('input', (e) => {
            const next = this.store.getSetting('tagHighlights', []).map((r) => (r.id === rule.id ? { ...r, color: e.target.value } : r));
            this.store.setSetting('tagHighlights', next);
            const swatch = row.querySelector('span[style*="background"]');
            if (swatch) swatch.style.background = e.target.value;
          });
          row.querySelector('.eh-tag-highlight-remove').addEventListener('click', () => {
            const next = this.store.getSetting('tagHighlights', []).filter((r) => r.id !== rule.id);
            this.store.setSetting('tagHighlights', next);
            renderTagRules();
          });
          hlHost.appendChild(row);
        });
      }
    };
    renderTagRules();
    root.querySelector('#btn-add-tag-filter')?.addEventListener('click', () => {
      const pattern = String(root.querySelector('#tag-filter-text')?.value || '').trim().toLowerCase();
      if (!pattern) {
        showSnackbar('请输入标签名');
        return;
      }
      const mode = root.querySelector('#tag-filter-mode')?.value === 'include' ? 'include' : 'exclude';
      const rules = this.store.getSetting('tagFilterRules', []);
      if (rules.some((r) => r.mode === mode && String(r.pattern || '').toLowerCase() === pattern)) {
        showSnackbar('该筛选规则已存在');
        return;
      }
      rules.push({ id: `tfr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, mode, pattern, enabled: true });
      this.store.setSetting('tagFilterRules', rules);
      root.querySelector('#tag-filter-text').value = '';
      renderTagRules();
      showSnackbar(`已添加${mode === 'include' ? '包含' : '排除'}筛选：${pattern}`);
    });
    root.querySelector('#btn-add-tag-highlight')?.addEventListener('click', () => {
      const pattern = String(root.querySelector('#tag-highlight-text')?.value || '').trim().toLowerCase();
      if (!pattern) {
        showSnackbar('请输入要高亮的标签名');
        return;
      }
      const rules = this.store.getSetting('tagHighlights', []);
      if (rules.some((r) => String(r.pattern || '').toLowerCase() === pattern)) {
        showSnackbar('该高亮规则已存在');
        return;
      }
      const color = root.querySelector('#tag-highlight-color')?.value || '#ffb300';
      rules.push({ id: `th_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, pattern, color, enabled: true });
      this.store.setSetting('tagHighlights', rules);
      root.querySelector('#tag-highlight-text').value = '';
      renderTagRules();
      showSnackbar(`已添加高亮：${pattern}`);
    });

    // SXJ 绿E: local filter rule export / import (supports our rule array and EhViewer-style map)
    root.querySelector('#btn-export-filters')?.addEventListener('click', () => {
      const payload = JSON.stringify(
        {
          version: 1,
          filters: this.filter.rules.map((r) => ({ mode: r.mode, text: r.text, enable: r.enable !== false })),
        },
        null,
        2
      );
      const blob = new Blob([payload], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `ehviewer-filters-${Date.now()}.json`;
      a.click();
      showSnackbar('已导出筛选规则');
    });
    root.querySelector('#input-import-filters')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const added = this._importFilterRules(text);
        if (added) {
          this.store.setFilters(this.filter.rules);
          renderFilters();
        }
        showSnackbar(added ? `已导入 ${added} 条筛选规则` : '文件中没有新的筛选规则');
      } catch (err) {
        showSnackbar(`导入筛选规则失败：${err.message}`);
      } finally {
        e.target.value = '';
      }
    });

    root.querySelector('#btn-export-backup')?.addEventListener('click', () => {
      const blob = new Blob([this.store.exportBackup()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `ehviewer-pwa-backup-${Date.now()}.json`;
      a.click();
      showSnackbar('已导出备份文件');
    });

    root.querySelector('#input-import-backup')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        this.store.importBackup(text);
        this.filter.setRules(this.store.getFilters());
        this.onThemeChange(this.store.getSetting('theme', 'dark'));
        this.onEndpointChange();
        this.render(root);
        showSnackbar('备份导入成功');
      } catch (err) {
        showSnackbar(`导入失败：${err.message}`);
      }
    });

    root.querySelector('#btn-clear-sw-cache')?.addEventListener('click', () => {
      if (navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_THUMB_CACHE' });
      }
      showSnackbar('已请求清理缩略图缓存');
    });
  }

  /**
   * SXJ 绿E 本地导入筛选功能 — accepts:
   *  - our export format: { version, filters: [{ mode, text, enable }] } or a raw rule array
   *  - EhViewer-style map: { title: [...], uploader: [...], tag: [...], tag_namespace: [...] }
   * Returns the number of newly added rules (duplicates by mode+text are skipped).
   */
  _importFilterRules(text) {
    let parsed;
    try {
      parsed = JSON.parse(String(text || ''));
    } catch (_) {
      throw new Error('文件不是有效的 JSON');
    }
    const entries = [];
    const push = (mode, ruleText, enable = true) => {
      const m = Number(mode);
      const t = String(ruleText || '').trim();
      if (!t || !Number.isFinite(m) || m < 0 || m > 3) return;
      entries.push({ mode: m, text: t, enable: enable !== false });
    };
    if (Array.isArray(parsed)) {
      parsed.forEach((r) => push(r?.mode, r?.text ?? r?.value, r?.enable));
    } else if (parsed && Array.isArray(parsed.filters)) {
      parsed.filters.forEach((r) => push(r?.mode, r?.text ?? r?.value, r?.enable));
    } else if (parsed && typeof parsed === 'object') {
      const keyMap = { title: FILTER_MODE.TITLE, uploader: FILTER_MODE.UPLOADER, tag: FILTER_MODE.TAG, tag_namespace: FILTER_MODE.TAG_NAMESPACE, tagnamespace: FILTER_MODE.TAG_NAMESPACE };
      for (const [key, val] of Object.entries(parsed)) {
        const mode = keyMap[String(key).toLowerCase()];
        if (mode === undefined || !Array.isArray(val)) continue;
        val.forEach((item) => push(mode, typeof item === 'string' ? item : item?.text ?? item?.value, typeof item === 'object' ? item?.enable : true));
      }
    }
    if (!entries.length) throw new Error('无法识别的筛选规则格式');
    let added = 0;
    for (const e of entries) {
      const dup = this.filter.rules.some((r) => Number(r.mode) === e.mode && String(r.text).toLowerCase() === e.text.toLowerCase());
      if (dup) continue;
      if (this.filter.addRule(e.mode, e.text, e.enable)) added++;
    }
    return added;
  }
}
