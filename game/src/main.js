// EMBERLINE — main.js — the game loop: title → briefing → sortie → debrief.
// Runs the flight model + fire spread + HUD at a fixed step, renders the
// chase view every frame, and exposes window.__ember — the autopilot hook the
// headless harness flies the real sortie through, plus deterministic staged
// shots (?shot=cover|scoop|debrief|title) that render from the flown record
// so every screenshot agrees on score, drops, evacuees, fuel and time.
import { newCampaignState, newAircraftState, LOADOUTS, formatClock } from './state.js';
import { stepFlight, applyDropLoadout } from './flight.js';
import { updateFires, terrainHeight, headingToTarget, wrapDeg, dist2d, clamp, deg2rad } from './world.js';
import { renderChase, VIEW_W, VIEW_H } from './render.js';
import { updateHud, nextStepText } from './hud.js';
import { showScreen, renderTitle, renderBriefing, renderDebrief, renderCrashed } from './screens.js';
import { newInputState, attachKeyboard, pollKeys } from './input.js';

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 1);

export const game = {
  campaign: newCampaignState('water'),
  ac: newAircraftState(),
  input: newInputState(),
  paused: false,
  timeScale: 1,
  animT: 0,
  lastRecord: null,
  autopilot: null, // {waypoints:[{x,z,altM,speedKt,action}], i, done}
  droppingFxUntil: 0,
  staged: null, // {shot, record} when rendering a staged shot
};

function startSortie() {
  game.campaign = newCampaignState(game.campaign.loadoutId);
  game.campaign.phase = 'flying';
  game.ac = newAircraftState();
  game.input = newInputState();
  game.autopilot = null;
  showScreen('flying');
}

function endSortieToDebrief() {
  game.campaign.phase = 'debrief';
  const c = game.campaign, ac = game.ac;
  game.lastRecord = {
    score: c.score, drops: c.drops, waterDroppedGal: c.waterDroppedGal,
    evacueesSaved: c.evacueesSaved, acresSaved: c.acresSaved,
    structuresSaved: c.structuresSaved, fuelPct: ac.fuelPct, timeS: c.simTimeS,
    loadoutId: c.loadoutId, containedPct: c.containedPct ?? 0,
    scoopFails: c.scoopFails,
    fires: c.fires.map((f) => ({ id: f.id, name: f.name, intensity: Math.round(f.intensity) })),
    structures: c.structures.map((s) => ({ id: s.id, name: s.name, saved: s.saved, lost: s.lost })),
    lastDrop: c.lastDrop || null,
  };
  renderDebrief(c, ac, game.lastRecord);
}

function loop(ts) {
  requestAnimationFrame(loop);
  const dtReal = Math.min(0.05, (ts - (loop.last ?? ts)) / 1000);
  loop.last = ts;
  if (game.paused) return;
  const dt = dtReal * game.timeScale;
  game.animT += dtReal;

  if (game.campaign.phase === 'flying') {
    pollKeys(game.input, dt);
    if (game.autopilot) autopilotStep(dt);
    // Drop key is edge-triggered through the input object.
    const dropNow = game.input.drop;
    game.input.drop = false;
    stepFlight(game.campaign, game.ac, { ...game.input, drop: dropNow }, dt);
    updateFires(game.campaign, dt);
    game.campaign.simTimeS += dt;
    if (dropNow && game.ac.waterGal === 0) game.droppingFxUntil = game.animT + 1.6;
    if (game.ac.crashed) {
      game.campaign.phase = 'crashed';
      renderCrashed(game.campaign);
    }
    // Auto-debrief: landed back at base, stopped, with the job done.
    const atBase = Math.hypot(game.ac.x - (-1420), game.ac.z - 920) < 400;
    if (game.ac.onGround && game.ac.stopped && atBase && (game.campaign.drops > 0 || game.campaign.evacueesSaved > 0) && game.campaign.simTimeS > 30) {
      endSortieToDebrief();
    }
    updateHud(game.campaign, game.ac, game.campaign.simTimeS);
  }
  // Render the current view.
  if (game.campaign.phase === 'flying' || game.campaign.phase === 'crashed') {
    const objective = currentObjective();
    renderChase(ctx, game.ac, game.campaign, {
      t: game.animT, dropping: game.animT < game.droppingFxUntil, objective,
    });
  }
}

function currentObjective() {
  const c = game.campaign, ac = game.ac;
  if (c.stagedMoment === 'drop') return { x: 920, z: 300, label: 'DROP — TOWN EDGE' };
  if (c.stagedMoment === 'scoop') return { x: -620, z: -720, label: 'SCOOP — BLUEBIRD LAKE' };
  if (ac.waterGal < 100 && c.drops === 0) return { x: -620, z: -720, label: 'SCOOP — BLUEBIRD LAKE' };
  if (c.drops === 0) { const f = c.fires.find((x) => x.id === 'town-edge'); return { x: f.x, z: f.z, label: 'DROP — TOWN EDGE' }; }
  if (c.evacueesSaved === 0) return { x: -220, z: 1320, label: 'EVAC — PINE HOLLOW · 8 WAITING' };
  return { x: -1420, z: 920, label: 'RTB — TANKER BASE 7' };
}

// --- autopilot: waypoint follower through the game's own input path ---
function autopilotStep(dt) {
  const ap = game.autopilot;
  const ac = game.ac, c = game.campaign;
  if (!ap || ap.i >= ap.waypoints.length) { if (ap) ap.done = true; return; }
  const wp = ap.waypoints[ap.i];
  const d = dist2d(ac.x, ac.z, wp.x, wp.z);
  const agl = ac.altM - terrainHeight(ac.x, ac.z);
  // Landing waypoints: slow down, descend, touch down on the strip.
  if (wp.land) {
    const landHdg = wp.landHdg ?? 90;
    const dirX = Math.sin(deg2rad(landHdg)), dirZ = Math.cos(deg2rad(landHdg));
    // Pattern point: 900 m behind the strip on the approach side, at 90 m.
    const patX = wp.x - dirX * 900, patZ = wp.z - dirZ * 900;
    const alignErr = Math.abs(wrapDeg(landHdg - ac.headingDeg));
    const toPat = dist2d(ac.x, ac.z, patX, patZ);
    // Cross-track error from the strip axis (signed; negative = left of it).
    const relX = ac.x - wp.x, relZ = ac.z - wp.z;
    const across = relX * dirZ - relZ * dirX; // rel . right vector (cos h, -sin h)
    game.apDebug = { branch: '?', across: Math.round(across), d: Math.round(d), alignErr: Math.round(alignErr), toPat: Math.round(toPat) };
    // Leave the pattern by ALIGNMENT, not by proximity: at 100 kt the turn
    // circle is ~260 m, so a 200 m capture radius can orbit the point forever.
    const onFinal = (alignErr < 45 || toPat < 300) && d < 1200 && !wp.forcePattern;
    if (toPat <= 300) wp.forcePattern = false;
    if (!onFinal && toPat > 200) {
      game.apDebug.branch = 'reposition';
      // Reposition: fly to the pattern point and hold 90 m — do NOT descend
      // while misaligned, or the turn onto final leaves the aircraft high
      // and off-axis with no room to get down.
      const wantHdg = headingToTarget(ac.x, ac.z, patX, patZ);
      const err = wrapDeg(wantHdg - ac.headingDeg);
      game.input.bank = clamp(err / 30, -1, 1);
      const altErr = 90 - agl;
      game.input.pitch = clamp(altErr / 45, -1, 1);
      game.input.throttle = clamp(0.55 + (90 - ac.speedKt) / 90, 0.15, 1);
      return;
    }
    // On final: steer at the strip, but inside 250 m hold the strip heading
    // WITH an intercept correction for the cross-track error — a bare heading
    // hold flies parallel to the strip forever when it arrives off-axis.
    let wantHdg = headingToTarget(ac.x, ac.z, wp.x, wp.z);
    if (d < 250) wantHdg = landHdg + clamp(-across * 0.25, -30, 30);
    game.apDebug.branch = 'final';
    const err = wrapDeg(wantHdg - ac.headingDeg);
    game.input.bank = clamp(err / 25, -1, 1);
    // Flare: inside 120 m command 5 m BELOW the ground, so the descent
    // persists until the wheels actually touch (a target of 0 levels off
    // at 0.3 m and the rising ground past the strip then bounces the aircraft).
    const wantAlt = d < 120 ? -5 : Math.min(agl, d * 0.15);
    const altErr = wantAlt - agl;
    game.input.pitch = clamp(altErr / 12, -1, 1);
    game.input.throttle = d > 400 ? 0.22 : d > 150 ? 0.15 : 0.1;
    if (ac.onGround && ac.stopped) {
      if (wp.waitS) {
        wp.waited = (wp.waited ?? 0) + dt;
        game.input.throttle = 0;
        if (wp.waited >= wp.waitS) { ap.i += 1; wp.waited = 0; }
      } else { ap.i += 1; }
    }
    if (ac.onGround && !ac.stopped && ac.speedKt < 12) game.input.throttle = 0;
    // Go-around: only on final — if the aircraft overflew the strip without
    // touching down, climb out and re-enter the pattern instead of orbiting.
    if (!ac.onGround && d < 250) wp.seenClose = true;
    if (!ac.onGround && wp.seenClose && d > 400) {
      wp.forcePattern = true;
      wp.seenClose = false;
      c.events.push({ t: c.simTimeS, text: 'Go-around — re-entering the pattern', kind: 'fly' });
    }
    // On the ground: cut the throttle at once, or the rollout never stops
    // and the aircraft rolls straight past the strip.
    if (ac.onGround) {
      game.input.throttle = 0;
      game.input.bank = 0;
      game.input.pitch = 0;
    }
    return;
  }
  // Air waypoints: steer heading, hold altitude + speed — and slow down as
  // the waypoint closes, so the turn circle shrinks inside the capture radius
  // instead of orbiting it forever.
  const wantHdg = headingToTarget(ac.x, ac.z, wp.x, wp.z);
  const err = wrapDeg(wantHdg - ac.headingDeg);
  game.input.bank = clamp(err / 30, -1, 1);
  const altErr = wp.altM - agl;
  game.input.pitch = clamp(altErr / 45, -1, 1);
  const nearSpeedKt = clamp(70 + d * 0.1, 85, wp.speedKt);
  const speedErr = nearSpeedKt - ac.speedKt;
  game.input.throttle = clamp(0.55 + speedErr / 90, 0.15, 1);
  if (d < (wp.radiusM ?? 160)) {
    if (wp.action === 'drop') game.input.drop = true;
    if (wp.action === 'scoop-wait') { /* scoop happens by flying the window */ }
    ap.i += 1;
  }
  // Takeoff: full throttle until airborne, then climb to waypoint altitude.
  if (ac.onGround && !ac.airborne) {
    game.input.throttle = 1;
    game.input.pitch = 0.5;
    game.input.bank = 0;
  }
}

function flySortieRecord() {
  // The real flown sortie: base → scoop the lake → drop Town Edge →
  // land Pine Hollow, board 8 → take off → RTB and land at base.
  game.autopilot = {
    i: 0, done: false,
    waypoints: [
      { x: -1000, z: -720, altM: 12, speedKt: 110, radiusM: 200 }, // scoop run: enter the lake low + slow
      { x: -240, z: -720, altM: 12, speedKt: 110, radiusM: 200 }, // fly the full lake crossing to fill the tank
      { x: 200, z: -100, altM: 130, speedKt: 150, radiusM: 260 },
      { x: 920, z: 300, altM: 120, speedKt: 150, radiusM: 300, action: 'drop' }, // drop 1 on Town Edge
      { x: -1000, z: -720, altM: 12, speedKt: 110, radiusM: 200 }, // scoop 2: back to the lake
      { x: -240, z: -720, altM: 12, speedKt: 110, radiusM: 200 }, // full tank again
      { x: 200, z: -100, altM: 130, speedKt: 150, radiusM: 260 },
      { x: 920, z: 300, altM: 120, speedKt: 150, radiusM: 300, action: 'drop' }, // drop 2: finish Town Edge
      { x: 300, z: 900, altM: 140, speedKt: 150, radiusM: 260 },
      { x: -220, z: 1320, altM: 0, speedKt: 85, land: true, landHdg: 90, waitS: 12 }, // land + board 8
      { x: -900, z: 1100, altM: 130, speedKt: 150, radiusM: 260 },
      { x: -1420, z: 920, altM: 0, speedKt: 85, land: true, landHdg: 270, waitS: 2 }, // RTB + land
    ],
  };
}

// --- staged shots: deterministic renders from the flown record ---
function stageShot(shot, record) {
  const c = newCampaignState(record.loadoutId);
  c.phase = 'flying';
  c.score = record.score; c.drops = record.drops; c.waterDroppedGal = record.waterDroppedGal;
  c.evacueesSaved = record.evacueesSaved; c.acresSaved = record.acresSaved;
  c.structuresSaved = record.structuresSaved; c.simTimeS = record.timeS;
  c.containedPct = record.containedPct;
  c.wind = { fromDeg: 295, kt: 26 }; c.windShifted = true;
  const townEdge = c.fires.find((f) => f.id === 'town-edge');
  const recTown = (record.fires || []).find((f) => f.id === 'town-edge');
  // The cover shows the drop moment: the line as the last drop left it.
  townEdge.intensity = record.lastDrop && record.lastDrop.fireId === 'town-edge'
    ? record.lastDrop.after
    : (recTown ? recTown.intensity : 10);
  const ridge = c.fires.find((f) => f.id === 'ridge');
  const recRidge = (record.fires || []).find((f) => f.id === 'ridge');
  ridge.intensity = recRidge ? recRidge.intensity : 84;
  const hosp = c.fires.find((f) => f.id === 'hospital-flank');
  const recHosp = (record.fires || []).find((f) => f.id === 'hospital-flank');
  hosp.intensity = recHosp ? recHosp.intensity : 71;
  const town = c.structures.find((s) => s.id === 'town');
  const recTownSaved = (record.structures || []).find((s) => s.id === 'town');
  town.saved = recTownSaved ? recTownSaved.saved : false;
  town.lost = recTownSaved ? recTownSaved.lost : false;
  c.momentLine = townEdge.intensity <= 10
    ? `DIRECT HIT — TOWN EDGE DOWN · ${Math.round(record.acresSaved).toLocaleString()} ACRES SAVED`
    : `DROP ON TOWN EDGE — ${Math.round(townEdge.intensity)}% LEFT · ${Math.round(record.acresSaved).toLocaleString()} ACRES SAVED`;
  c.momentUntilS = 9999;
  c.radioLine = townEdge.intensity <= 10
    ? 'DISPATCH: "Good drop, Emberline 7 — Town Edge is knocked down, Pine Hollow is next."'
    : 'DISPATCH: "Good drop, Emberline 7 — Town Edge is hurting, Pine Hollow is next."';
  c.radioUntilS = 9999;
  c.evacZones.find((z) => z.id === 'pine-hollow').waiting = 0;
  c.evacZones.find((z) => z.id === 'pine-hollow').boarded = 8;

  const ac = newAircraftState();
  if (shot === 'cover') {
    c.stagedMoment = 'drop';
    // Mid-drop over Town Edge: banked turn, plume falling, fire below.
    ac.x = 920; ac.z = 180; ac.altM = terrainHeight(920, 180) + 120;
    ac.headingDeg = 168; ac.speedKt = 148; ac.bankDeg = -24; ac.pitchDeg = -3;
    ac.throttle = 0.72; ac.fuelPct = record.fuelPct; ac.waterGal = 0; ac.pax = 0;
    ac.onGround = false; ac.airborne = true;
    game.droppingFxUntil = 9999;
  } else if (shot === 'scoop') {
    c.stagedMoment = 'scoop';
    // Low scoop pass over Bluebird Lake: spray, tank filling.
    ac.x = -620; ac.z = -720; ac.altM = terrainHeight(-620, -720) + 12;
    ac.headingDeg = 96; ac.speedKt = 112; ac.bankDeg = 6; ac.pitchDeg = 0;
    ac.throttle = 0.55; ac.fuelPct = record.fuelPct; ac.waterGal = 2400; ac.pax = 0;
    ac.onGround = false; ac.airborne = true; ac.scoopState = 'filling';
    c.momentLine = 'SCOOPING — 2,400 / 3,000 GAL · HOLD 60 FT, 80–140 KT';
    c.radioLine = 'DISPATCH: "Skim it low and slow, Emberline 7 — the lake is your gas station."';
    c.simTimeS = record.timeS; // the frozen record: same fuel + time on every shot
  } else {
    return;
  }
  game.campaign = c;
  game.ac = ac;
  game.staged = { shot, record };
  showScreen('flying');
  updateHud(c, ac, c.simTimeS);
  renderChase(ctx, ac, c, { t: 4.2, dropping: shot === 'cover', objective: shot === 'cover' ? { x: 920, z: 300, label: 'DROP — TOWN EDGE' } : { x: -620, z: -720, label: 'SCOOP — BLUEBIRD LAKE' } });
}

// --- wiring ---
attachKeyboard(game.input, {
  onPause: () => { game.paused = !game.paused; },
  onLoadout: (id) => { if (game.campaign.phase !== 'flying') { game.campaign.loadoutId = id; renderBriefing(game.campaign); } },
  onConfirm: () => {
    if (game.campaign.phase === 'title') { renderBriefing(game.campaign); }
    else if (game.campaign.phase === 'briefing') startSortie();
    else if (game.campaign.phase === 'debrief') renderTitle(game.lastRecord);
  },
  onRestart: () => { game.campaign = newCampaignState(game.campaign.loadoutId); game.ac = newAircraftState(); renderTitle(game.lastRecord); },
});

document.getElementById('btn-fly')?.addEventListener('click', () => renderBriefing(game.campaign));
document.getElementById('btn-brief-go')?.addEventListener('click', () => startSortie());
document.getElementById('btn-debrief-again')?.addEventListener('click', () => { renderBriefing(game.campaign); });
document.getElementById('btn-debrief-title')?.addEventListener('click', () => renderTitle(game.lastRecord));
document.getElementById('btn-crash-retry')?.addEventListener('click', () => { renderBriefing(game.campaign); });

// Public hook for the headless harness + players.
window.__ember = {
  version: 'v9-emberline-1.0',
  game,
  startSortie,
  flySortieRecord,
  stageShot,
  setTimeScale: (s) => { game.timeScale = s; },
  setInput: (patch) => { Object.assign(game.input, patch); },
  getState: () => ({ campaign: game.campaign, ac: game.ac, phase: game.campaign.phase }),
  getRecord: () => game.lastRecord,
  endSortieToDebrief,
};

// Boot: title, or a staged shot straight from the URL.
if (SHOT === 'debrief') {
  const rec = window.__emberRecord || null;
  const record = rec || { score: 0, drops: 0, waterDroppedGal: 0, evacueesSaved: 0, acresSaved: 0, structuresSaved: 0, fuelPct: 100, timeS: 0, loadoutId: 'water', containedPct: 0 };
  renderDebrief(game.campaign, game.ac, record);
} else if (SHOT === 'title') {
  renderTitle(window.__emberRecord || null);
} else if (SHOT === 'cover' || SHOT === 'scoop') {
  // The harness injects window.__emberRecord before load; fallback record for dev.
  const record = window.__emberRecord || { score: 2840, drops: 1, waterDroppedGal: 3000, evacueesSaved: 8, acresSaved: 1512, structuresSaved: 1, fuelPct: 58, timeS: 372, loadoutId: 'water', containedPct: 41 };
  stageShot(SHOT, record);
} else {
  renderTitle(null);
  requestAnimationFrame(loop);
}
