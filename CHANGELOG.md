# Changelog

Earlier versions are described in their [GitHub releases](https://github.com/Jabberwocky7777/shrumslab-HA3D/releases).

## 0.7.0

### New

- **House modes**: with `header.modes` in the plan, the round home badge at the top left opens a
  pop-up of on/off modes (guest, holiday, vacation...). Each row shows an icon, a name and a switch
  that follows Home Assistant live; a tap calls `homeassistant.toggle`. Done, a tap outside or Esc
  closes it. It uses the same centred dialog as the floor-button confirmation.
- While any mode is on, the badge shows a blue dot and the header line names the active modes.
- **Your own header button**: `header.action` replaces the top-right power button with a floor-style
  button: a `script.*` or `scene.*` to `run` (or `builtin: all_on` / `all_off`), with optional
  `confirmation` and `active_when`. `header.action: false` hides the button.
- Bundled icons `users` and `plane`.

### Rules

- Modes may only be `input_boolean.*` or `switch.*` entities; sensitive devices are always refused.
- The header button follows the floor-button rules for `run`, `builtin` and `confirmation`.

### Unchanged

- A plan without `header` looks and behaves exactly as in 0.6.0: the badge is only a picture and the
  power button turns everything on or off. The ⚙ menu and the list's All on / All off are untouched.
