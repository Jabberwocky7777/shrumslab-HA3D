// The plan's `header`: the home badge's house modes pop-up (`modes`), the button at the top right
// (`action`) and the alerts badge next to it (`alerts`, see alerts.js). Without `header` the badge is only a picture and the button is upstream's
// "everything on / off" power button, exactly as before.
import { ConfigError } from '../../upstream/config.js';
import { hasIcon } from '../../upstream/ui/icons.js';
import { domainOf, isSensitive } from './sensitive.js';
import { normalizeButton } from './floors.js';
import { normalizeAlerts } from './alerts.js';

/** What a mode may be: an on/off helper or a switch. Never a sensitive device. */
export const MODE_DOMAINS = new Set(['input_boolean', 'switch']);
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

function need(cond, msg) {
  if (!cond) throw new ConfigError(msg);
}

function normalizeModes(value, exists) {
  need(isObject(value), '"header.modes" must be an object with "items"');
  for (const key of Object.keys(value)) need(['title', 'items'].includes(key), `"header.modes" has unknown key "${key}" (use "title" and "items")`);
  need(value.title == null || (typeof value.title === 'string' && value.title.trim()), '"header.modes.title" must be some text');
  need(Array.isArray(value.items) && value.items.length > 0, '"header.modes.items" must be a list with at least one mode');
  const seen = new Set();
  const items = value.items.map((m, i) => {
    const what = `Header mode #${i + 1}`;
    need(isObject(m), `${what} must be an object such as { "entity": "input_boolean.your_guest_mode", "name": "Guest Mode" }`);
    need(typeof m.entity === 'string' && ENTITY_ID.test(m.entity), `${what} needs "entity": an entity id such as "input_boolean.your_guest_mode"`);
    need(!isSensitive(m.entity), `${what}: "${m.entity}" is a sensitive device and is never one tap; only input_boolean.* and switch.* can be modes`);
    need(MODE_DOMAINS.has(domainOf(m.entity)), `${what}: "${m.entity}" cannot be a mode; only input_boolean.* and switch.* can`);
    need(!seen.has(m.entity), `${what}: "${m.entity}" is listed twice`);
    seen.add(m.entity);
    need(m.name == null || (typeof m.name === 'string' && m.name.trim()), `${what} has a "name" that is not text`);
    need(m.icon == null || (typeof m.icon === 'string' && hasIcon(m.icon)), `${what} has unknown icon "${m.icon}"`);
    exists(m.entity, what);
    return { entity: m.entity, name: m.name?.trim() || null, icon: m.icon || 'switch' };
  });
  return { title: value.title?.trim() || 'Modes', items };
}

function normalizeHeaderAction(value, exists) {
  if (value === false) return { hidden: true, action: null };
  need(isObject(value), '"header.action" must be false (no button) or an object with "name", "icon" and "run"');
  need(typeof value.name === 'string' && value.name.trim(), '"header.action" needs a "name" (it is the button\'s label)');
  const action = normalizeButton({ ...value, id: 'header' }, 'Header action', exists, { allowToggle: false });
  return { hidden: false, action: { ...action, name: value.name.trim(), icon: value.icon || action.icon } };
}

/**
 * Adds `config.header` = { modes: { title, items } | null, action: <button> | null, hideAction, alerts | null }.
 * `action: null` with `hideAction: false` is the default power button.
 */
export function applyHeader(raw, config, { exists = () => {}, warn = () => {} } = {}) {
  const out = { modes: null, action: null, hideAction: false, alerts: null };
  config.header = out;
  if (raw.header == null) return config;
  need(isObject(raw.header), '"header" must be an object with "modes", "action" and/or "alerts"');
  for (const key of Object.keys(raw.header)) need(['modes', 'action', 'alerts'].includes(key), `"header" has unknown key "${key}" (use "modes", "action" and "alerts")`);
  if (raw.header.modes != null) out.modes = normalizeModes(raw.header.modes, exists);
  if (raw.header.action != null) {
    const { hidden, action } = normalizeHeaderAction(raw.header.action, exists);
    out.hideAction = hidden;
    out.action = action;
  }
  if (raw.header.alerts != null) out.alerts = normalizeAlerts(raw.header.alerts, { exists, warn });
  return config;
}
