import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePlan } from '../../src/ha/validate.js';
import { modesSummary } from '../../src/ha/confirm-sheet.js';
import { demoStates } from '../harness/mock-hass.js';

const demo = JSON.parse(readFileSync(new URL('../../plans/demo.json', import.meta.url)));
const withHeader = (header) => ({ ...structuredClone(demo), header });
const mode = (entity, extra = {}) => ({ entity, name: 'Mode', ...extra });
const modes = (...items) => withHeader({ modes: { items } });
const action = (a) => withHeader({ action: a });

test('the demo header: three modes and the Unoccupied button, every entity in the mock', () => {
  const { config, warnings } = validatePlan(demo, { states: demoStates() });
  assert.deepEqual(warnings, []);
  assert.equal(config.header.modes.title, 'House modes');
  assert.deepEqual(config.header.modes.items.map((m) => [m.entity, m.name, m.icon]), [
    ['input_boolean.demo_guest_mode', 'Guest Mode', 'users'],
    ['input_boolean.demo_holiday_mode', 'Holiday Mode', 'sparkles'],
    ['input_boolean.demo_vacation_mode', 'Vacation Mode', 'plane'],
  ]);
  const a = config.header.action;
  assert.deepEqual([a.name, a.icon, a.run, a.builtin, a.confirmation], ['Unoccupied', 'moon', 'script.demo_unoccupied_whole_house', null, { text: 'Set the whole house to unoccupied?' }]);
  assert.equal(config.header.hideAction, false);
});

test('without "header": no modes and the default power button', () => {
  const plan = structuredClone(demo);
  delete plan.header;
  assert.deepEqual(validatePlan(plan).config.header, { modes: null, action: null, hideAction: false, alerts: null });
});

test('modes may be input_boolean or switch entities', () => {
  const { config } = validatePlan(modes(mode('input_boolean.demo_a'), { entity: 'switch.demo_b' }));
  assert.equal(config.header.modes.title, 'Modes'); // the default title
  assert.deepEqual(config.header.modes.items.map((m) => [m.entity, m.icon]), [['input_boolean.demo_a', 'switch'], ['switch.demo_b', 'switch']]);
  assert.equal(config.header.modes.items[1].name, null); // the friendly name, at run time
});

test('sensitive domains are never a mode', () => {
  for (const entity of ['lock.demo_front_door', 'cover.demo_garage_door', 'alarm_control_panel.demo_alarm', 'valve.demo_water', 'siren.demo_siren', 'camera.demo_porch']) {
    assert.throws(() => validatePlan(modes(mode(entity))), /sensitive device and is never one tap/, entity);
  }
});

test('other domains are rejected with the allowed ones named', () => {
  for (const entity of ['light.demo_living_ceiling', 'script.demo_movie_mode', 'scene.demo_movie', 'fan.demo_rec_fan', 'input_select.demo_mode', 'climate.demo_thermostat']) {
    assert.throws(() => validatePlan(modes(mode(entity))), /cannot be a mode; only input_boolean\.\* and switch\.\* can/, entity);
  }
});

test('modes: a list, valid ids, known icons, no duplicates, no unknown keys', () => {
  assert.throws(() => validatePlan(withHeader({ modes: { items: [] } })), /at least one mode/);
  assert.throws(() => validatePlan(withHeader({ modes: [mode('input_boolean.demo_a')] })), /"header.modes" must be an object/);
  assert.throws(() => validatePlan(modes(mode('Input_Boolean.Guest Mode'))), /needs "entity"/);
  assert.throws(() => validatePlan(modes(mode('input_boolean.demo_a', { icon: 'unicorn' }))), /unknown icon "unicorn"/);
  assert.throws(() => validatePlan(modes(mode('input_boolean.demo_a'), mode('input_boolean.demo_a'))), /listed twice/);
  assert.throws(() => validatePlan(withHeader({ modes: { items: [mode('input_boolean.demo_a')], tittle: 'x' } })), /unknown key "tittle"/);
  assert.throws(() => validatePlan(withHeader({ mode: {} })), /"header" has unknown key "mode"/);
  assert.throws(() => validatePlan(withHeader('modes')), /"header" must be an object/);
});

test('a missing mode entity is a warning, not an error', () => {
  const { warnings } = validatePlan(modes(mode('input_boolean.demo_nowhere')), { states: demoStates() });
  assert.deepEqual(warnings, ['Header mode #1: "input_boolean.demo_nowhere" was not found in Home Assistant']);
});

test('header.action: false hides the button', () => {
  const { config } = validatePlan(action(false));
  assert.deepEqual([config.header.action, config.header.hideAction], [null, true]);
  assert.throws(() => validatePlan(action(true)), /must be false \(no button\) or an object/);
});

test('header.action follows the floor buttons\' run rules', () => {
  assert.equal(validatePlan(action({ name: 'Go', run: 'scene.demo_movie' })).config.header.action.run, 'scene.demo_movie');
  const off = validatePlan(action({ name: 'Off', builtin: 'all_off' })).config.header.action;
  assert.deepEqual([off.builtin, off.icon], ['all_off', 'moon']);
  for (const run of ['light.demo_living_ceiling', 'lock.demo_front_door', 'input_boolean.demo_guest_mode', 'not an entity']) {
    assert.throws(() => validatePlan(action({ name: 'Bad', run })), /"run" may only be a script\.\* or scene\.\* entity/, run);
  }
  assert.throws(() => validatePlan(action({ name: 'Bad', builtin: 'everything' })), /unknown "builtin"/);
  assert.throws(() => validatePlan(action({ name: 'Bad' })), /exactly one of "run" \(a script or scene\) or "builtin"/);
  assert.throws(() => validatePlan(action({ name: 'Bad', run: 'script.demo_a', builtin: 'all_on' })), /not several/);
  assert.throws(() => validatePlan(action({ name: 'Bad', toggle: 'input_boolean.demo_guest_mode' })), /"toggle" is not supported here/);
  assert.throws(() => validatePlan(action({ run: 'script.demo_a' })), /needs a "name"/);
  assert.throws(() => validatePlan(action({ name: 'Bad', run: 'script.demo_a', icon: 'unicorn' })), /unknown icon/);
});

test('header.action confirmation needs text, and active_when works as on floor buttons', () => {
  assert.throws(() => validatePlan(action({ name: 'Go', run: 'script.demo_a', confirmation: { text: 42 } })), /"confirmation" needs "text" to be some text/);
  assert.throws(() => validatePlan(action({ name: 'Go', run: 'script.demo_a', confirmation: 'yes' })), /"confirmation" must be true or/);
  const a = validatePlan(action({ name: 'Go', run: 'script.demo_a', confirmation: true, active_when: { entity: 'input_boolean.demo_a', state: 'on' } })).config.header.action;
  assert.deepEqual([a.confirmation, a.activeWhen], [{ text: null }, [{ entity: 'input_boolean.demo_a', state: 'on' }]]);
});

test('the modes line: which are on', () => {
  const items = [{ entity: 'input_boolean.demo_a', name: 'A' }, { entity: 'input_boolean.demo_b', name: 'B' }];
  const st = (a, b) => ({ 'input_boolean.demo_a': { state: a }, 'input_boolean.demo_b': { state: b } });
  assert.equal(modesSummary(items, st('off', 'off')), 'All off');
  assert.equal(modesSummary(items, st('on', 'off')), 'A on');
  assert.equal(modesSummary(items, st('on', 'on')), 'All on');
});
