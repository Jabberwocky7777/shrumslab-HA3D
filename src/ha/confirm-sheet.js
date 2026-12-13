// The card's own dialogs: the "are you sure?" for floor and header buttons with `confirmation`, the
// house modes pop-up of the home badge, and the alerts pop-up (alerts-badge.js). One look for all: a small dialog centred in
// the visible screen (never under the notch or the home indicator), in the card's look: the glass
// background, the button's icon in the round bubble, Cancel and the blue Confirm side by side. Never
// window.confirm and never Home Assistant's dialog. Cancel, a tap on the scrim or Esc closes it.
import { h } from '../../upstream/ui/dom.js';
import { icon } from '../../upstream/ui/icons.js';
import { haptic } from '../../upstream/bridge.js';

const CLOSE_MS = 200; // the fade out (see card.css)

/**
 * `position: fixed` covers the viewport unless an ancestor is transformed (or filtered, or has
 * `contain`): then it covers that ancestor instead. Measure where it landed and, if it is not the
 * viewport, place it over the visual viewport by hand.
 */
export function fitToViewport(layer, view = globalThis.visualViewport) {
  for (const k of ['left', 'top', 'width', 'height', 'right', 'bottom']) layer.style[k] = '';
  const box = layer.getBoundingClientRect();
  const vw = view?.width ?? window.innerWidth;
  const vh = view?.height ?? window.innerHeight;
  const vx = view?.offsetLeft ?? 0;
  const vy = view?.offsetTop ?? 0;
  const off = Math.abs(box.left - vx) > 1 || Math.abs(box.top - vy) > 1 || Math.abs(box.width - vw) > 1 || Math.abs(box.height - vh) > 1;
  if (!off) return false;
  // `left` / `top` are relative to the box `inset: 0` produced (the transformed ancestor's)
  Object.assign(layer.style, {
    left: `${vx - box.left}px`, top: `${vy - box.top}px`, width: `${vw}px`, height: `${vh}px`, right: 'auto', bottom: 'auto',
  });
  return true;
}

/**
 * The dialog shell the sheets share: the scrim, the glass box centred in the visible screen, the
 * icon bubble with a title and a line under it, an optional body, and a row of buttons. `buttons`
 * gets `close` and returns the buttons; `focus` picks the one that starts focused. A tap on the
 * scrim or Esc closes it, and so does a ✕ with `closeButton` (which then starts focused). A second dialog replaces the first. Returns { el, dialog, sub, close() }.
 */
export function openDialog(host, { name, iconName, text, role = 'dialog', body = null, buttons, focus, className = '', closeButton = false, onClose = () => {} }) {
  const prev = host.querySelector(':scope > .hc-confirm-layer');
  prev?.hcClose?.(); // its listeners go with it
  prev?.remove();
  let done = false;
  const listeners = new AbortController();

  const btns = buttons(close);
  const sub = h('div.sheet-sub', text);
  const closeX = closeButton ? h('button.hc-confirm-close', { type: 'button', 'aria-label': 'Close', title: 'Close', onclick: () => { haptic('light'); close(); } }, icon('close', 20, 2.2)) : null;
  const dialog = h(`section.hc-confirm${className && `.${className}`}`, { role, 'aria-modal': 'true', 'aria-label': name },
    h('div.sheet-head',
      h('div.bubble', icon(iconName, 19)),
      h('div.sheet-title', h('div.sheet-name', name), sub),
      closeX),
    body,
    h(`div.hc-confirm-actions${btns.length === 1 ? '.single' : ''}`, ...btns));
  const scrim = h('div.hc-confirm-scrim', { onclick: () => close() });
  const layer = h('div.hc-confirm-layer', scrim, dialog);
  layer.hcClose = () => close();
  host.append(layer);

  const fit = () => fitToViewport(layer);
  fit();
  globalThis.visualViewport?.addEventListener('resize', fit, { signal: listeners.signal });
  globalThis.visualViewport?.addEventListener('scroll', fit, { signal: listeners.signal });
  window.addEventListener('resize', fit, { signal: listeners.signal });

  // A short fade and scale-in: flush the start state, then open (no frame needed).
  void getComputedStyle(dialog).opacity;
  layer.classList.add('open');
  (focus?.(btns) ?? closeX ?? btns[0])?.focus({ preventScroll: true });

  // Esc closes it, before the card's own Esc handling (which would close a device sheet).
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    ev.stopImmediatePropagation();
    close();
  }, { capture: true, signal: listeners.signal });

  function close() {
    if (done) return;
    done = true;
    listeners.abort();
    layer.classList.remove('open');
    layer.classList.add('closing');
    setTimeout(() => layer.remove(), CLOSE_MS);
    onClose();
  }

  return { el: layer, dialog, sub, close, isOpen: () => !done };
}

/**
 * Shows the "are you sure?" dialog inside `host` (the card's `.card`, so it takes the card's colours).
 * `onConfirm` runs once, only after Confirm. Returns { el, close() }; a second one replaces the first.
 */
export function openConfirmSheet(host, { name, iconName = 'sparkles', text, confirmLabel = 'Confirm', onConfirm }) {
  let confirmed = false;
  const { el, close } = openDialog(host, {
    name, iconName, text, role: 'alertdialog',
    buttons: (closeIt) => [
      h('button.hc-confirm-cancel', { type: 'button', onclick: () => { haptic('light'); closeIt(); } }, 'Cancel'),
      h('button.round.power.on.hc-confirm-ok', {
        type: 'button',
        onclick: () => {
          if (confirmed) return;
          confirmed = true;
          haptic('medium');
          closeIt();
          onConfirm();
        },
      }, confirmLabel),
    ],
    focus: ([cancel]) => cancel, // the safe choice starts focused
  });
  return { el, close };
}

const UNAVAILABLE = new Set(['unavailable', 'unknown']);

/** The line under the modes title: which of them are on. */
export function modesSummary(items, states) {
  const on = items.filter((m) => states?.[m.entity]?.state === 'on');
  if (!on.length) return 'All off';
  if (on.length === items.length && items.length > 1) return 'All on';
  return `${on.map((m) => m.name).join(', ')} on`;
}

/**
 * The house modes pop-up (header `modes`): the same dialog, one row per mode with its icon, name
 * and a switch that follows Home Assistant. A tap on a row (switch included) calls `onToggle(item)`
 * once; the switch only moves when Home Assistant's state does (`update(states)`). Done, a tap on
 * the scrim or Esc closes it. Returns { el, close(), update(states), isOpen() }.
 */
export function openModesSheet(host, { title, items, states, nameOf = (m) => m.name, onToggle, onClose }) {
  const rows = items.map((m) => {
    const sw = h('span.hc-switch', { 'aria-hidden': 'true' }, h('span.hc-switch-knob'));
    const state = h('span.hc-mode-state');
    const row = h('button.hc-mode', {
      type: 'button', role: 'switch', 'aria-checked': 'false', 'data-entity': m.entity,
      onclick: () => {
        if (row.disabled) return;
        haptic('medium');
        onToggle(m);
      },
    }, h('span.bubble', icon(m.icon, 18)), h('span.hc-mode-text', h('span.hc-mode-name', nameOf(m)), state), sw);
    return { m, row, state };
  });
  const list = h('div.hc-modes', ...rows.map((r) => r.row));
  const sheet = openDialog(host, {
    name: title, iconName: 'home', text: '', body: list, onClose,
    buttons: (closeIt) => [h('button.round.power.on.hc-confirm-ok', { type: 'button', onclick: () => { haptic('light'); closeIt(); } }, 'Done')],
  });

  function update(next) {
    for (const { m, row, state } of rows) {
      const st = next?.[m.entity]?.state;
      const on = st === 'on';
      const missing = st == null || UNAVAILABLE.has(st);
      row.setAttribute('aria-checked', String(on));
      row.classList.toggle('on', on);
      row.disabled = missing;
      row.classList.toggle('unavailable', missing);
      state.textContent = missing ? 'Unavailable' : on ? 'On' : 'Off';
    }
    sheet.sub.textContent = modesSummary(items, next);
  }
  update(states);
  return { el: sheet.el, close: sheet.close, update, isOpen: sheet.isOpen };
}
