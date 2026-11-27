// EMBERLINE — flight.js — the flight model: throttle, bank, pitch, scoop, drop, evac.
// A forgiving kinematic model tuned so a real pilot (and the headless autopilot)
// can fly it: bank turns the nose, pitch trades speed for altitude, the lake
// scoop needs a low slow pass, the drop needs the tank, and the dirt strips
// need a slow touchdown. Every decision the brief demands lives here — water
// vs passengers vs fuel, BINGO divert, turnaround clock.
import {
  BINGO_FUEL_PCT, LAKE, BASE, LOADOUTS, MAX_SPEED_KT, ROTATE_KT,
  SCOOP_MAX_ALT_M, SCOOP_MIN_KT, SCOOP_MAX_KT, PAX_CAPACITY,
  waterCapacityFor, computeScore, fireContainedPct,
} from './state.js';
import { clamp, wrapDeg, deg2rad, dist2d, terrainHeight, isOverLake, isOnRunway, isOnEvacStrip } from './world.js';

export const KT_TO_MS = 0.514444;
export const M_TO_FT = 3.28084;

export function applyDropLoadout(campaign, ac, nowS) {
  const loadout = LOADOUTS[campaign.loadoutId];
  if (ac.waterGal <= 0) {
    campaign.radioLine = 'DISPATCH: "Tank is dry, Emberline 7 — scoop or RTB."';
    campaign.radioUntilS = nowS + 5;
    return false;
  }
  if (ac.dropCooldownS > 0) return false;
  ac.dropCooldownS = loadout.cooldownS;
  const dropped = ac.waterGal;
  ac.waterGal = 0;
  campaign.drops += 1;
  campaign.waterDroppedGal += dropped;
  // Find the hottest fire line inside the drop footprint.
  let best = null, bestScore = 0;
  for (const fire of campaign.fires) {
    if (fire.intensity <= 10) continue;
    const d = dist2d(ac.x, ac.z, fire.x, fire.z);
    if (d < loadout.radiusM + 220) {
      const score = (1 - d / (loadout.radiusM + 220)) * fire.intensity;
      if (score > bestScore) { bestScore = score; best = fire; }
    }
  }
  if (best) {
    const before = best.intensity;
    best.intensity = clamp(best.intensity - loadout.dropPower, 0, 100);
    campaign.lastDrop = { fireId: best.id, fireName: best.name, before: Math.round(before), after: Math.round(best.intensity) };
    const acres = (before - best.intensity) * 4.2;
    campaign.acresSaved += acres;
    campaign.score = computeScore(campaign);
    if (best.intensity <= 10) {
      const structure = campaign.structures.find((s) => s.id === best.threatens);
      if (structure && !structure.saved && !structure.lost) {
        structure.saved = true;
        campaign.structuresSaved += 1;
        campaign.score = computeScore(campaign);
      }
      campaign.momentLine = `DIRECT HIT — ${best.name} DOWN · ${Math.round(campaign.acresSaved).toLocaleString()} ACRES SAVED`;
      campaign.events.push({ t: nowS, text: `${best.name} contained — ${Math.round(acres)} acres saved`, kind: 'drop' });
    } else {
      campaign.momentLine = `DROP ON ${best.name} — ${Math.round(best.intensity)}% LEFT · ${Math.round(campaign.acresSaved).toLocaleString()} ACRES SAVED`;
      campaign.events.push({ t: nowS, text: `Drop on ${best.name}: ${Math.round(before)}% → ${Math.round(best.intensity)}%`, kind: 'drop' });
    }
    campaign.momentUntilS = nowS + 7;
    campaign.radioLine = `DISPATCH: "Good drop, Emberline 7 — ${best.name} is ${best.intensity <= 10 ? 'knocked down' : 'hurting, hit it again or move on'}."`;
    campaign.radioUntilS = nowS + 8;
    return true;
  }
  campaign.momentLine = 'DROP AWAY — NO FIRE UNDER THE LOAD · WATER WASTED';
  campaign.momentUntilS = nowS + 5;
  campaign.events.push({ t: nowS, text: 'Drop missed every line', kind: 'drop' });
  return true;
}

// One physics + systems step. input: {throttle, bank, pitch, drop, brake}
// (bank/pitch are -1..1 stick positions). dt is sim seconds.
export function stepFlight(campaign, ac, input, dt) {
  const nowS = campaign.simTimeS;
  if (ac.crashed) return;
  if (ac.dropCooldownS > 0) ac.dropCooldownS -= dt;

  // --- throttle / speed ---
  ac.throttle = clamp(input.throttle ?? ac.throttle, 0, 1);
  const targetKt = ac.onGround ? ac.throttle * MAX_SPEED_KT : 55 + ac.throttle * (MAX_SPEED_KT - 55);
  const accel = ac.onGround ? 14 : 9;
  ac.speedKt += clamp(targetKt - ac.speedKt, -accel * dt * 1.6, accel * dt);
  if (input.brake) ac.speedKt = Math.max(0, ac.speedKt - 40 * dt);

  // --- bank / pitch (stick, with auto-level) ---
  const bankTarget = (input.bank ?? 0) * 32;
  ac.bankDeg += clamp(bankTarget - ac.bankDeg, -90 * dt, 90 * dt);
  const pitchTarget = (input.pitch ?? 0) * 14;
  ac.pitchDeg += clamp(pitchTarget - ac.pitchDeg, -40 * dt, 40 * dt);

  // --- heading follows bank ---
  if (!ac.onGround) ac.headingDeg = (ac.headingDeg + ac.bankDeg * 0.35 * dt + 360) % 360;

  // --- position + altitude ---
  const speedMs = ac.speedKt * KT_TO_MS;
  const h = deg2rad(ac.headingDeg);
  ac.x += Math.sin(h) * speedMs * dt;
  ac.z += Math.cos(h) * speedMs * dt;
  const ground = terrainHeight(ac.x, ac.z);
  if (ac.onGround) {
    ac.altM = ground;
    if (ac.speedKt >= ROTATE_KT && ac.pitchDeg > 2) {
      ac.onGround = false; ac.airborne = true; ac.stopped = false;
      campaign.events.push({ t: nowS, text: 'Airborne', kind: 'fly' });
    }
  } else {
    const climbMs = Math.sin(deg2rad(ac.pitchDeg)) * speedMs * 0.9 - (ac.throttle < 0.25 ? 2.5 : 0);
    ac.altM += climbMs * dt;
    const agl = ac.altM - ground;
    if (agl <= 0) {
      // Touchdown: only a runway / strip / lake-shore flat counts as a landing.
      const zone = campaign.evacZones.find((z) => isOnEvacStrip(z, ac.x, ac.z));
      const onStrip = isOnRunway(ac.x, ac.z) || !!zone;
      const onLake = isOverLake(ac.x, ac.z);
      if (onLake && ac.speedKt > 60) {
        ac.crashed = true; campaign.phase = 'crashed';
        campaign.events.push({ t: nowS, text: 'Ditched in Bluebird Lake', kind: 'crash' });
        return;
      }
      if (onStrip && ac.speedKt < 115) {
        ac.altM = ground; ac.onGround = true; ac.airborne = false; ac.bankDeg = 0; ac.pitchDeg = 0;
        campaign.events.push({ t: nowS, text: zone ? `Down at ${zone.name} strip` : 'Down at Tanker Base 7', kind: 'land' });
      } else if (ac.speedKt < 70) {
        ac.crashed = true; campaign.phase = 'crashed';
        campaign.events.push({ t: nowS, text: 'Forced landing in rough terrain', kind: 'crash' });
        return;
      } else {
        ac.altM = ground + 2; // skimmed the ridge — bounce, keep flying
        ac.pitchDeg = Math.max(ac.pitchDeg, 6);
      }
    }
  }

  // --- rollout / stopped ---
  if (ac.onGround) {
    if (ac.throttle < 0.05 && ac.speedKt < 8) {
      if (!ac.stopped) { ac.stopped = true; }
      ac.speedKt = Math.max(0, ac.speedKt - 25 * dt);
    } else if (ac.throttle < 0.05) {
      ac.speedKt = Math.max(0, ac.speedKt - 18 * dt);
    }
  }

  // --- fuel (burn scales with throttle; BINGO at 25%) ---
  ac.fuelPct -= dt * (0.08 + ac.throttle * 0.25);
  if (ac.fuelPct <= 0) {
    ac.fuelPct = 0;
    if (!ac.onGround) { ac.crashed = true; campaign.phase = 'crashed'; campaign.events.push({ t: nowS, text: 'Flamed out — fuel exhausted', kind: 'crash' }); return; }
  }
  if (ac.fuelPct <= BINGO_FUEL_PCT && !campaign.bingoCalled) {
    campaign.bingoCalled = true;
    campaign.momentLine = `BINGO FUEL ${Math.round(ac.fuelPct)}% — DIVERT OR PRESS ON`;
    campaign.momentUntilS = nowS + 8;
    campaign.radioLine = 'DISPATCH: "Emberline 7, you are BINGO — divert now or press on, your call."';
    campaign.radioUntilS = nowS + 9;
    campaign.events.push({ t: nowS, text: `BINGO fuel ${Math.round(ac.fuelPct)}%`, kind: 'fuel' });
  }

  // --- scoop: low slow pass over the lake fills the tank ---
  const aglNow = ac.altM - terrainHeight(ac.x, ac.z);
  if (!ac.onGround && isOverLake(ac.x, ac.z) && aglNow < 45) {
    if (aglNow <= SCOOP_MAX_ALT_M && ac.speedKt >= SCOOP_MIN_KT && ac.speedKt <= SCOOP_MAX_KT) {
      const cap = waterCapacityFor(ac.pax);
      if (ac.waterGal < cap) {
        ac.waterGal = Math.min(cap, ac.waterGal + 620 * dt);
        ac.scoopState = 'filling';
        if (ac.waterGal >= cap - 1 && !campaign.scoopFullCalled) {
          campaign.scoopFullCalled = true;
          campaign.momentLine = `TANK FULL — ${Math.round(cap).toLocaleString()} GAL · DROP TOWN EDGE NEXT`;
          campaign.momentUntilS = nowS + 6;
          campaign.radioLine = 'DISPATCH: "Tank full — Town Edge is your drop, Emberline 7."';
          campaign.radioUntilS = nowS + 7;
        }
      } else ac.scoopState = 'idle';
    } else if (ac.waterGal < waterCapacityFor(ac.pax)) {
      const why = aglNow > SCOOP_MAX_ALT_M ? 'TOO HIGH' : 'TOO FAST';
      if (ac.scoopState !== 'failed-high' && ac.scoopState !== 'failed-fast') {
        campaign.scoopFails += 1;
        campaign.events.push({ t: nowS, text: `Scoop failed — ${why} (${Math.round(aglNow)} ft, ${Math.round(ac.speedKt)} kt)`, kind: 'scoop' });
        campaign.radioLine = `DISPATCH: "Scoop failed, ${why.toLowerCase()} — get down to 60 ft and 80–140 kt."`;
        campaign.radioUntilS = nowS + 6;
      }
      ac.scoopState = why === 'TOO HIGH' ? 'failed-high' : 'failed-fast';
    }
  } else if (ac.scoopState === 'filling') ac.scoopState = 'idle';

  // --- drop ---
  if (input.drop) applyDropLoadout(campaign, ac, nowS);

  // --- boarding: stopped on an evac strip boards waiting people ---
  const zoneHere = campaign.evacZones.find((z) => isOnEvacStrip(z, ac.x, ac.z));
  if (ac.onGround && ac.stopped && zoneHere && zoneHere.waiting > 0 && ac.pax < PAX_CAPACITY) {
    ac.boardingS += dt;
    if (ac.boardingS >= 1.2) {
      ac.boardingS = 0;
      zoneHere.waiting -= 1; zoneHere.boarded += 1; ac.pax += 1;
      campaign.evacueesSaved += 1;
      campaign.score = computeScore(campaign);
      // Passengers displace water: cap the tank.
      ac.waterGal = Math.min(ac.waterGal, waterCapacityFor(ac.pax));
      if (zoneHere.waiting === 0) {
        campaign.momentLine = `${zoneHere.boarded} EVACUEES ABOARD — ${zoneHere.name} CLEAR`;
        campaign.momentUntilS = nowS + 7;
        campaign.radioLine = `DISPATCH: "${zoneHere.name} clear — ${zoneHere.boarded} souls aboard, get them home."`;
        campaign.radioUntilS = nowS + 8;
        campaign.events.push({ t: nowS, text: `${zoneHere.name} evacuated (${zoneHere.boarded})`, kind: 'evac' });
      }
    }
  } else ac.boardingS = 0;

  // --- turnaround: stopped at base refuels and re-arms ---
  if (ac.onGround && ac.stopped && isOnRunway(ac.x, ac.z)) {
    if (ac.fuelPct < 100 || ac.waterGal < waterCapacityFor(ac.pax)) {
      ac.turnaroundS += dt;
      if (ac.turnaroundS >= 20) {
        ac.turnaroundS = 0; ac.fuelPct = 100; ac.waterGal = waterCapacityFor(ac.pax);
        campaign.events.push({ t: nowS, text: 'Turnaround complete — fuel + tank full', kind: 'base' });
        campaign.radioLine = 'DISPATCH: "Turnaround done — fuel and tank full, you are cleared to go."';
        campaign.radioUntilS = nowS + 6;
      }
    }
  } else ac.turnaroundS = 0;

  // --- score / containment bookkeeping ---
  campaign.score = computeScore(campaign);
  campaign.containedPct = fireContainedPct(campaign);
}
