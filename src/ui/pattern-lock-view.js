/* Pattern lock UI: 3x3 gesture pad, setup/disable dialogs and the startup lock screen. */

import {
  PATTERN_DOTS,
  PATTERN_MIN_DOTS,
  hashPattern,
  hitTestDot,
  patternPointsString,
  verifyPattern,
} from '../core/pattern-lock.js';
import { showSnackbar } from './components.js';

const BOARD_SIZE = 280;
const PAD_PADDING = 32;
const DOT_STEP = (BOARD_SIZE - PAD_PADDING * 2) / 2; // 108
const HIT_RADIUS = DOT_STEP * 0.44;

/**
 * Build a 3x3 pattern pad element. Calls onComplete(pattern) once a gesture ends.
 * @param {(pattern: number[]) => void} onComplete
 */
export function createPatternPad(onComplete) {
  const el = document.createElement('div');
  el.className = 'eh-pattern-pad';
  el.style.width = `${BOARD_SIZE}px`;
  el.style.height = `${BOARD_SIZE}px`;
  el.innerHTML = `
    <svg class="eh-pattern-svg" viewBox="0 0 ${BOARD_SIZE} ${BOARD_SIZE}" aria-hidden="true">
      <polyline class="eh-pattern-line" points="" fill="none" stroke="var(--primary)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"></polyline>
    </svg>
    <div class="eh-pattern-dots">
      ${Array.from({ length: PATTERN_DOTS }, (_, i) => `<span class="eh-pattern-dot" data-dot="${i}"></span>`).join('')}
    </div>
  `;
  const dotEls = Array.from(el.querySelectorAll('.eh-pattern-dot'));
  const lineEl = el.querySelector('.eh-pattern-line');
  let pattern = [];
  let drawing = false;
  let activePointer = null;

  const paint = (cursorPoint = null) => {
    const pts = patternPointsString(pattern, BOARD_SIZE, PAD_PADDING);
    lineEl.setAttribute('points', cursorPoint ? `${pts} ${cursorPoint.x},${cursorPoint.y}` : pts);
    dotEls.forEach((d, i) => d.classList.toggle('active', pattern.includes(i)));
    if (pattern.length >= PATTERN_MIN_DOTS) el.classList.add('eh-pattern-ready');
    else el.classList.remove('eh-pattern-ready');
  };

  const localPoint = (ev) => {
    const rect = el.getBoundingClientRect();
    const scale = rect.width ? BOARD_SIZE / rect.width : 1;
    return { x: (ev.clientX - rect.left) * scale, y: (ev.clientY - rect.top) * scale };
  };

  const reset = () => {
    pattern = [];
    drawing = false;
    activePointer = null;
    el.classList.remove('eh-pattern-error', 'eh-pattern-ok');
    paint();
  };

  const onDown = (ev) => {
    if (drawing) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    ev.preventDefault();
    drawing = true;
    activePointer = ev.pointerId;
    try {
      el.setPointerCapture(ev.pointerId);
    } catch (_) {
      // ignore
    }
    pattern = [];
    el.classList.remove('eh-pattern-error', 'eh-pattern-ok');
    const p = localPoint(ev);
    const hit = hitTestDot(p.x, p.y, BOARD_SIZE, PAD_PADDING, HIT_RADIUS);
    if (hit >= 0) pattern.push(hit);
    paint(hit >= 0 ? null : p);
  };

  const onMove = (ev) => {
    if (!drawing || ev.pointerId !== activePointer) return;
    ev.preventDefault();
    const p = localPoint(ev);
    const hit = hitTestDot(p.x, p.y, BOARD_SIZE, PAD_PADDING, HIT_RADIUS);
    if (hit >= 0 && !pattern.includes(hit)) pattern.push(hit);
    paint(hit >= 0 ? null : p);
  };

  const finish = (ev) => {
    if (!drawing || ev.pointerId !== activePointer) return;
    drawing = false;
    activePointer = null;
    const result = [...pattern];
    if (result.length < PATTERN_MIN_DOTS) {
      el.classList.add('eh-pattern-error');
      paint();
      setTimeout(() => reset(), 350);
      return;
    }
    paint();
    onComplete(result);
  };

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  paint();
  return {
    el,
    reset,
    getPattern: () => [...pattern],
    setError() {
      el.classList.add('eh-pattern-error');
      setTimeout(() => reset(), 350);
    },
    setOk() {
      el.classList.add('eh-pattern-ok');
    },
  };
}

/**
 * Startup lock screen. Returns a handle with close().
 * @param {{ hash: string, onUnlock: () => void, onForgot?: () => void }} options
 */
export function showPatternLockScreen({ hash, onUnlock, onForgot }) {
  const overlay = document.createElement('div');
  overlay.className = 'eh-pattern-lock-overlay';
  overlay.id = 'eh-pattern-lock-overlay';
  overlay.innerHTML = `
    <div class="eh-pattern-lock-card">
      <div class="eh-pattern-lock-ico">🔒</div>
      <h2 class="eh-pattern-lock-title">EhViewer 已锁定</h2>
      <p class="eh-pattern-lock-sub" id="eh-lock-sub">绘制图案解锁</p>
      <div class="eh-pattern-lock-pad" id="eh-lock-pad-host"></div>
      <div class="eh-pattern-lock-msg" id="eh-lock-msg">&nbsp;</div>
      <button type="button" class="eh-btn eh-btn-text" id="eh-lock-forgot">忘记图案？清除本机数据</button>
    </div>
  `;
  document.body.appendChild(overlay);

  const host = overlay.querySelector('#eh-lock-pad-host');
  const msg = overlay.querySelector('#eh-lock-msg');
  const sub = overlay.querySelector('#eh-lock-sub');
  let busy = false;
  let failed = 0;

  const pad = createPatternPad(async (pattern) => {
    if (busy) return;
    busy = true;
    const ok = await verifyPattern(pattern, hash);
    busy = false;
    if (ok) {
      pad.setOk();
      setTimeout(() => {
        overlay.remove();
        onUnlock?.();
      }, 180);
    } else {
      failed += 1;
      msg.textContent = failed >= 3 ? '图案错误（连续输错请确认是否还记得图案）' : '图案错误，请重试';
      msg.classList.add('eh-pattern-msg-error');
      pad.setError();
      sub.textContent = '再试一次';
    }
  });
  host.appendChild(pad.el);

  overlay.querySelector('#eh-lock-forgot')?.addEventListener('click', () => {
    if (onForgot) onForgot(overlay);
  });

  return {
    el: overlay,
    close() {
      overlay.remove();
    },
  };
}

function buildSetupOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'eh-pattern-setup-overlay';
  overlay.id = 'eh-pattern-setup-overlay';
  overlay.innerHTML = `
    <div class="eh-modal-card eh-pattern-setup-card">
      <h3 class="eh-modal-title" id="eh-pattern-setup-title">设置图案保护</h3>
      <div class="eh-modal-body">
        <p class="eh-pattern-lock-sub" id="eh-pattern-setup-hint">绘制解锁图案（至少连接 4 个点）</p>
        <div class="eh-pattern-lock-pad" id="eh-pattern-setup-pad"></div>
        <div class="eh-pattern-lock-msg" id="eh-pattern-setup-msg">&nbsp;</div>
      </div>
      <div class="eh-modal-actions">
        <button type="button" class="eh-btn eh-btn-text" id="eh-pattern-setup-cancel">取消</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  return overlay;
}

/**
 * Enable or change the pattern lock: draw, then confirm.
 * @param {{ store: any, onChanged?: () => void }} options
 */
export function openPatternSetup({ store, onChanged }) {
  const overlay = buildSetupOverlay();
  const host = overlay.querySelector('#eh-pattern-setup-pad');
  const hint = overlay.querySelector('#eh-pattern-setup-hint');
  const msg = overlay.querySelector('#eh-pattern-setup-msg');
  let first = null;
  let busy = false;

  const close = () => overlay.remove();

  const pad = createPatternPad(async (pattern) => {
    if (busy) return;
    if (!first) {
      first = pattern;
      msg.textContent = '&nbsp;';
      hint.textContent = '再次绘制相同图案以确认';
      pad.reset();
      return;
    }
    if (pattern.join('-') !== first.join('-')) {
      msg.textContent = '两次绘制不一致，请重新设置';
      msg.classList.add('eh-pattern-msg-error');
      first = null;
      hint.textContent = '绘制解锁图案（至少连接 4 个点）';
      pad.setError();
      return;
    }
    busy = true;
    const hash = await hashPattern(pattern);
    store.setSetting('securityPattern', hash);
    busy = false;
    pad.setOk();
    onChanged?.();
    setTimeout(() => {
      close();
      showSnackbar('已启用图案保护，下次启动时需绘制图案解锁');
    }, 180);
  });
  host.appendChild(pad.el);

  overlay.querySelector('#eh-pattern-setup-cancel')?.addEventListener('click', close);
}

/**
 * Disable the pattern lock after drawing the current pattern.
 * @param {{ store: any, onChanged?: () => void }} options
 */
export function openPatternDisable({ store, onChanged }) {
  const overlay = buildSetupOverlay();
  overlay.querySelector('#eh-pattern-setup-title').textContent = '关闭图案保护';
  const host = overlay.querySelector('#eh-pattern-setup-pad');
  const hint = overlay.querySelector('#eh-pattern-setup-hint');
  const msg = overlay.querySelector('#eh-pattern-setup-msg');
  const hash = store.getSetting('securityPattern', '');
  let busy = false;
  hint.textContent = '绘制当前图案以关闭保护';

  const close = () => overlay.remove();

  const pad = createPatternPad(async (pattern) => {
    if (busy) return;
    busy = true;
    const ok = await verifyPattern(pattern, hash);
    busy = false;
    if (!ok) {
      msg.textContent = '图案错误，请重试';
      msg.classList.add('eh-pattern-msg-error');
      pad.setError();
      return;
    }
    store.setSetting('securityPattern', '');
    pad.setOk();
    onChanged?.();
    setTimeout(() => {
      close();
      showSnackbar('已关闭图案保护');
    }, 180);
  });
  host.appendChild(pad.el);

  overlay.querySelector('#eh-pattern-setup-cancel')?.addEventListener('click', close);
}