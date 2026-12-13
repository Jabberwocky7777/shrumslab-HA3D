// The header's alerts: a list that one Home Assistant entity keeps in an attribute. The reading is
// ported from shrumslab-cards (src/lib/feed.ts, same author, MIT), so one sensor feeds both cards:
// keep the fields, the order and the checks the same. Everything in the list is untrusted: every
// field is checked here, and what does not fit is left out without an error.
import { ConfigError } from '../../upstream/config.js';
import { parseColor } from './alert-colors.js';
import { actionProblem, actionTargets, isSensitive } from './sensitive.js';

/** Where each field is found in an item, unless the plan's `fields` says otherwise. */
export const FEED_FIELDS = {
  id: 'id', label: 'label', color: 'css_color', icon: 'icon', priority: 'priority', entity: 'entity',
  acknowledged: 'acknowledged', area: 'area', navigation_path: 'navigation_path',
};

const MAX_TEXT = 200;
const MAX_ID = 255;
const ICON = /^[\w-]{1,40}:[\w-]{1,80}$/;
const ENTITY = /^[a-z0-9_]+\.[a-z0-9_]+$/;
/** A page of this Home Assistant: "/…" or "#…", but not "//another.site". */
const PATH = /^(#|\/(?![/\\]))[^\s\\]*$/;
const YES = ['true', 'on', 'yes', '1'];

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** A string or a number as text; nothing else is. */
const plain = (value) => (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) ? String(value).trim() : '');
const numberOf = (value) => {
  const n = Number(plain(value));
  return Number.isFinite(n) ? n : 0;
};
const short = (value) => {
  const text = plain(value);
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
};
const matching = (value, re) => {
  const text = plain(value);
  return text.length <= MAX_ID && re.test(text) ? text : undefined;
};

/** Every usable alert, also the acknowledged ones: most important first, then by label, acknowledged last. */
export function readFeed(states, feed) {
  const list = feed?.entity ? states?.[feed.entity]?.attributes?.[feed.attribute || 'alerts'] : null;
  if (!Array.isArray(list)) return [];
  const from = { ...FEED_FIELDS, ...Object.fromEntries(Object.entries(feed.fields ?? {}).filter(([, v]) => v)) };
  const keys = new Set();
  const items = [];
  for (const raw of list) {
    if (!isObject(raw)) continue;
    const label = short(raw[from.label]);
    if (!label) continue;
    const id = plain(raw[from.id]);
    let key = id; // unique in the list, also when ids are missing or used twice
    for (let n = 1; !key || keys.has(key); n++) key = `${id}#${n}`;
    keys.add(key);
    items.push({
      key, label,
      id: id.length <= MAX_ID ? id : '', // cut short it would be another alert
      color: parseColor(raw[from.color]), // undefined: the warning colour
      icon: matching(raw[from.icon], ICON),
      priority: numberOf(raw[from.priority]),
      entity: matching(raw[from.entity], ENTITY),
      acknowledged: YES.includes(String(raw[from.acknowledged]).toLowerCase()),
      area: short(raw[from.area]) || undefined,
      path: matching(raw[from.navigation_path], PATH),
    });
  }
  return items.sort((a, b) => Number(a.acknowledged) - Number(b.acknowledged) || b.priority - a.priority || a.label.localeCompare(b.label));
}

export const isActive = (item) => !item.acknowledged;

/** The alerts the pop-up lists: without the acknowledged ones when the plan hides them. */
export const shownItems = (items, feed) => (feed.show_acknowledged === 'hide' ? items.filter(isActive) : items);

/** The entity is missing or unavailable: an empty list then does not mean that all is well. */
export const feedAway = (states, feed) => Boolean(feed?.entity) && (states?.[feed.entity]?.state ?? 'unavailable') === 'unavailable';

const ID = /\{id\}/g;
const fill = (value, id) => {
  // a function, because "$&" in an id means something to replace()
  if (typeof value === 'string') return value.replace(ID, () => id);
  if (Array.isArray(value)) return value.map((v) => fill(v, id));
  return isObject(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, id)])) : value;
};

const withId = (action, id) => (action.data ? { ...action, data: fill(action.data, id) } : action);
const canAcknowledge = (feed) => Boolean(feed.acknowledge_action?.action) && feed.acknowledge_action.action !== 'none';

/**
 * The acknowledge action of one alert: `{id}` in the string values of its `data` becomes the
 * alert's id. Keys, the action's name and its target stay as they are.
 */
export function acknowledgeAction(feed, item) {
  return canAcknowledge(feed) && !item.acknowledged && item.id ? withId(feed.acknowledge_action, item.id) : undefined;
}

/** "Acknowledge all": the same action with `all` as the id, while something can be acknowledged. */
export function acknowledgeAllAction(feed, items) {
  return items.some((item) => acknowledgeAction(feed, item)) ? withId(feed.acknowledge_action, 'all') : undefined;
}

/**
 * An acknowledge action with an id filled in, checked again like any action of the plan: the id
 * comes from the list, so it may name a lock where the plan only had `{id}`. That opens the lock's
 * more-info; anything else that is not allowed is undefined.
 */
export function safeAction(action) {
  if (!actionProblem(undefined, action)) return action.action === 'call-service' ? { ...action, action: 'perform-action' } : action;
  const entity = actionTargets(action).find((id) => ENTITY.test(id) && isSensitive(id));
  return entity ? { action: 'more-info', entity } : undefined;
}

/** Where "Go to" leads: the alert's page, or the details of its entity. */
export function goToAction(item) {
  if (item.path) return { action: 'navigate', navigation_path: item.path };
  return item.entity ? { action: 'more-info', entity: item.entity } : undefined;
}

/* ---------- the plan's `header.alerts` ---------- */

const KEYS = ['entity', 'attribute', 'fields', 'show_acknowledged', 'acknowledge_action', 'hide_when_empty'];
const SHOW = ['dim', 'hide', 'show'];

function need(cond, msg) {
  if (!cond) throw new ConfigError(msg);
}

/** Checks `header.alerts` and fills in its defaults. Unknown keys are only warnings. */
export function normalizeAlerts(value, { exists = () => {}, warn = () => {} } = {}) {
  need(isObject(value), '"header.alerts" must be an object such as { "entity": "sensor.your_house_alerts" }');
  for (const key of Object.keys(value)) if (!KEYS.includes(key)) warn(`"header.alerts" has unknown key "${key}" (use ${KEYS.join(', ')})`);
  need(value.entity != null && value.entity !== '', '"header.alerts" needs an "entity": the one with the list of alerts, such as "sensor.your_house_alerts"');
  need(typeof value.entity === 'string' && ENTITY.test(value.entity), `"header.alerts.entity" must be an entity id such as "sensor.your_house_alerts", not "${value.entity}"`);
  need(value.attribute == null || (typeof value.attribute === 'string' && value.attribute.trim()), '"header.alerts.attribute" must be the name of an attribute');
  const fields = value.fields ?? {};
  need(isObject(fields) && Object.values(fields).every((v) => v == null || typeof v === 'string'), '"header.alerts.fields" must hold names, such as { "label": "title" }');
  for (const key of Object.keys(fields)) if (!Object.hasOwn(FEED_FIELDS, key)) warn(`"header.alerts.fields" has unknown field "${key}" (use ${Object.keys(FEED_FIELDS).join(', ')})`);
  need(value.show_acknowledged == null || SHOW.includes(value.show_acknowledged), `"header.alerts.show_acknowledged" must be ${SHOW.join(', ')}, not "${value.show_acknowledged}"`);
  need(value.hide_when_empty == null || typeof value.hide_when_empty === 'boolean', '"header.alerts.hide_when_empty" must be true or false');
  const action = value.acknowledge_action;
  if (action != null) {
    need(isObject(action), '"header.alerts.acknowledge_action" must be an object such as { "action": "perform-action", "perform_action": "script.your_alert_acknowledge" }');
    need(['perform-action', 'call-service', 'none'].includes(action.action), `"header.alerts.acknowledge_action" must be a "perform-action", not "${action.action}"`);
    need(action.data == null || isObject(action.data), '"header.alerts.acknowledge_action": "data" must be an object such as { "id": "{id}" }');
    const problem = actionProblem(undefined, action);
    need(!problem, `"header.alerts.acknowledge_action": ${problem}`);
  }
  exists(value.entity, 'Header alerts');
  return {
    entity: value.entity,
    attribute: value.attribute?.trim() || 'alerts',
    fields,
    show_acknowledged: value.show_acknowledged ?? 'dim',
    acknowledge_action: action ?? null,
    hide_when_empty: value.hide_when_empty ?? true,
  };
}
