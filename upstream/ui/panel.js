// The control panel that lives in the menu bar popover: header, scenes, rooms,
// device tiles and the detail sheets for a light or an AC.
import * as THREE from 'three';
import { h, clamp, createSlider, createColorPad, openMenu } from './dom.js';
import { icon } from './icons.js';
import { lightColor } from '../three/lights.js';
import { MODE_COLORS } from '../three/ac.js';
import { AC_SWINGS } from '../store.js';
import { haptic, isPhone } from '../bridge.js';

const MODE_LABEL = { cool: 'Cool', heat: 'Heat', dry: 'Dry', fan: 'Fan', auto: 'Auto' };
const FAN_LABEL = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', turbo: 'Turbo' };
const SWING_LABEL = { swing: 'Swing', l1: 'L1', l2: 'L2', l3: 'L3', l4: 'L4', l5: 'L5', off: 'Off' };
const SWATCHES = ['#ff5a4f', '#ff9a3c', '#ffd84a', '#5fe08a', '#42d6e8', '#4f8dff', '#8b5cff', '#ff5fc4'];

const TEMP_GRADIENT = 'linear-gradient(90deg, #2f7df6 0%, #58b4f5 34%, #f3e2c0 62%, #f6a54a 82%, #f0762c 100%)';
const DIM_GRADIENT = 'linear-gradient(90deg, #4a4f5e 0%, #b9a98c 45%, #ffe2b0 100%)';
const KELVIN_GRADIENT = 'linear-gradient(90deg, #ff9438 0%, #ffbd7a 30%, #ffe2c2 62%, #dfe9ff 100%)';

const NAVY = new THREE.Color('#17274f');
const tmp = new THREE.Color();
const css = (c) => `#${c.getHexString()}`;

function lightStatus(cfg, s) {
  if (!s.on) return 'Off';
  return cfg.capabilities.includes('brightness') ? `${Math.round(s.brightness * 100)}%` : 'On';
}

function acTemperatureColor(target, cfg) {
  const t = clamp((target - cfg.min) / (cfg.max - cfg.min), 0, 1);
  return tmp.set('#1c4fc0').lerp(new THREE.Color('#8a3d12'), t).clone();
}

// ha3d: extra hooks for the Home Assistant card (all optional):
//   onScene(scene)        runs a scene instead of store.applyScene (scenes with `run`)
//   entityTile(cfg)       builds the tile of a plan `entities` item: { el, cfg, kind: 'entity', update }
//   availability(kind,id) null, or why the device cannot be used right now ('Unavailable', 'Not found')
//   tempUnit              '°C' (default) or '°F', shown on the AC sheet
//   floor                 the floor shown first (src/ha/floors.js); every room has a `storey`
//   floorBar              an element shown above the room tabs (the floor switcher), or null
//   floorActions(floorId) the floor's buttons for the scenes row: [{ id, name, icon, run(), active() }]
//   lightAction(cfg, g)   a light's own tap_action / hold_action / double_tap_action: true when it ran one
//   sceneActive(scene)    true / false for a scene with `run` (its active_when), or null: upstream's rule
//   headerExtra()         more under the home's name (house power, who is away): nodes or strings
//   roomNote(roomId)      a short reading on a room's tab ("21.5°"), or null
//   lightNote(cfg, on)    more on a light's tile ("18 W"), or null
//   roomsTrailer          an element at the end of the room tabs (the heat map toggle), or null
//   badge                 the element in place of the home badge (a button for house modes), or null
//   alerts                an element between the home's name and the header's buttons (the alerts badge)
//   headerButton          the top-right button: undefined (everything on / off), false (none) or
//                         { name, icon, run(), active() }
export function createPanel(root, config, store, { onFocus, onMenu, onScene = null, entityTile = null, availability = () => null, tempUnit = '°C', floor = null, floorBar = null, floorActions = () => [], lightAction = () => false, sceneActive = () => null, headerExtra = () => [], roomNote = () => null, lightNote = () => null, roomsTrailer = null, badge = null, alerts = null, headerButton = undefined }) {
  const { state } = store;
  const ui = { room: 'all', sheet: null, floor }; // ha3d: floor
  const roomFloor = new Map(config.rooms.map((r) => [r.id, r.storey ?? null])); // ha3d
  const onFloor = (cfg) => !ui.floor || roomFloor.get(cfg.room) === ui.floor; // ha3d
  const floorName = () => config.floors?.find((f) => f.id === ui.floor)?.name; // ha3d
  let world = null;
  const roomName = new Map(config.rooms.map((r) => [r.id, r.name]));
  const partOf = new Map(config.rooms.filter((r) => r.partOf).map((r) => [r.id, r.partOf])); // ha3d: rooms in several parts
  const groupOf = (id) => partOf.get(id) ?? id; // ha3d: a part's devices are listed under its main room
  const counted = (l) => !l.placeholder; // ha3d: placeholder lights are drawn but never counted

  /* ---------- skeleton ---------- */

  const canvas = h('canvas', { tabindex: -1 });
  const tooltip = h('div.tooltip');
  const homeSub = h('div.home-sub');
  // ha3d: the plan's own header button, or none at all
  const customButton = headerButton && typeof headerButton === 'object';
  const power = headerButton === false ? null : customButton
    ? h('button.round.power.header-action', { title: headerButton.name, 'aria-label': headerButton.name, onclick: () => { haptic('medium'); headerButton.run(); } }, icon(headerButton.icon, 21, 2.2))
    : h('button.round.power', { title: 'Everything on / off', 'aria-label': 'Toggle everything', onclick: toggleEverything }, icon('power', 21, 2.2));
  const gear = h('button.round', { title: 'Floor plan', 'aria-label': 'Floor plan menu', onclick: () => onMenu(gear) }, icon('settings', 17));
  // ha3d: the AI Access badge is gone together with AI Access itself.

  const scenes = h('div.scenes');
  const rooms = h('div.rooms');
  const listTitle = h('span.title');
  const grid = h('div.grid');
  const panel = h('section.panel',
    scenes, floorBar, rooms, // ha3d: floorBar
    h('div.list-head', listTitle,
      h('button.pill', { onclick: () => bulk(true) }, 'All on'),
      h('button.pill', { onclick: () => bulk(false) }, 'All off')),
    h('div.devices', grid));
  const sheet = h('section.sheet.hidden');
  sheet.inert = true;
  const toastEl = h('div.panel-toast');

  const clip = h('div.card-clip',
    h('div.stage', canvas),
    h('div.tint'),
    h('header.top',
      h('div.home', badge || h('div.home-badge', icon('home', 17)), // ha3d: badge
        h('div', h('div.home-name', config.name), homeSub)),
      alerts, gear, power), // ha3d: alerts
    tooltip, panel, sheet, toastEl);
  const card = h('div.card.booting', h('div.notch'), clip);
  root.replaceChildren(card);

  /* ---------- scenes ---------- */

  const sceneButtons = new Map();
  for (const s of config.scenes) {
    const b = h('button.scene', { onclick: () => { haptic('medium'); if (onScene) onScene(s); else store.applyScene(s.id); } }, icon(s.icon, 19), s.name);
    sceneButtons.set(s.id, b);
    scenes.append(b);
  }
  // ha3d: the selected floor's own buttons come first in the scenes row.
  let actionButtons = [];
  function renderFloorActions() {
    for (const { b } of actionButtons) b.remove();
    actionButtons = floorActions(ui.floor).map((a) => ({
      a, b: h('button.scene.floor-action', { 'data-action': a.id, onclick: () => { haptic('medium'); a.run(); } }, icon(a.icon, 19), a.name),
    }));
    scenes.prepend(...actionButtons.map(({ b }) => b));
    scenes.style.display = scenes.children.length ? '' : 'none';
  }
  renderFloorActions();

  /* ---------- rooms ---------- */

  const roomButtons = new Map();
  // ha3d: a room gets a tab only when a light, AC or plan entity is in it, unless the plan says "tab": true/false
  const used = new Set([...config.lights, ...config.acs, ...(config.entities || [])].map((d) => groupOf(d.room))); // ha3d: parts
  const tabbed = config.rooms.filter((r) => !r.partOf && (typeof r.tab === 'boolean' ? r.tab : used.has(r.id))); // ha3d: a part has no tab
  for (const r of [{ id: 'all', name: 'All' }, ...tabbed]) {
    const count = h('span.count.zero', '0');
    const reading = h('span.reading'); // ha3d: roomNote
    const b = h('button.room', { onclick: () => { haptic('tick'); selectRoom(r.id); } }, r.name, reading, count);
    roomButtons.set(r.id, { b, count, reading });
    rooms.append(b);
  }
  if (roomsTrailer) rooms.append(roomsTrailer); // ha3d
  for (const [rid, { b }] of roomButtons) b.hidden = rid !== 'all' && Boolean(ui.floor) && roomFloor.get(rid) !== ui.floor; // ha3d

  // ha3d: show one floor: its room tabs, tiles and buttons.
  function selectFloor(id) {
    if (id === ui.floor) return;
    ui.floor = id;
    ui.room = 'all';
    for (const [rid, { b }] of roomButtons) b.hidden = rid !== 'all' && roomFloor.get(rid) !== ui.floor;
    renderFloorActions();
    layoutTiles();
    update();
    onFocus(null);
  }

  function selectRoom(id) {
    id = groupOf(id); // ha3d
    if (ui.room === id) id = 'all';
    ui.room = id;
    layoutTiles();
    update();
    roomButtons.get(id)?.b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); // ha3d: rooms without a tab
    onFocus(id === 'all' ? null : { kind: 'room', id });
  }

  function inScope(cfg) {
    return onFloor(cfg) && (ui.room === 'all' || groupOf(cfg.room) === ui.room); // ha3d: floor, parts
  }

  function bulk(on) {
    haptic('medium');
    if (ui.room === 'all' && config.floors?.length <= 1) { store.setAllLights(on); return; }
    for (const l of config.lights) if (inScope(l)) store.setLight(l.id, { on }); // ha3d: this floor
  }

  function toggleEverything() {
    haptic('heavy');
    const anyOn = Object.values(state.lights).some((l) => l.on) || Object.values(state.acs).some((a) => a.on);
    if (anyOn) {
      store.setAllLights(false);
      for (const id of Object.keys(state.acs)) store.setAC(id, { on: false });
    } else {
      store.setAllLights(true);
    }
  }

  /* ---------- tiles ---------- */

  const tiles = new Map();

  function lightTile(cfg) {
    const dimmable = cfg.capabilities.includes('brightness');
    const hasSheet = cfg.capabilities.length > 0;
    const sub = h('div.tile-sub');
    // A phone has no room for the button: touching and holding the tile opens the sheet there.
    const more = hasSheet && !isPhone
      ? h('button.tile-more', { 'aria-label': `${cfg.name} settings`, onclick: (e) => { e.stopPropagation(); openSheet({ kind: 'light', id: cfg.id }); } }, icon('sliders', 15))
      : null;
    const el = h(`div.tile${dimmable ? '.dimmable' : ''}`, { role: 'button', tabindex: 0, 'aria-label': cfg.name },
      h('div.bubble', icon(cfg.tileIcon || (cfg.capabilities.length ? cfg.type : 'plug'), 19)), // ha3d: tileIcon
      h('div.tile-text', h('div.tile-name', cfg.name), sub),
      more,
      h('div.tile-level'));

    // Tap toggles; dragging sideways dims (HomeKit-style).
    let gesture = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.tile-more') || ev.button !== 0) return;
      if (availability('light', cfg.id)) return; // ha3d: an unavailable lamp does nothing
      el.setPointerCapture(ev.pointerId);
      const s = state.lights[cfg.id];
      gesture = { x: ev.clientX, y: ev.clientY, start: s.on ? s.brightness : 0, moved: false, step: null };
      el.classList.add('pressed');
      if ((isPhone && hasSheet) || cfg.hold_action) { // ha3d: hold_action
        gesture.hold = setTimeout(() => {
          if (!gesture || gesture.moved) return;
          gesture = null;
          el.classList.remove('pressed');
          haptic('medium');
          if (!lightAction(cfg, 'hold')) openSheet({ kind: 'light', id: cfg.id }); // ha3d
        }, 420);
      }
    });
    el.addEventListener('pointermove', (ev) => {
      if (!gesture) return;
      const dx = ev.clientX - gesture.x;
      if (Math.hypot(dx, ev.clientY - gesture.y) > 8) clearTimeout(gesture.hold);
      // A mostly vertical move is the list being scrolled, not a dim.
      if (!gesture.moved && dimmable && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(ev.clientY - gesture.y)) {
        gesture.moved = true;
        el.classList.add('dragging');
      }
      if (gesture.moved) {
        const b = clamp(gesture.start + dx / el.clientWidth, 0, 1);
        const step = Math.round(b * 20);
        if (step !== gesture.step) { if (gesture.step !== null) haptic('tick'); gesture.step = step; }
        store.setLight(cfg.id, b < 0.04 ? { on: false } : { on: true, brightness: b });
      }
    });
    // ha3d: a light's own tap_action / double_tap_action, else upstream's toggle
    let tapTimer = 0;
    const tap = () => {
      if (!cfg.double_tap_action) { if (!lightAction(cfg, 'tap')) toggleLight(cfg.id); return; }
      if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; lightAction(cfg, 'double_tap'); return; }
      tapTimer = setTimeout(() => { tapTimer = 0; if (!lightAction(cfg, 'tap')) toggleLight(cfg.id); }, 250);
    };
    const finish = (ev) => {
      if (!gesture) return;
      const tapped = !gesture.moved && ev.type === 'pointerup';
      clearTimeout(gesture.hold);
      gesture = null;
      el.classList.remove('pressed', 'dragging');
      if (tapped) tap(); // ha3d
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('keydown', (ev) => {
      if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); if (!availability('light', cfg.id)) toggleLight(cfg.id); }
    });

    return {
      el, cfg, kind: 'light',
      update() {
        const s = state.lights[cfg.id];
        const missing = availability('light', cfg.id); // ha3d
        el.classList.toggle('unavailable', Boolean(missing));
        if (missing) { el.classList.remove('on'); el.style.setProperty('--level', '0'); sub.textContent = missing; return; }
        el.classList.toggle('on', s.on);
        el.style.setProperty('--c', css(lightColor(s, tmp)));
        el.style.setProperty('--level', s.on ? String(s.brightness) : '0');
        // On a phone the group heading above the tile already names the room.
        sub.textContent = ui.room === 'all' && !isPhone ? `${lightStatus(cfg, s)} · ${roomName.get(cfg.room)}` : lightStatus(cfg, s);
        const note = lightNote(cfg, s.on); // ha3d: power
        if (note) sub.textContent += ` · ${note}`;
      },
    };
  }

  function acTile(cfg) {
    const sub = h('div.tile-sub');
    const value = h('div.value');
    const bubble = h('div.bubble');
    const step = (d) => (e) => {
      e.stopPropagation();
      haptic('tick');
      const s = state.acs[cfg.id];
      store.setAC(cfg.id, { on: true, target: s.target + d });
    };
    const el = h('div.tile.ac', { role: 'button', tabindex: 0, 'aria-label': cfg.name, onclick: () => { if (!availability('ac', cfg.id)) openSheet({ kind: 'ac', id: cfg.id }); } },
      bubble,
      h('div.tile-text', h('div.tile-name', cfg.name), sub),
      h('div.stepper',
        h('button', { 'aria-label': 'Cooler', onclick: step(-1) }, icon('minus', 15, 2.2)),
        value,
        h('button', { 'aria-label': 'Warmer', onclick: step(1) }, icon('plus', 15, 2.2))),
      h('button.mini-power', { 'aria-label': `${cfg.name} power`, onclick: (e) => { e.stopPropagation(); haptic('medium'); store.setAC(cfg.id, { on: !state.acs[cfg.id].on }); } }, icon('power', 16, 2.2)));
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openSheet({ kind: 'ac', id: cfg.id }); });
    let shownMode = null;
    return {
      el, cfg, kind: 'ac',
      update() {
        const s = state.acs[cfg.id];
        const missing = availability('ac', cfg.id); // ha3d
        el.classList.toggle('unavailable', Boolean(missing));
        if (missing) { el.classList.remove('on'); sub.textContent = missing; value.textContent = '–'; return; }
        el.classList.toggle('on', s.on);
        el.style.setProperty('--c', MODE_COLORS[s.mode]);
        if (shownMode !== s.mode) { bubble.replaceChildren(icon(s.mode, 19)); shownMode = s.mode; }
        value.textContent = `${s.target}°`;
        sub.textContent = `${s.on ? MODE_LABEL[s.mode] : 'Off'} · Room ${s.roomTemp.toFixed(isPhone ? 0 : 1)}°`;
      },
    };
  }

  for (const cfg of config.acs) tiles.set(cfg.id, acTile(cfg));
  for (const cfg of config.lights) tiles.set(cfg.id, lightTile(cfg));
  if (entityTile) for (const cfg of config.entities || []) tiles.set(cfg.id, entityTile(cfg)); // ha3d

  function toggleLight(id) {
    haptic('light');
    world?.lights.get(id)?.bump();
    store.toggleLight(id);
  }

  function layoutTiles() {
    const nodes = [];
    let i = 0;
    const add = (t) => { t.el.style.setProperty('--i', i++); nodes.push(t.el); };
    for (const room of config.rooms) {
      if (ui.floor && roomFloor.get(room.id) !== ui.floor) continue; // ha3d
      if (ui.room !== 'all' && room.id !== ui.room) continue;
      if (room.partOf) continue; // ha3d: listed with its main room
      const devices = [...tiles.values()].filter((t) => groupOf(t.cfg.room) === room.id); // ha3d: parts
      if (!devices.length) continue;
      if (ui.room === 'all') nodes.push(h('div.group-label', room.name));
      devices.filter((t) => t.kind === 'ac').forEach(add);
      devices.filter((t) => t.kind === 'light').forEach(add);
      devices.filter((t) => t.kind === 'entity').forEach(add); // ha3d
    }
    if (!nodes.length) nodes.push(h('div.group-label', 'No devices in this room yet'));
    else if (isPhone && config.lights.some((l) => l.capabilities.length && inScope(l))) {
      nodes.push(h('div.grid-hint', 'Touch and hold a light for brightness and colour'));
    }
    grid.replaceChildren(...nodes);
    grid.parentElement.scrollTop = 0;
  }

  /* ---------- sheets ---------- */

  let sheetView = null;

  function openSheet(target) {
    ui.sheet = target;
    sheetView = target.kind === 'ac' ? acSheet(target.id) : lightSheet(target.id);
    sheet.replaceChildren(...sheetView.nodes);
    panel.classList.add('hidden');
    sheet.classList.remove('hidden');
    panel.inert = true;
    sheet.inert = false;
    card.classList.add('detail');
    hideTooltip();
    onFocus(target.kind === 'ac' ? target : { kind: 'room', id: store.lightCfg.get(target.id).room });
    update();
  }

  function closeSheet() {
    if (!ui.sheet) return false;
    ui.sheet = null;
    sheetView = null;
    sheet.classList.add('hidden');
    panel.classList.remove('hidden');
    panel.inert = false;
    sheet.inert = true;
    card.classList.remove('detail');
    onFocus(ui.room === 'all' ? null : { kind: 'room', id: ui.room });
    update();
    return true;
  }

  function sheetHead(name, sub, powerBtn) {
    return h('div.sheet-head',
      h('button.round', { 'aria-label': 'Back', onclick: closeSheet }, icon('back', 19, 2.2)),
      h('div.sheet-title', h('div.sheet-name', name), sub),
      powerBtn);
  }

  function bigNumber(unit) {
    const num = h('span.num');
    const el = h('div.big', num, h('small', unit));
    let shown = null;
    return {
      el,
      set(value, off) {
        el.classList.toggle('off', off);
        if (value === shown) return;
        if (shown !== null) {
          num.classList.remove('tick-up', 'tick-down');
          void num.offsetWidth;
          num.classList.add(value > shown ? 'tick-up' : 'tick-down');
        }
        num.textContent = value;
        shown = value;
      },
    };
  }

  function acSheet(id) {
    const cfg = store.acCfg.get(id);
    const s = () => state.acs[id];
    const set = (patch) => store.setAC(id, patch);
    const sub = h('div.sheet-sub');
    const powerBtn = h('button.round.power', { 'aria-label': 'Power', onclick: () => { haptic('medium'); set({ on: !s().on }); } }, icon('power', 21, 2.2));
    const big = bigNumber(tempUnit); // ha3d
    const eco = h('button.toggle-chip', { onclick: () => { haptic('light'); set({ eco: !s().eco }); } }, icon('leaf', 17), 'Eco Mode', h('span.switch'));
    const slider = createSlider({
      min: cfg.min, max: cfg.max, value: s().target, gradient: TEMP_GRADIENT,
      labels: [`${cfg.min}°`, `${cfg.max}°`],
      onInput: (v) => set({ on: true, target: v }),
    });

    const features = () => store.acFeatures(id);
    const option = (key, label, labels, values, iconName) => {
      const value = h('div.option-value');
      let holder = h('span');
      const el = h('button.option', { onclick: () => {
        el.classList.add('open');
        openMenu(clip, el, values().map((v) => ({
          label: labels[v], selected: s()[key] === v, icon: s()[key] === v ? icon('check', 16, 2.4) : null,
          action: () => { haptic('light'); set(key === 'mode' ? { on: true, mode: v } : { [key]: v }); },
        })), { onClose: () => el.classList.remove('open') });
      } }, holder, h('span.corner', icon('down', 15, 2.2)), h('div.option-label', label), value);
      let shown = null;
      return {
        el,
        update() {
          value.textContent = labels[s()[key]];
          const ic = iconName || s().mode;
          if (shown !== ic) {
            const next = icon(ic, 24, 1.6);
            holder.replaceWith(next);
            holder = next;
            shown = ic;
          }
        },
      };
    };

    const mode = option('mode', 'Mode', MODE_LABEL, () => features().modes, null);
    const fan = option('fan', isPhone ? 'Fan' : 'Fan speed', FAN_LABEL, () => features().fans, 'fan');
    const swing = option('swing', 'Airflow', SWING_LABEL, () => AC_SWINGS, 'wind');
    const sleepValue = h('div.option-value');
    const sleep = h('button.option', { onclick: () => { haptic('light'); set({ sleep: !s().sleep }); } },
      icon('moon', 24, 1.6), h('span.corner.dot'), h('div.option-label', 'Sleep'), sleepValue);
    const options = h('div.options', mode.el, fan.el, sleep, swing.el);

    return {
      nodes: [
        sheetHead(cfg.name, sub, powerBtn),
        h('div.readout', big.el, eco),
        h('div.slider-row',
          h('button.round', { 'aria-label': 'Cooler', onclick: () => { haptic('tick'); set({ on: true, target: s().target - 1 }); } }, icon('minus', 18, 2.2)),
          slider.el,
          h('button.round', { 'aria-label': 'Warmer', onclick: () => { haptic('tick'); set({ on: true, target: s().target + 1 }); } }, icon('plus', 18, 2.2))),
        options,
      ],
      update() {
        const a = s();
        // A real AC only shows the controls it has a function for.
        const f = features();
        const shown = [[mode.el, f.modes.length > 0], [fan.el, f.fans.length > 0], [sleep, f.sleep], [swing.el, f.swing]];
        for (const [el, on] of shown) el.hidden = !on;
        eco.hidden = !f.eco;
        options.style.gridTemplateColumns = `repeat(${shown.filter(([, on]) => on).length || 1}, 1fr)`;
        powerBtn.classList.toggle('on', a.on);
        sub.replaceChildren(icon('thermo', 14), 'Room ', h('b', `${a.roomTemp.toFixed(1)}${tempUnit}`), // ha3d
          h('span.live', { style: { background: a.on ? MODE_COLORS[a.mode] : 'rgba(255,255,255,.25)', boxShadow: a.on ? `0 0 8px ${MODE_COLORS[a.mode]}` : 'none' } }));
        big.set(a.target, !a.on);
        slider.set(a.target);
        eco.classList.toggle('on', a.eco);
        mode.update(); fan.update(); swing.update();
        sleep.classList.toggle('active', a.sleep);
        sleepValue.textContent = a.sleep ? 'On' : 'Off';
      },
    };
  }

  function lightSheet(id) {
    const cfg = store.lightCfg.get(id);
    const s = () => state.lights[id];
    const set = (patch) => store.setLight(id, patch);
    const caps = cfg.capabilities;
    const sub = h('div.sheet-sub');
    const powerBtn = h('button.round.power', { 'aria-label': 'Power', onclick: () => toggleLight(id) }, icon('power', 21, 2.2));
    const big = bigNumber('%');
    const nodes = [sheetHead(cfg.name, sub, powerBtn), h('div.readout', big.el)];
    const sliders = {};

    if (caps.includes('brightness')) {
      sliders.brightness = createSlider({
        min: 5, max: 100, value: Math.round(s().brightness * 100), gradient: DIM_GRADIENT, detent: 5,
        onInput: (v) => set({ on: true, brightness: v / 100 }),
      });
      nodes.push(h('div.slider-row',
        h('button.round', { 'aria-label': 'Dimmer', onclick: () => { haptic('tick'); set({ on: true, brightness: s().brightness - 0.1 }); } }, icon('dim', 18)),
        sliders.brightness.el,
        h('button.round', { 'aria-label': 'Brighter', onclick: () => { haptic('tick'); set({ on: true, brightness: s().brightness + 0.1 }); } }, icon('bright', 18))));
    }
    let kelvinLabel = null;
    if (caps.includes('temp')) {
      kelvinLabel = h('span');
      sliders.temp = createSlider({
        min: 2200, max: 6500, step: 100, value: s().temp, gradient: KELVIN_GRADIENT, compact: true, detent: 500,
        onInput: (v) => set({ on: true, temp: v }),
      });
      nodes.push(h('div.field-label', h('span', 'Colour temperature'), kelvinLabel), h('div.slider-row', sliders.temp.el));
    }
    let swatches = [];
    let pad = null;
    let colorLabel = null;
    if (caps.includes('color')) {
      colorLabel = h('span');
      pad = createColorPad({ value: s().color, onInput: (c) => set({ on: true, color: c }) });
      swatches = SWATCHES.map((c) => h('button.swatch', { 'aria-label': `Colour ${c}`, vars: { '--sw': c }, onclick: () => { haptic('light'); set({ on: true, color: c }); } }));
      nodes.push(h('div.field-label', h('span', 'Colour'), colorLabel), pad.el, h('div.swatches', swatches));
    } else {
      nodes.push(h('div.sheet-note', icon(cfg.type, 20),
        `${roomName.get(cfg.room)} · drag across a light tile to dim it, or ${isPhone ? 'tap' : 'click'} the lamp in the 3D view to toggle.`));
    }

    return {
      nodes,
      update() {
        const l = s();
        powerBtn.classList.toggle('on', l.on);
        sub.replaceChildren(roomName.get(cfg.room), ' · ', h('b', l.on ? 'On' : 'Off'));
        big.set(caps.includes('brightness') ? Math.round(l.brightness * 100) : l.on ? 100 : 0, !l.on);
        sliders.brightness?.set(Math.round(l.brightness * 100));
        sliders.temp?.set(l.temp);
        if (kelvinLabel) kelvinLabel.textContent = l.color ? '—' : `${l.temp} K`;
        swatches.forEach((el, i) => el.classList.toggle('selected', l.color?.toLowerCase() === SWATCHES[i]));
        pad?.set(l.color);
        if (colorLabel) colorLabel.textContent = l.color ? l.color.toUpperCase() : 'White';
      },
    };
  }

  /* ---------- tooltip ---------- */

  function hideTooltip() { tooltip.classList.remove('show'); }

  function showTooltip(hit) {
    if (!hit || (hit.kind !== 'light' && hit.kind !== 'ac')) { hideTooltip(); return; } // ha3d: entities have no tooltip
    let name;
    let status;
    let on;
    let color;
    if (hit.kind === 'light') {
      const cfg = store.lightCfg.get(hit.id);
      const s = state.lights[hit.id];
      name = cfg.name; status = lightStatus(cfg, s); on = s.on; color = css(lightColor(s, tmp));
    } else {
      const cfg = store.acCfg.get(hit.id);
      const s = state.acs[hit.id];
      name = cfg.name; status = s.on ? `${MODE_LABEL[s.mode]} ${s.target}°` : 'Off'; on = s.on; color = MODE_COLORS[s.mode];
    }
    tooltip.replaceChildren(h('i.dot'), name, h('span', status));
    tooltip.classList.toggle('on', on);
    tooltip.style.setProperty('--dot', color);
    tooltip.style.left = `${clamp(hit.x, 70, card.clientWidth - 70)}px`;
    tooltip.style.top = `${Math.max(64, hit.y)}px`;
    tooltip.classList.add('show');
  }

  /* ---------- derived state ---------- */

  function mood() {
    if (ui.sheet?.kind === 'ac') {
      const a = state.acs[ui.sheet.id];
      if (!a.on) return NAVY.clone().multiplyScalar(0.8);
      if (a.mode === 'cool' || a.mode === 'heat' || a.mode === 'auto') return acTemperatureColor(a.target, store.acCfg.get(ui.sheet.id));
      return new THREE.Color(MODE_COLORS[a.mode]).multiplyScalar(0.38);
    }
    const sum = new THREE.Color(0, 0, 0);
    let weight = 0;
    for (const cfg of config.lights) {
      const s = state.lights[cfg.id];
      if (!s.on) continue;
      const w = cfg.capabilities.includes('brightness') ? s.brightness : 1;
      lightColor(s, tmp);
      sum.r += tmp.r * w; sum.g += tmp.g * w; sum.b += tmp.b * w;
      weight += w;
    }
    if (!weight) return NAVY.clone();
    sum.multiplyScalar(0.42 / weight);
    return NAVY.clone().lerp(sum, clamp(weight / 3.5, 0.25, 0.8));
  }

  function update() {
    const lights = config.lights.filter(counted).map((l) => state.lights[l.id]); // ha3d: placeholders
    const onCount = lights.filter((l) => l.on).length;
    const acsOn = Object.values(state.acs).filter((a) => a.on);
    const anyOn = onCount > 0 || acsOn.length > 0;

    // ha3d: with several floors the count is the shown floor's, and the house's comes after it.
    const multi = config.floors?.length > 1;
    const floorLights = multi ? config.lights.filter((l) => onFloor(l) && counted(l)).map((l) => state.lights[l.id]) : lights; // ha3d
    const floorOn = floorLights.filter((l) => l.on).length;
    homeSub.replaceChildren(
      h('span.live', { style: anyOn ? {} : { background: 'rgba(255,255,255,.25)', boxShadow: 'none' } }),
      h('b', floorOn ? `${floorOn} of ${floorLights.length}` : 'No'), ' lights on',
      multi ? h('span.house-count', ` · ${onCount} in house`) : null,
      acsOn.length ? ` · AC ${acsOn[0].target}°` : '',
      ...headerExtra()); // ha3d
    power?.classList.toggle('on', customButton ? Boolean(headerButton.active?.()) : anyOn); // ha3d

    for (const [id, b] of sceneButtons) {
      const own = sceneActive(config.scenes.find((x) => x.id === id)); // ha3d: active_when
      b.classList.toggle('active', own ?? state.scene === id);
    }
    for (const { a, b } of actionButtons) b.classList.toggle('active', Boolean(a.active?.())); // ha3d

    for (const [id, { b, count, reading }] of roomButtons) {
      b.classList.toggle('active', ui.room === id);
      if (reading) reading.textContent = roomNote(id) || ''; // ha3d
      const n = config.lights.filter((l) => (id === 'all' ? onFloor(l) : groupOf(l.room) === id) && state.lights[l.id].on).length; // ha3d: floor, parts
      count.textContent = n;
      count.classList.toggle('zero', n === 0 || id === 'all');
    }

    const scoped = config.lights.filter((l) => inScope(l) && counted(l)); // ha3d: placeholders
    const scopedOn = scoped.filter((l) => state.lights[l.id].on).length;
    const whole = config.floors?.length > 1 ? floorName() : 'Whole home'; // ha3d
    listTitle.replaceChildren(h('b', ui.room === 'all' ? whole : roomName.get(ui.room)), ` · ${scopedOn} of ${scoped.length} on`);

    for (const t of tiles.values()) t.update();
    sheetView?.update();
    const m = css(mood());
    card.style.setProperty('--mood', m);
  }

  const unsubscribe = store.on(() => update());
  // ha3d: removed again by dispose() when the card leaves the page.
  const onKey = (ev) => {
    if (ev.key === 'Escape' && !closeSheet()) onMenu(null, 'escape');
  };
  window.addEventListener('keydown', onKey);

  layoutTiles();
  update();

  return {
    canvas,
    card,
    attach(w) { world = w; card.classList.remove('booting'); },
    showTooltip,
    openSheet,
    closeSheet,
    selectRoom,
    selectFloor, // ha3d
    get floor() { return ui.floor; }, // ha3d
    toggleLight,
    get room() { return ui.room; },
    setNotch(x) { card.style.setProperty('--notch-x', `${x}px`); },
    refresh: update, // ha3d: Home Assistant state of a plan entity changed
    dispose() { unsubscribe(); window.removeEventListener('keydown', onKey); clearTimeout(toastEl.timer); }, // ha3d
    /** `ai`: something an AI assistant did (who, what), instead of an error. */
    toast(text, ai = null) {
      toastEl.replaceChildren(...(ai ? [h('span.toast-ai', icon('sparkles', 13, 2.2), ai), h('span', text)] : [text]));
      toastEl.classList.toggle('ai', Boolean(ai));
      toastEl.classList.add('show');
      clearTimeout(toastEl.timer);
      toastEl.timer = setTimeout(() => toastEl.classList.remove('show'), 3200);
    },
    anchorMenu: clip,
  };
}
