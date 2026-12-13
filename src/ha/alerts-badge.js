// The header's alerts (`header.alerts`): the round pill with the number of active alerts, and the
// pop-up that lists them. Both only change when Home Assistant's entity does: plain DOM, nothing per
// frame and nothing in the 3D view. Texts go in as text nodes, colours as numbers (alert-colors.js)
// through CSS custom properties.
import { h } from '../../upstream/ui/dom.js';
import { icon } from '../../upstream/ui/icons.js';
import { haptic } from '../../upstream/bridge.js';
import { openDialog } from './confirm-sheet.js';
import { parseColor, textOn, toCss } from './alert-colors.js';
import {
  acknowledgeAction, acknowledgeAllAction, feedAway, goToAction, isActive, readFeed, safeAction, shownItems,
} from './alerts.js';

export const CLOSE_AFTER_MS = 30_000; // without a touch, the pop-up closes by itself
const WARNING = [255, 166, 0, 1]; // Home Assistant's own --warning-color

/** An alert's icon is Home Assistant's (mdi:door): its <ha-icon> draws it. Outside Home Assistant, one of the card's. */
function alertIcon(name, fallback, size) {
  if (!customElements.get('ha-icon')) return icon(fallback, size, 2.2);
  const el = h('ha-icon', { icon: name, 'aria-hidden': 'true' });
  el.style.setProperty('--mdc-icon-size', `${size}px`);
  return el;
}

const alertsLabel = (n) => `${n} ${n === 1 ? 'alert' : 'alerts'}`;

/** The line under the pop-up's title. */
export function alertsSummary(items, away) {
  if (away) return 'Unavailable';
  const active = items.filter(isActive).length;
  return active ? `${active} active` : 'All good';
}

/**
 * The badge, with its pop-up. `host()` is the element the pop-up goes in, `run(action)` hands an
 * action to Home Assistant. Returns { el, sync(hass), dispose() }; `sync` does nothing while the
 * entity and the theme are the same.
 */
export function createAlerts(feed, { card, host, run }) {
  let states = null;
  let items = [];
  let warning = WARNING;
  let seen = null;
  let sheet = null;

  const symbol = h('span.hc-alerts-icon');
  const count = h('span.hc-alerts-count');
  const el = h('button.hc-alerts', {
    type: 'button', 'aria-haspopup': 'dialog', hidden: true,
    onclick: () => {
      haptic('light');
      sheet = openAlertsSheet(host(), feed, { run, onClose: () => { sheet = null; } });
      sheet.update(items, states, warning);
    },
  }, symbol, count);
  let drawn = '';

  function paint() {
    const active = items.filter(isActive);
    const top = active[0];
    const away = feedAway(states, feed);
    el.hidden = !top && feed.hide_when_empty;
    el.classList.toggle('quiet', !top);
    // an empty list of an entity that is gone does not mean that all is well
    const want = top ? top.icon || 'mdi:bell' : away ? '?' : 'ok';
    if (want !== drawn) {
      drawn = want;
      symbol.replaceChildren(top ? alertIcon(want, 'bell', 19) : icon(away ? 'alert' : 'check', 19, 2.2));
    }
    count.textContent = !top ? '' : active.length > 99 ? '99+' : String(active.length);
    const label = top ? `${alertsLabel(active.length)}: ${top.label}` : away ? 'Alerts: unavailable' : 'No alerts';
    el.setAttribute('aria-label', label);
    el.title = label;
    if (top) {
      const [r, g, b] = top.color ?? warning; // the pill is opaque, so its text always reads
      el.style.setProperty('--alert', toCss([r, g, b]));
      el.style.setProperty('--alert-text', toCss(textOn([r, g, b])));
    } else {
      el.style.removeProperty('--alert');
      el.style.removeProperty('--alert-text');
    }
  }

  return {
    el,
    sync(hass) {
      const st = hass.states[feed.entity];
      if (seen && seen.st === st && seen.themes === hass.themes) return;
      seen = { st, themes: hass.themes };
      states = hass.states;
      items = readFeed(states, feed);
      warning = parseColor(getComputedStyle(card).getPropertyValue('--warning-color')) ?? WARNING;
      paint();
      sheet?.update(items, states, warning);
    },
    dispose() { sheet?.close(); },
  };
}

/**
 * The alerts pop-up, in the dialog of the confirmation and the house modes: one row per alert with
 * Go to and Acknowledge. Closes with its ✕, a tap outside, Esc or after 30 seconds without a touch.
 */
function openAlertsSheet(host, feed, { run, onClose }) {
  const rows = new Map(); // key -> row: a row stays the same element while its alert is listed
  const list = h('div.hc-alert-list');
  const none = h('div.hc-alert-none');
  let items = [];
  let timer = 0;

  // A dialog of Home Assistant or another page needs the screen for itself.
  function act(action) {
    const safe = action && safeAction(action);
    if (!safe) return;
    haptic('medium');
    if (safe.action !== 'perform-action' || safe.confirmation) sheet.close();
    run(safe);
  }
  const all = h('button.round.power.on.hc-confirm-ok.hc-alerts-all', { type: 'button', onclick: () => act(acknowledgeAllAction(feed, items)) }, 'Acknowledge all');

  const sheet = openDialog(host, {
    name: 'Alerts', iconName: 'bell', text: '', body: [list, none], className: 'hc-alerts-sheet', closeButton: true,
    buttons: () => [all],
    onClose: () => { clearTimeout(timer); onClose(); },
  });
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(sheet.close, CLOSE_AFTER_MS);
  };
  for (const type of ['pointerdown', 'keydown', 'wheel']) sheet.el.addEventListener(type, restart, { passive: true });
  restart();

  function createRow(first) {
    let item = first;
    let drawn = '';
    const symbol = h('span.hc-alert-icon');
    const label = h('div.hc-alert-label');
    const below = h('div.hc-alert-area');
    const go = h('button.hc-alert-go', {
      type: 'button',
      onclick: () => {
        const action = goToAction(item); // a page of this Home Assistant or a more-info: checked when it was read
        if (!action) return;
        haptic('light');
        sheet.close();
        run(action);
      },
    }, 'Go to');
    const ack = h('button.hc-alert-ack', { type: 'button', onclick: () => act(acknowledgeAction(feed, item)) }, 'Acknowledge');
    const does = h('div.hc-alert-does', go, ack);
    const el = h('div.hc-alert', { role: 'listitem' },
      h('span.hc-alert-dot', { 'aria-hidden': 'true' }), symbol, h('div.hc-alert-text', label, below), does);
    return {
      el,
      update(next, warning) {
        item = next;
        el.style.setProperty('--alert', toCss(item.color ?? warning));
        el.classList.toggle('dim', item.acknowledged && feed.show_acknowledged !== 'show');
        const want = item.icon || 'mdi:alert-circle';
        if (want !== drawn) { drawn = want; symbol.replaceChildren(alertIcon(want, 'alert', 20)); }
        label.textContent = item.label;
        below.textContent = [item.area, item.acknowledged ? 'Acknowledged' : ''].filter(Boolean).join(' · ');
        below.hidden = !below.textContent;
        go.hidden = !goToAction(item);
        ack.hidden = !acknowledgeAction(feed, item);
        does.hidden = go.hidden && ack.hidden;
        go.setAttribute('aria-label', `Go to: ${item.label}`);
        ack.setAttribute('aria-label', `Acknowledge: ${item.label}`);
      },
    };
  }

  function update(next, states, warning) {
    items = next;
    const away = feedAway(states, feed);
    const shown = shownItems(items, feed);
    const keep = new Set(shown.map((item) => item.key));
    for (const [key, row] of rows) if (!keep.has(key)) { row.el.remove(); rows.delete(key); }
    shown.forEach((item, i) => {
      let row = rows.get(item.key);
      if (!row) { row = createRow(item); rows.set(item.key, row); }
      row.update(item, warning);
      if (list.children[i] !== row.el) list.insertBefore(row.el, list.children[i] ?? null);
    });
    list.hidden = !shown.length;
    if (shown.length) list.setAttribute('role', 'list');
    else list.removeAttribute('role');
    none.hidden = shown.length > 0;
    none.textContent = away ? 'The alerts are not available right now.' : 'Nothing needs attention.';
    sheet.sub.textContent = alertsSummary(items, away);
    all.parentElement.hidden = !acknowledgeAllAction(feed, items);
  }

  return { update, close: sheet.close };
}
