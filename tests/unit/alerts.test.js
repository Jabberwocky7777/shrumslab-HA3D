// The header's alerts: what is read from an entity is never trusted. The feed and colour tests are
// ported from shrumslab-cards (tests/unit/feed.test.ts): both cards must read the same list alike.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrast, parseColor, textOn, toCss } from '../../src/ha/alert-colors.js';
import {
  acknowledgeAction, acknowledgeAllAction, feedAway, goToAction, isActive, readFeed, safeAction, shownItems,
} from '../../src/ha/alerts.js';
import { alertsSummary } from '../../src/ha/alerts-badge.js';
import { validatePlan } from '../../src/ha/validate.js';
import { demoStates } from '../harness/mock-hass.js';

const ENTITY = 'sensor.demo_house_alerts';
const home = (attributes, state = '1') => ({ [ENTITY]: { entity_id: ENTITY, state, attributes } });
const read = (alerts, feed = {}) => readFeed(home({ alerts }), { entity: ENTITY, ...feed });
const css = (value) => { const c = parseColor(value); return c && toCss(c); };

/* ---------- colours ---------- */

test('colours: every way to write one', () => {
  for (const red of ['#f00', '#FF0000', '#ff0000ff', 'red', ' Red ', 'rgb(255,0,0)', 'rgb(255 0 0)', 'rgba(255, 0, 0, 1)', 'rgb(255 0 0 / 100%)', 'hsl(0, 100%, 50%)', 'hsl(360deg 100% 50%)', [255, 0, 0]]) {
    assert.equal(css(red), 'rgb(255, 0, 0)', String(red));
  }
  assert.equal(css('hsl(240, 100%, 50%)'), 'rgb(0, 0, 255)');
  assert.equal(css('hsl(120, 100%, 25%)'), 'rgb(0, 128, 0)');
  assert.equal(css('rgba(1, 2, 3, 0.5)'), 'rgba(1, 2, 3, 0.5)');
  assert.equal(css('#0008'), 'rgba(0, 0, 0, 0.533)');
  assert.equal(css([0.4, 127.6, 255]), 'rgb(0, 128, 255)');
  assert.deepEqual(parseColor('#ffa500'), parseColor('orange'));
});

test('colours: hostile and broken values are never passed on', () => {
  const bad = ['red;', 'red; background: url(//example.com)', 'url(x)', 'var(--x)', 'rgb(1,2)', 'rgb(1,2,3', 'rgb(256,0,0)', 'rgb(-1,0,0)', 'rgb(1e2,0,0)', 'rgb(1,2,3,2)', 'hsl(0,101%,0%)', 'hsl(0,50,50)',
    'calc(1)', 'color-mix(in srgb, red, blue)', '#ff', '#fffff', '#ggg', '</style><script>', 'red}*{color:blue', 'red/**/', 'expression(1)',
    'inherit', 'initial', 'currentcolor', 'transparent', 'constructor', '__proto__', 'tostring', '', ' ', `#${'f'.repeat(100_000)}`, `rgb(${' '.repeat(100_000)}1,2,3)`, `red${' '.repeat(100)}`,
    [1, 2], [1, 2, 3, 4], [1, 2, 256], [-1, 0, 0], ['1', '2', '3'], [NaN, 0, 0], [null, 0, 0], ['red;', 0, 0], [[1], 2, 3], {}, { toString: () => 'red' }, null, undefined, 5, true];
  for (const value of bad) assert.equal(parseColor(value), undefined, String(JSON.stringify(value)).slice(0, 60));
});

test('the text on an alert\'s colour always reads', () => {
  for (const c of ['#ff0000', '#ffa000', '#006eff', 'purple', 'white', 'black', 'yellow', '#777777', '#808080']) {
    const color = parseColor(c);
    assert.ok(contrast(color, textOn(color)) >= 4.3, `${c}: ${contrast(color, textOn(color))}`);
  }
  assert.equal(toCss(textOn(parseColor('navy'))), 'rgb(255, 255, 255)');
  assert.equal(toCss(textOn(parseColor('yellow'))), 'rgb(11, 15, 24)');
});

/* ---------- the list ---------- */

test('a good list: fields, order, acknowledged last and not counted', () => {
  const items = read([
    { id: 'b', label: 'Bravo', css_color: 'red', priority: 5 },
    { id: 'seen', label: 'Seen', priority: 999, acknowledged: true },
    { id: 'a', label: 'Alpha', priority: '5', icon: 'mdi:door', entity: 'lock.demo_front_door', area: 'Hall', navigation_path: '/lovelace/doors' },
    { id: 7, label: 'Top', priority: 10, acknowledged: false },
  ]);
  assert.deepEqual(items.map((i) => i.label), ['Top', 'Alpha', 'Bravo', 'Seen']);
  assert.equal(items[0].id, '7');
  assert.deepEqual(items[1], { key: 'a', id: 'a', label: 'Alpha', color: undefined, icon: 'mdi:door', priority: 5, entity: 'lock.demo_front_door', acknowledged: false, area: 'Hall', path: '/lovelace/doors' });
  assert.equal(items.filter(isActive).length, 3);
  assert.equal(shownItems(items, { show_acknowledged: 'hide' }).length, 3);
  assert.equal(shownItems(items, { show_acknowledged: 'dim' }).length, 4);
  assert.equal(alertsSummary(items, false), '3 active');
  assert.equal(alertsSummary(items.slice(3), false), 'All good');
  assert.equal(alertsSummary([], true), 'Unavailable');
});

test('other field names and another attribute', () => {
  const states = home({ list: [{ key: 'x', title: 'Hello', rgb: [1, 2, 3], weight: 4, seen: 'True' }] });
  const [item] = readFeed(states, { entity: ENTITY, attribute: 'list', fields: { id: 'key', label: 'title', color: 'rgb', priority: 'weight', acknowledged: 'seen', icon: '' } });
  assert.deepEqual([item.id, item.label, item.color, item.priority, item.acknowledged], ['x', 'Hello', [1, 2, 3, 1], 4, true]);
});

test('a missing, broken or hostile list never throws', () => {
  for (const alerts of [undefined, null, 'text', 5, {}, { length: 3 }, [], [null, 1, 'x', [], [[]]], [{}], [{ label: '' }], [{ label: {} }], [{ label: ['x'] }]]) assert.deepEqual(read(alerts), []);
  assert.deepEqual(readFeed({}, { entity: ENTITY }), []);
  assert.deepEqual(readFeed({}, {}), []);
  assert.deepEqual(readFeed({}, undefined), []);
  const [odd] = read([{ id: {}, label: 'Odd', css_color: 'url(x)', priority: 'high', icon: 'javascript:alert(1) x', entity: '<b>', acknowledged: 'maybe', area: {}, navigation_path: 'javascript:alert(1)' }]);
  assert.deepEqual(odd, { key: '#1', id: '', label: 'Odd', color: undefined, icon: undefined, priority: 0, entity: undefined, acknowledged: false, area: undefined, path: undefined });
  for (const path of ['//example.com', '/\\example.com', 'https://example.com', 'data:text/html,x', '/a b', '/a\n']) {
    assert.equal(read([{ label: 'x', navigation_path: path }])[0].path, path === '/a\n' ? '/a' : undefined, path);
  }
  assert.equal(read([{ label: 'x', navigation_path: '#doors' }])[0].path, '#doors');
  assert.equal(read([{ label: 'L'.repeat(100_000) }])[0].label.length, 201);
  assert.equal(read([{ label: 'x', id: 'i'.repeat(300) }])[0].id, '', 'a long id is not cut into another one');
  assert.deepEqual(read([{ label: 'x', priority: '1e999' }, { label: 'y', priority: 1 }]).map((i) => i.label), ['y', 'x']);
});

test('keys stay unique, so a button never belongs to another alert', () => {
  const items = read([{ label: 'a' }, { label: 'b' }, { id: 'x', label: 'c' }, { id: 'x', label: 'd' }, { id: 'x#1', label: 'e' }]);
  assert.equal(new Set(items.map((i) => i.key)).size, 5);
});

test('an entity that is gone is not "all is well"', () => {
  assert.ok(feedAway({}, { entity: ENTITY }));
  assert.ok(feedAway(home({}, 'unavailable'), { entity: ENTITY }));
  assert.ok(!feedAway(home({}), { entity: ENTITY }));
});

/* ---------- actions ---------- */

const ACK = { action: 'perform-action', perform_action: 'script.demo_alert_acknowledge', data: { id: '{id}' } };
const ack = (action, id, more = {}) => acknowledgeAction({ entity: ENTITY, acknowledge_action: action }, { ...read([{ id, label: 'x' }])[0], ...more });

test('{id} goes into the string values of data, and nowhere else', () => {
  const action = { ...ACK, target: { area_id: '{id}' }, data: { id: '{id}', '{id}': 1, n: 5, deep: { list: ['{id}', 'a-{id}-{id}'] } } };
  const copy = structuredClone(action);
  assert.deepEqual(ack(action, 'door'), { ...action, data: { id: 'door', '{id}': 1, n: 5, deep: { list: ['door', 'a-door-door'] } } });
  assert.deepEqual(action, copy, 'the plan stays as it was');
});

test('an id cannot add keys or reach beyond its value', () => {
  for (const id of ['x", "entity_id": "lock.demo_front_door', "x'}, 'y': {'z", '{id}', "$& $1 $` $'", '__proto__', '{{ states }}', 'a\nb: c']) {
    const made = ack(ACK, id);
    assert.deepEqual(Object.keys(made), Object.keys(ACK));
    assert.deepEqual(Object.keys(made.data), ['id']);
    assert.equal(made.data.id, id);
  }
});

test('an id that names a lock or cover still cannot move it', () => {
  const run = (id) => safeAction(ack({ action: 'perform-action', perform_action: 'homeassistant.toggle', data: { entity_id: '{id}' } }, id));
  assert.equal(run('light.demo_kitchen_spots').action, 'perform-action');
  for (const id of ['lock.demo_front_door', 'light.demo_kitchen_spots, lock.demo_front_door', 'LOCK.demo_front_door']) {
    assert.deepEqual(run(id), { action: 'more-info', entity: 'lock.demo_front_door' }, id);
  }
  assert.equal(run('cover.demo_garage_door').entity, 'cover.demo_garage_door');
  assert.equal(run('all'), undefined, '"all" would reach the locks too');
  assert.equal(safeAction({ action: 'call-service', service: 'script.demo_alert_acknowledge' }).action, 'perform-action');
});

test('no acknowledge button without an action or an id, or once it is done', () => {
  assert.ok(ack(ACK, 'x'));
  assert.equal(ack(undefined, 'x'), undefined);
  assert.equal(ack({ action: 'none' }, 'x'), undefined);
  assert.equal(ack(ACK, ''), undefined);
  assert.equal(ack(ACK, 'x', { acknowledged: true }), undefined);
});

test('"Acknowledge all": the same action with the id "all", while there is something to acknowledge', () => {
  const feed = { entity: ENTITY, acknowledge_action: ACK };
  assert.deepEqual(acknowledgeAllAction(feed, read([{ id: 'a', label: 'a' }])).data, { id: 'all' });
  assert.equal(acknowledgeAllAction(feed, read([{ id: 'a', label: 'a', acknowledged: true }])), undefined);
  assert.equal(acknowledgeAllAction(feed, []), undefined);
  assert.equal(acknowledgeAllAction({ entity: ENTITY }, read([{ id: 'a', label: 'a' }])), undefined);
});

test('"Go to": the page, else the details, else nothing', () => {
  const to = (raw) => goToAction(read([{ label: 'x', ...raw }])[0]);
  assert.deepEqual(to({ navigation_path: '/a/b', entity: 'light.demo_a' }), { action: 'navigate', navigation_path: '/a/b' });
  assert.deepEqual(to({ navigation_path: 'javascript:x', entity: 'light.demo_a' }), { action: 'more-info', entity: 'light.demo_a' });
  assert.equal(to({}), undefined);
});

/* ---------- validatePlan ---------- */

const demo = JSON.parse(readFileSync(new URL('../../plans/demo.json', import.meta.url)));
const check = (alerts) => validatePlan({ ...structuredClone(demo), header: { alerts } }, { states: demoStates() });

test('header.alerts: the defaults', () => {
  const { config, warnings } = check({ entity: ENTITY });
  assert.deepEqual(warnings, []);
  assert.deepEqual(config.header.alerts, { entity: ENTITY, attribute: 'alerts', fields: {}, show_acknowledged: 'dim', acknowledge_action: null, hide_when_empty: true });
});

test('header.alerts: clear errors', () => {
  for (const [alerts, message] of [
    ['sensor.demo_x', /"header\.alerts" must be an object/],
    [[], /"header\.alerts" must be an object/],
    [{}, /"header\.alerts" needs an "entity"/],
    [{ entity: 'nope' }, /"header\.alerts\.entity" must be an entity id .* not "nope"/],
    [{ entity: ENTITY, attribute: 5 }, /"header\.alerts\.attribute" must be the name/],
    [{ entity: ENTITY, fields: { id: 5 } }, /"header\.alerts\.fields" must hold names/],
    [{ entity: ENTITY, fields: ['id'] }, /"header\.alerts\.fields" must hold names/],
    [{ entity: ENTITY, show_acknowledged: 'maybe' }, /"header\.alerts\.show_acknowledged" must be dim, hide, show, not "maybe"/],
    [{ entity: ENTITY, hide_when_empty: 'no' }, /"header\.alerts\.hide_when_empty" must be true or false/],
    [{ entity: ENTITY, acknowledge_action: 'x' }, /"header\.alerts\.acknowledge_action" must be an object/],
    [{ entity: ENTITY, acknowledge_action: { perform_action: 'script.demo_x' } }, /must be a "perform-action", not "undefined"/],
    [{ entity: ENTITY, acknowledge_action: { action: 'perform-action' } }, /acknowledge_action": needs "perform_action"/],
    [{ entity: ENTITY, acknowledge_action: { ...ACK, data: 'x' } }, /"data" must be an object/],
    [{ entity: ENTITY, acknowledge_action: { action: 'perform-action', perform_action: 'lock.unlock' } }, /acts on sensitive devices/],
    [{ entity: ENTITY, acknowledge_action: { ...ACK, target: { entity_id: 'lock.demo_front_door' } } }, /cannot target the sensitive device/],
  ]) assert.throws(() => check(alerts), message, JSON.stringify(alerts));
});

test('header.alerts: unknown keys and a missing entity are only warnings', () => {
  const { config, warnings } = check({ entity: 'sensor.demo_nowhere', entitty: 'x', fields: { title: 'name', constructor: 'x', label: 'name' } });
  assert.equal(warnings.length, 4);
  assert.match(warnings[0], /"header\.alerts" has unknown key "entitty" \(use entity, attribute/);
  assert.match(warnings[1], /"header\.alerts\.fields" has unknown field "title"/);
  assert.match(warnings[2], /unknown field "constructor"/);
  assert.equal(warnings[3], 'Header alerts: "sensor.demo_nowhere" was not found in Home Assistant');
  assert.equal(config.header.alerts.fields.label, 'name');
});
