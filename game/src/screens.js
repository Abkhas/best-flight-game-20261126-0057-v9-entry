// EMBERLINE — screens.js — title, briefing and debrief: the full arc around
// the sortie. Briefing shows the fire map, wind, zones and evacuee locations
// with the pick-1-of-3 loadout. Debrief is the proof shot: score, acres,
// structures, evacuees, water, fuel and time from the flown record — the same
// numbers the HUD showed in flight, so every screenshot agrees.
import { LOADOUTS, STRUCTURES, FIRE_LINES, EVAC_ZONES, LAKE, BASE, formatClock, formatCountdown, computeScore, fireContainedPct } from './state.js';

function $(id) { return document.getElementById(id); }

export function showScreen(name) {
  for (const s of ['title', 'briefing', 'debrief', 'crashed']) {
    const el = $(`screen-${s}`);
    if (el) el.style.display = s === name ? 'flex' : 'none';
  }
  const hud = $('hud');
  if (hud) hud.style.display = name === 'flying' ? 'block' : 'none';
  if (name === 'flying') {
    for (const s of ['title', 'briefing', 'debrief', 'crashed']) {
      const el = $(`screen-${s}`);
      if (el) el.style.display = 'none';
    }
  }
}

export function renderTitle(lastRecord) {
  const el = $('title-record');
  if (el) {
    el.innerHTML = lastRecord
      ? `LAST SORTIE — SCORE <b>${lastRecord.score.toLocaleString()}</b> · ${Math.round(lastRecord.acresSaved).toLocaleString()} ACRES · ${lastRecord.evacueesSaved} EVACUEES · ${Math.round(lastRecord.waterDroppedGal).toLocaleString()} GAL · ${formatClock(lastRecord.timeS)}`
      : 'NO SORTIE FLOWN YET — FLY SORTIE 3 TO SET THE RECORD';
  }
  showScreen('title');
}

export function renderBriefing(campaign) {
  const fires = $('brief-fires');
  if (fires) {
    fires.innerHTML = campaign.fires.map((f) => {
      const s = campaign.structures.find((x) => x.id === f.threatens);
      return `<div class="brief-row"><span>${f.name}</span><b>${Math.round(f.intensity)}% · ${Math.round(f.acres)} AC</b><i>threatens ${s ? s.name : ''} — ${s ? formatCountdown(s.countdownS) : ''}</i></div>`;
    }).join('');
  }
  const evac = $('brief-evac');
  if (evac) {
    evac.innerHTML = campaign.evacZones.map((z) => `<div class="brief-row"><span>${z.name}</span><b>${z.waiting} PEOPLE WAITING</b><i>dirt strip — land slow, board 1.2s each</i></div>`).join('');
  }
  const wind = $('brief-wind');
  if (wind) wind.textContent = `WIND ${campaign.wind.fromDeg}° / ${campaign.wind.kt} KT NOW — SHIFT TO 295° / 26 KT EXPECTED MID-SORTIE. A SHIFTED WIND JUMPS THE LINE.`;
  const load = $('brief-loadouts');
  if (load) {
    load.innerHTML = Object.entries(LOADOUTS).map(([id, l]) => (
      `<button class="loadout${campaign.loadoutId === id ? ' picked' : ''}" data-loadout="${id}">
        <b>${l.name}</b><span>${l.blurb}</span><i>power ${l.dropPower} · radius ${l.radiusM} m · reload ${l.cooldownS}s</i>
      </button>`
    )).join('');
    load.querySelectorAll('[data-loadout]').forEach((b) => {
      b.addEventListener('click', () => {
        campaign.loadoutId = b.dataset.loadout;
        renderBriefing(campaign);
      });
    });
  }
  drawBriefMap(campaign);
  showScreen('briefing');
}

function drawBriefMap(campaign) {
  const cv = $('brief-map');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const toMap = (x, z) => [W / 2 + (x / 1800) * (W / 2 - 10), H / 2 + (z / 1800) * (H / 2 - 10)];
  ctx.fillStyle = '#1d2a18'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo((W / 6) * i, 0); ctx.lineTo((W / 6) * i, H); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, (H / 6) * i); ctx.lineTo(W, (H / 6) * i); ctx.stroke(); }
  ctx.fillStyle = '#3f7fb8';
  ctx.beginPath(); ctx.ellipse(...toMap(LAKE.x, LAKE.z), 34, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#cfe3ff'; ctx.font = 'bold 12px sans-serif'; ctx.fillText('BLUEBIRD LAKE — SCOOP HERE', ...toMap(LAKE.x, LAKE.z).map((v, i) => (i === 0 ? v - 70 : v + 34)));
  for (const f of campaign.fires) {
    const [x, y] = toMap(f.x, f.z);
    ctx.fillStyle = '#ff5a00';
    ctx.beginPath(); ctx.arc(x, y, 10 + f.intensity / 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.fillText(`${f.name} ${Math.round(f.intensity)}%`, x + 14, y + 4);
  }
  for (const s of campaign.structures) {
    const [x, y] = toMap(s.x, s.z);
    ctx.fillStyle = '#ffd76e'; ctx.fillRect(x - 5, y - 5, 10, 10);
    ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText(`${s.name} ${formatCountdown(s.countdownS)}`, x + 9, y + 4);
  }
  for (const z of campaign.evacZones) {
    const [x, y] = toMap(z.x, z.z);
    ctx.fillStyle = '#7dd7ff'; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText(`${z.name} — ${z.waiting} waiting`, x + 9, y + 4);
  }
  const [bx, by] = toMap(BASE.x, BASE.z);
  ctx.fillStyle = '#fff'; ctx.fillRect(bx - 6, by - 3, 12, 6);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.fillText('TANKER BASE 7', bx + 10, by + 4);
  // wind arrow
  ctx.strokeStyle = '#7dff9a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(W - 90, 30); ctx.lineTo(W - 40, 30); ctx.stroke();
  ctx.fillStyle = '#7dff9a'; ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`WIND ${campaign.wind.fromDeg}° ${campaign.wind.kt} KT →`, W - 150, 18);
}

export function renderDebrief(campaign, ac, record) {
  const r = record || {
    score: campaign.score, drops: campaign.drops, waterDroppedGal: campaign.waterDroppedGal,
    evacueesSaved: campaign.evacueesSaved, acresSaved: campaign.acresSaved,
    structuresSaved: campaign.structuresSaved, fuelPct: ac.fuelPct, timeS: campaign.simTimeS,
    loadoutId: campaign.loadoutId, containedPct: fireContainedPct(campaign),
  };
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set('deb-score', r.score.toLocaleString());
  set('deb-acres', Math.round(r.acresSaved).toLocaleString());
  set('deb-structures', `${r.structuresSaved} / 3 SAVED`);
  set('deb-evac', `${r.evacueesSaved} EVACUEES`);
  set('deb-water', `${Math.round(r.waterDroppedGal).toLocaleString()} GAL`);
  set('deb-drops', `${r.drops} DROPS`);
  set('deb-fuel', `${Math.round(r.fuelPct)}% FUEL LEFT`);
  set('deb-time', formatClock(r.timeS));
  set('deb-contained', `${r.containedPct}% FIRE CONTAINED`);
  set('deb-loadout', `${(r.loadoutId || campaign.loadoutId).toUpperCase()} LOADOUT`);
  const verdict = $('deb-verdict');
  if (verdict) {
    verdict.textContent = r.structuresSaved === 3 && r.evacueesSaved >= 8
      ? 'VALLEY HELD — EVERY STRUCTURE STANDING, EVERY EVACUEE HOME'
      : r.structuresSaved >= 1 && r.evacueesSaved >= 8
        ? `TOWN EDGE HELD — ${r.evacueesSaved} EVACUEES HOME, ${r.structuresSaved} STRUCTURE SAVED`
        : r.evacueesSaved >= 8
          ? `${r.evacueesSaved} EVACUEES HOME — THE LINES STILL BURN, FLY IT AGAIN`
          : r.structuresSaved >= 1
            ? 'LINE HELD AT THE TOWN EDGE — THE VALLEY STILL BURNS'
            : 'SORTIE FLOWN — THE FIRE STILL BURNS, FLY IT AGAIN';
  }
  const list = $('deb-events');
  if (list) {
    const evts = (record && record.events) || campaign.events;
    list.innerHTML = evts.slice(-8).map((e) => `<div class="deb-event"><span>T+${formatClock(e.t)}</span>${e.text}</div>`).join('');
  }
  showScreen('debrief');
}

export function renderCrashed(campaign) {
  const el = $('crash-text');
  if (el) el.textContent = campaign.events.filter((e) => e.kind === 'crash').slice(-1)[0]?.text || 'SORTIE LOST';
  showScreen('crashed');
}
