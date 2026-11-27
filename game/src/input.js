// EMBERLINE — input.js — keyboard + buttons: throttle, bank, pitch, drop,
// brake, pause, loadout. One input object is the game's only control path —
// the headless autopilot drives the same object, so a flown record is a real
// flight through the real input path.
export function newInputState() {
  return {
    throttle: 0, bank: 0, pitch: 0, drop: false, brake: false,
    keys: {},
  };
}

const KEYMAP = {
  KeyW: 'throttleUp', KeyS: 'throttleDown',
  ArrowLeft: 'bankLeft', ArrowRight: 'bankRight',
  ArrowUp: 'pitchDown', ArrowDown: 'pitchUp',
  KeyA: 'rudderLeft', KeyD: 'rudderRight',
  Space: 'drop', KeyB: 'brake', KeyP: 'pause',
  Digit1: 'loadoutWater', Digit2: 'loadoutRetardant', Digit3: 'loadoutMixed',
};

export function attachKeyboard(input, hooks) {
  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    input.keys[e.code] = true;
    const action = KEYMAP[e.code];
    if (action === 'drop') input.drop = true;
    if (action === 'brake') input.brake = true;
    if (action === 'pause' && hooks.onPause) hooks.onPause();
    if (action === 'loadoutWater' && hooks.onLoadout) hooks.onLoadout('water');
    if (action === 'loadoutRetardant' && hooks.onLoadout) hooks.onLoadout('retardant');
    if (action === 'loadoutMixed' && hooks.onLoadout) hooks.onLoadout('mixed');
    if (e.code === 'Enter' && hooks.onConfirm) hooks.onConfirm();
    if (e.code === 'KeyR' && hooks.onRestart) hooks.onRestart();
  });
  window.addEventListener('keyup', (e) => {
    input.keys[e.code] = false;
    if (KEYMAP[e.code] === 'drop') input.drop = false;
    if (KEYMAP[e.code] === 'brake') input.brake = false;
  });
}

// Per-frame: turn held keys into stick positions + throttle.
export function pollKeys(input, dt) {
  const k = input.keys;
  if (k.KeyW) input.throttle = Math.min(1, input.throttle + 0.55 * dt);
  if (k.KeyS) input.throttle = Math.max(0, input.throttle - 0.55 * dt);
  let bank = 0;
  if (k.ArrowLeft) bank -= 1;
  if (k.ArrowRight) bank += 1;
  if (k.KeyA) bank -= 0.4;
  if (k.KeyD) bank += 0.4;
  let pitch = 0;
  if (k.ArrowUp) pitch -= 1; // push forward = descend
  if (k.ArrowDown) pitch += 1; // pull back = climb
  input.bank = bank;
  input.pitch = pitch;
  input.brake = !!k.KeyB;
}
