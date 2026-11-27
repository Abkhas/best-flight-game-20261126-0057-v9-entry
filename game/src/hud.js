// EMBERLINE — hud.js — the flown instrument panel: mission card, compass,
// speed + altitude tapes, gauges, minimap, moment line, radio chatter.
// Every number comes from the live campaign/aircraft state — the HUD is the
// proof the aircraft is being flown, not a picture of one.
import { BINGO_FUEL_PCT, waterCapacityFor, fireContainedPct, formatClock, formatCountdown } from './state.js';
import { M_TO_FT } from './flight.js';
import { terrainHeight } from './world.js';

function $(id) { return document.getElementById(id); }
function setText(id, text) { const el = $(id); if (el && el.textContent !== String(text)) el.textContent = text; }
function setBar(id, pct) { const el = $(id); if (el) el.style.width = `${Math.max(0, Math.min(100, pct))}%`; }

const STAGES = ['BRIEFING', 'TAKEOFF', 'SCOOP', 'DROP', 'EVAC', 'RTB', 'DEBRIEF'];

export function currentStage(campaign, ac) {
  if (campaign.stagedMoment === 'drop') return 'DROP';
  if (campaign.stagedMoment === 'scoop') return 'SCOOP';
  if (campaign.phase === 'debrief') return 'DEBRIEF';
  if (campaign.evacueesSaved > 0 && ac.waterGal < 400) return 'RTB';
  if (campaign.evacueesSaved > 0) return 'EVAC';
  if (campaign.drops > 0) return 'EVAC';
  if (ac.waterGal >= waterCapacityFor(ac.pax) - 5 && ac.waterGal > 100) return 'DROP';
  if (ac.airborne) return 'SCOOP';
  return 'TAKEOFF';
}

export function nextStepText(campaign, ac) {
  if (campaign.stagedMoment === 'drop') return 'DROP TOWN EDGE — SECOND LOAD ON THE LINE';
  if (campaign.stagedMoment === 'scoop') return 'SCOOP BLUEBIRD LAKE — LOW + SLOW, 60 FT / 80–140 KT';
  if (campaign.phase === 'debrief') return 'SORTIE COMPLETE — SEE DEBRIEF';
  if (ac.onGround && ac.stopped) {
    const zone = campaign.evacZones.find((z) => z.waiting > 0 && Math.hypot(ac.x - z.x, ac.z - z.z) < 260);
    if (zone) return `BOARDING ${zone.name} — ${zone.waiting} WAITING`;
    if (Math.hypot(ac.x - (-1420), ac.z - 920) < 400) return ac.turnaroundS > 0 ? `TURNAROUND ${Math.ceil(20 - ac.turnaroundS)}s — FUEL + TANK` : 'AT BASE — THROTTLE UP TO GO';
    return 'THROTTLE UP — TAKE OFF';
  }
  if (ac.waterGal < 100 && campaign.drops === 0) return 'SCOOP BLUEBIRD LAKE — LOW + SLOW, 60 FT / 80–140 KT';
  if (campaign.drops === 0) return 'DROP TOWN EDGE — SPACE OVER THE LINE';
  if (campaign.evacueesSaved === 0) return 'EVAC PINE HOLLOW — LAND THE DIRT STRIP, 8 WAITING';
  return 'RTB TANKER BASE 7 — LAND + DEBRIEF';
}

export function updateHud(campaign, ac, nowS) {
  const stage = currentStage(campaign, ac);
  const stageIdx = STAGES.indexOf(stage);
  setText('hud-sortie', `SORTIE 3 · EMBERLINE VALLEY · ${campaign.loadoutId.toUpperCase()} LOADOUT`);
  setText('hud-objective', `OBJECTIVE: ${nextStepText(campaign, ac)}`);
  setText('hud-stage', `STAGE ${stageIdx + 1}/7 — ${stage}`);
  setBar('hud-stage-bar', ((stageIdx + 1) / 7) * 100);
  setText('hud-score', campaign.score.toLocaleString());
  setText('hud-clock', `T+${formatClock(campaign.simTimeS)}`);
  setText('hud-wind', `WIND ${campaign.wind.fromDeg}° / ${campaign.wind.kt} KT${campaign.windShifted ? ' — SHIFTED' : ''}`);
  setText('hud-contained', `${fireContainedPct(campaign)}%`);
  setText('hud-speed', `${Math.round(ac.speedKt)}`);
  setText('hud-alt', `${Math.round((ac.altM - terrainHeight(ac.x, ac.z)) * M_TO_FT)}`);
  setText('hud-hdg', `${String(Math.round(ac.headingDeg)).padStart(3, '0')}°`);
  setText('hud-water', `${Math.round(ac.waterGal).toLocaleString()} / ${Math.round(waterCapacityFor(ac.pax)).toLocaleString()} GAL`);
  setBar('hud-water-bar', (ac.waterGal / waterCapacityFor(ac.pax)) * 100);
  setText('hud-fuel', `${Math.round(ac.fuelPct)}%`);
  setBar('hud-fuel-bar', ac.fuelPct);
  const fuelEl = $('hud-fuel');
  if (fuelEl) fuelEl.style.color = ac.fuelPct <= BINGO_FUEL_PCT ? '#ff5a4e' : '#fff';
  setText('hud-pax', `${ac.pax} / 12`);
  setBar('hud-pax-bar', (ac.pax / 12) * 100);
  setText('hud-drops', `${campaign.drops}`);
  setText('hud-acres', `${Math.round(campaign.acresSaved).toLocaleString()}`);
  setText('hud-evac', `${campaign.evacueesSaved}`);
  setText('hud-structures', `${campaign.structuresSaved} / 3`);
  setText('hud-cooldown', ac.dropCooldownS > 0 ? `DROP READY IN ${Math.ceil(ac.dropCooldownS)}s` : 'DROP READY — SPACE');
  const scoopEl = $('hud-scoop');
  if (scoopEl) {
    scoopEl.textContent = ac.scoopState === 'filling' ? 'SCOOPING — TANK FILLING'
      : ac.scoopState === 'failed-high' ? 'SCOOP FAILED — TOO HIGH'
      : ac.scoopState === 'failed-fast' ? 'SCOOP FAILED — TOO FAST' : 'SCOOP READY';
    scoopEl.style.color = ac.scoopState === 'filling' ? '#7dff9a' : ac.scoopState === 'idle' ? '#cfe3ff' : '#ff9a4e';
  }
  // Structure countdowns
  const cd = $('hud-structures-list');
  if (cd) {
    cd.innerHTML = campaign.structures.map((s) => {
      const state = s.saved ? 'SAVED ✓' : s.lost ? 'LOST ✗' : formatCountdown(s.countdownS);
      const cls = s.saved ? 'ok' : s.lost ? 'bad' : s.countdownS < 120 ? 'urgent' : '';
      return `<div class="struct ${cls}"><span>${s.name}</span><b>${state}</b></div>`;
    }).join('');
  }
  // Compass strip
  const comp = $('hud-compass');
  if (comp) {
    let ticks = '';
    for (let d = -60; d <= 60; d += 15) {
      const hdg = (Math.round(ac.headingDeg) + d + 360) % 360;
      ticks += `<span class="tick${d === 0 ? ' centre' : ''}">${String(hdg).padStart(3, '0')}</span>`;
    }
    comp.innerHTML = ticks;
  }
  // Attitude indicator: horizon line rotates with bank, shifts with pitch.
  const ai = $('hud-ai-horizon');
  if (ai) {
    ai.style.transform = `rotate(${-ac.bankDeg}deg) translateY(${ac.pitchDeg * 1.6}px)`;
  }
  const aiBank = $('hud-ai-bank');
  if (aiBank) aiBank.textContent = `BANK ${ac.bankDeg >= 0 ? 'R' : 'L'} ${Math.abs(Math.round(ac.bankDeg))}°`;
  // Moment banner
  const mom = $('hud-moment');
  if (mom) {
    if (nowS < campaign.momentUntilS && campaign.momentLine) {
      mom.textContent = campaign.momentLine;
      mom.style.display = 'block';
    } else mom.style.display = 'none';
  }
  // Radio chatter
  const radio = $('hud-radio');
  if (radio) {
    if (nowS < campaign.radioUntilS && campaign.radioLine) {
      radio.textContent = campaign.radioLine;
      radio.style.display = 'block';
    } else radio.style.display = 'none';
  }
  // Fire list
  const fl = $('hud-fires-list');
  if (fl) {
    fl.innerHTML = campaign.fires.map((f) => {
      const state = f.intensity <= 10 ? 'CONTAINED ✓' : `${Math.round(f.intensity)}% — ${Math.round(f.acres)} AC`;
      const cls = f.intensity <= 10 ? 'ok' : f.intensity > 80 ? 'urgent' : '';
      return `<div class="fire ${cls}"><span>${f.name}</span><b>${state}</b></div>`;
    }).join('');
  }
  drawMinimap(campaign, ac);
}

function drawMinimap(campaign, ac) {
  const cv = $('hud-minimap');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const toMap = (x, z) => [W / 2 + (x / 1800) * (W / 2 - 6), H / 2 + (z / 1800) * (H / 2 - 6)];
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#22331d'; ctx.fillRect(0, 0, W, H);
  // lake
  ctx.fillStyle = '#3f7fb8';
  ctx.beginPath(); ctx.ellipse(...toMap(-620, -720), 26, 18, 0, 0, Math.PI * 2); ctx.fill();
  // fires
  for (const f of campaign.fires) {
    const [x, y] = toMap(f.x, f.z);
    ctx.fillStyle = f.intensity <= 10 ? '#7dff9a' : '#ff5a00';
    ctx.beginPath(); ctx.arc(x, y, f.intensity <= 10 ? 4 : 4 + f.intensity / 18, 0, Math.PI * 2); ctx.fill();
  }
  // structures
  for (const s of campaign.structures) {
    const [x, y] = toMap(s.x, s.z);
    ctx.fillStyle = s.saved ? '#7dff9a' : s.lost ? '#ff5a4e' : '#ffd76e';
    ctx.fillRect(x - 3, y - 3, 6, 6);
  }
  // evac zones
  for (const z of campaign.evacZones) {
    const [x, y] = toMap(z.x, z.z);
    ctx.fillStyle = '#7dd7ff';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    if (z.waiting > 0) { ctx.fillStyle = '#fff'; ctx.font = 'bold 9px sans-serif'; ctx.fillText(String(z.waiting), x + 6, y + 3); }
  }
  // base
  const [bx, by] = toMap(-1420, 920);
  ctx.fillStyle = '#fff'; ctx.fillRect(bx - 4, by - 2, 8, 4);
  // aircraft
  const [ax, ay] = toMap(ac.x, ac.z);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(ax, ay - 6); ctx.lineTo(ax + 4, ay + 5); ctx.lineTo(ax - 4, ay + 5); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.strokeRect(1, 1, W - 2, H - 2);
}
