// EMBERLINE — render.js — the chase-view renderer: golden-hour sky, projected
// 3D valley, real fire, the tanker, the drop plume. Everything is drawn on one
// 2D canvas from the 3D world model in world.js: the horizon tilts with the
// bank, the terrain is perspective-projected, and the fire is layered flame
// shapes with embers and wind-blown smoke — never cones, never dots.
// The whole scene rolls by -bank around the screen centre so a turn reads as
// a turn, and the aircraft banks with it.
import { terrainHeight, projectToScreen, deg2rad, clamp, lerp } from './world.js';
import { LAKE, BASE } from './state.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

const SKY_TOP = '#2e1e4e';
const SKY_MID = '#b34a2e';
const SKY_HORIZON = '#ff9a3d';
const SUN_X = 0.72;

function skyGradient(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW_H * 0.62);
  g.addColorStop(0, SKY_TOP);
  g.addColorStop(0.55, SKY_MID);
  g.addColorStop(1, SKY_HORIZON);
  return g;
}

// One flame: layered teardrop with a wavy edge that flickers with time.
// Outer orange shell, mid amber, pale core — plus a dark smoke base.
export function drawFlame(ctx, x, y, s, t, seed) {
  const flick = 1 + 0.16 * Math.sin(t * 7 + seed * 3.1) + 0.08 * Math.sin(t * 13 + seed * 7.7);
  const w = s * 0.62 * flick;
  const h = s * flick;
  const layers = [
    { c: 'rgba(255,74,0,0.95)', sx: 1.0, sy: 1.0 },
    { c: 'rgba(255,150,20,0.95)', sx: 0.68, sy: 0.78 },
    { c: 'rgba(255,214,80,0.95)', sx: 0.42, sy: 0.55 },
    { c: 'rgba(255,246,180,0.95)', sx: 0.2, sy: 0.32 },
  ];
  for (const L of layers) {
    ctx.fillStyle = L.c;
    ctx.beginPath();
    const ww = w * L.sx, hh = h * L.sy;
    const sway = Math.sin(t * 3.2 + seed * 5.3) * ww * 0.14;
    ctx.moveTo(x - ww, y);
    ctx.bezierCurveTo(x - ww * 1.15, y - hh * 0.45, x - ww * 0.55, y - hh * 0.85, x + sway, y - hh);
    ctx.bezierCurveTo(x + ww * 0.55, y - hh * 0.85, x + ww * 1.15, y - hh * 0.45, x + ww, y);
    ctx.quadraticCurveTo(x, y + hh * 0.12, x - ww, y);
    ctx.fill();
  }
}

function drawSmokeColumn(ctx, x, y, s, t, seed, windKt) {
  // Grey-brown smoke rising and drifting downwind, fading with height.
  for (let i = 0; i < 5; i++) {
    const k = i / 5;
    const rise = (t * 14 + seed * 40 + i * 26) % 130;
    const drift = rise * 0.55 * (windKt / 20);
    const r = s * (0.5 + k * 0.9);
    ctx.fillStyle = `rgba(58,48,44,${0.5 - k * 0.42})`;
    ctx.beginPath();
    ctx.arc(x + drift + Math.sin(t + i * 2 + seed) * 6, y - rise, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawEmbers(ctx, x, y, s, t, seed) {
  ctx.fillStyle = 'rgba(255,180,60,0.9)';
  for (let i = 0; i < 7; i++) {
    const k = ((t * 0.7 + seed + i * 0.37) % 1);
    const ex = x + Math.sin(seed * 9 + i * 2.4) * s * (0.4 + k);
    const ey = y - k * s * 2.6;
    ctx.globalAlpha = 0.9 * (1 - k);
    ctx.fillRect(ex, ey, 2.5, 2.5);
  }
  ctx.globalAlpha = 1;
}

// The tanker, drawn large in the lower-centre foreground, banking with bankDeg.
// Rear three-quarter view: red-and-white airtanker livery, high wing, belly tank.
export function drawTanker(ctx, cx, cy, scale, bankDeg, pitchDeg, dropping, scooping) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(deg2rad(bankDeg) * 0.65);
  ctx.scale(scale, scale);
  // wings (far wing first) — swept, shorter than the fuselage is long
  ctx.fillStyle = '#8f1d1d';
  ctx.beginPath(); ctx.moveTo(-14, -6); ctx.lineTo(-118, -44); ctx.lineTo(-126, -34); ctx.lineTo(-16, 4); ctx.closePath(); ctx.fill();
  // fuselage
  const fg = ctx.createLinearGradient(0, -26, 0, 22);
  fg.addColorStop(0, '#f4ede0'); fg.addColorStop(0.55, '#e8dcc8'); fg.addColorStop(1, '#b9a888');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(-118, -4); ctx.quadraticCurveTo(-128, -14, -96, -18); ctx.lineTo(96, -20);
  ctx.quadraticCurveTo(128, -18, 132, -6); ctx.lineTo(128, 8); ctx.quadraticCurveTo(90, 20, 20, 20);
  ctx.lineTo(-90, 18); ctx.quadraticCurveTo(-118, 14, -118, -4); ctx.closePath(); ctx.fill();
  // red cheatline + belly tank
  ctx.fillStyle = '#c1272d'; ctx.fillRect(-96, 2, 216, 7);
  ctx.fillStyle = '#7a1a1a';
  ctx.beginPath(); ctx.ellipse(10, 18, 52, 9, 0, 0, Math.PI * 2); ctx.fill();
  // cockpit windows
  ctx.fillStyle = '#1c2f45';
  ctx.beginPath(); ctx.moveTo(96, -19); ctx.lineTo(122, -12); ctx.lineTo(120, -4); ctx.lineTo(96, -8); ctx.closePath(); ctx.fill();
  // near wing
  ctx.fillStyle = '#a8232a';
  ctx.beginPath(); ctx.moveTo(-10, 8); ctx.lineTo(-112, 56); ctx.lineTo(-120, 46); ctx.lineTo(-14, -2); ctx.closePath(); ctx.fill();
  // tail
  ctx.fillStyle = '#c1272d';
  ctx.beginPath(); ctx.moveTo(-104, -16); ctx.lineTo(-132, -58); ctx.lineTo(-118, -60); ctx.lineTo(-92, -18); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8f1d1d';
  ctx.beginPath(); ctx.moveTo(-108, 6); ctx.lineTo(-146, 26); ctx.lineTo(-140, 34); ctx.lineTo(-104, 14); ctx.closePath(); ctx.fill();
  // registration + roundel
  ctx.fillStyle = '#222'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('EMBERLINE 7', 30, -1);
  ctx.fillStyle = '#c1272d'; ctx.beginPath(); ctx.arc(66, 12, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(66, 12, 3.4, 0, Math.PI * 2); ctx.fill();
  // prop blur
  ctx.fillStyle = 'rgba(40,40,40,0.35)';
  ctx.beginPath(); ctx.ellipse(132, -6, 4, 26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Scoop spray behind the belly when skimming the lake: a wide white fan.
  if (scooping) {
    for (let i = 0; i < 46; i++) {
      const k = i / 46;
      ctx.fillStyle = `rgba(225,242,255,${0.85 * (1 - k * 0.7)})`;
      ctx.beginPath();
      ctx.arc(cx - 140 - k * 300, cy + 52 + Math.sin(i * 2.3) * 20 * (0.5 + k), 8 + k * 16, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 20; i++) {
      const k = i / 20;
      ctx.fillStyle = `rgba(225,242,255,${0.7 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(cx - 120 - k * 200, cy + 30 - k * 26, 5 + k * 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Drop plume: a dense white curtain falling behind and below the aircraft.
  if (dropping) {
    for (let i = 0; i < 60; i++) {
      const k = i / 60;
      ctx.fillStyle = `rgba(235,245,255,${0.95 - k * 0.5})`;
      ctx.beginPath();
      ctx.arc(cx - 110 - k * 260, cy + 34 + k * 190 + Math.sin(i * 1.7) * 12, 10 + k * 20, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 30; i++) {
      const k = i / 30;
      ctx.fillStyle = `rgba(235,245,255,${0.85 - k * 0.5})`;
      ctx.beginPath();
      ctx.arc(cx - 100 - k * 220, cy + 60 + k * 170 + Math.cos(i * 2.9) * 14, 8 + k * 16, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// Full chase-view frame. ac = aircraft state, campaign = campaign state,
// opts: {t (anim seconds), dropping (bool), objective {x,z,label} or null}.
export function renderChase(ctx, ac, campaign, opts = {}) {
  const t = opts.t ?? 0;
  const W = VIEW_W, H = VIEW_H;
  const cx = W / 2;
  const horizonY = H * 0.42 - ac.pitchDeg * 2.2;
  const focal = 620;

  ctx.save();
  // Roll the whole world by -bank so the horizon tilts and the turn reads.
  ctx.translate(cx, horizonY);
  ctx.rotate(deg2rad(-ac.bankDeg) * 0.85);
  ctx.translate(-cx, -horizonY);

  // --- sky ---
  ctx.fillStyle = skyGradient(ctx);
  ctx.fillRect(-80, -80, W + 160, horizonY + 80);
  // sun + glow
  const sunX = W * SUN_X, sunY = horizonY - 96;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 190);
  glow.addColorStop(0, 'rgba(255,214,140,0.95)');
  glow.addColorStop(0.35, 'rgba(255,150,60,0.45)');
  glow.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = '#ffe9b8';
  ctx.beginPath(); ctx.arc(sunX, sunY, 30, 0, Math.PI * 2); ctx.fill();
  // high cloud streaks
  ctx.fillStyle = 'rgba(255,190,140,0.28)';
  for (let i = 0; i < 5; i++) {
    const cy2 = 40 + i * 42 + Math.sin(t * 0.1 + i) * 6;
    ctx.beginPath(); ctx.ellipse(140 + i * 230, cy2, 150, 10, 0, 0, Math.PI * 2); ctx.fill();
  }

  // --- ground: valley floor + ridge silhouettes ---
  const groundGrad = ctx.createLinearGradient(0, horizonY, 0, H);
  groundGrad.addColorStop(0, '#7d5a2e');
  groundGrad.addColorStop(0.25, '#5d6b2f');
  groundGrad.addColorStop(1, '#3c4a22');
  ctx.fillStyle = groundGrad;
  ctx.fillRect(-80, horizonY, W + 160, H - horizonY + 80);

  // Ridge layers: projected silhouette polylines at three depths.
  const ridgeLayers = [
    { dist: 2600, color: '#5a3a52', amp: 90, base: horizonY + 6 },
    { dist: 1700, color: '#6b4636', amp: 62, base: horizonY + 26 },
    { dist: 950, color: '#54401f', amp: 40, base: horizonY + 58 },
  ];
  for (const layer of ridgeLayers) {
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(-80, H + 80);
    for (let sx = -80; sx <= W + 80; sx += 16) {
      const wob = Math.sin(sx * 0.008 + layer.dist * 0.01) * layer.amp * 0.6
        + Math.sin(sx * 0.021 + layer.dist) * layer.amp * 0.4;
      ctx.lineTo(sx, layer.base + wob * 0.5);
    }
    ctx.lineTo(W + 80, H + 80);
    ctx.closePath(); ctx.fill();
  }

  // --- projected world objects, far to near ---
  const camBack = 26, camUp = 7;
  const proj = (x, z, altM) => projectToScreen(ac.x, ac.z, ac.altM, x, z, altM, ac.headingDeg, camBack, camUp, focal, cx, horizonY);
  const projGround = (x, z) => {
    const p = proj(x, z, terrainHeight(x, z));
    return p;
  };

  // Field patches (varied greens/browns) on the valley floor.
  const patchCols = ['#6d7a35', '#7a6b2e', '#55682a', '#8a7433', '#4c5e26'];
  for (let i = 0; i < 26; i++) {
    const px = -1600 + ((i * 613) % 3200);
    const pz = -1500 + ((i * 977) % 3000);
    const p1 = projGround(px - 130, pz - 110), p2 = projGround(px + 130, pz - 110);
    const p3 = projGround(px + 130, pz + 110), p4 = projGround(px - 130, pz + 110);
    if (!p1 || !p2 || !p3 || !p4) continue;
    ctx.fillStyle = patchCols[i % patchCols.length];
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Lake: blue ellipse projected as a polygon.
  {
    const pts = [];
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 14) {
      const p = projGround(LAKE.x + Math.cos(a) * LAKE.rx, LAKE.z + Math.sin(a) * LAKE.rz);
      if (p) pts.push(p);
    }
    if (pts.length > 4) {
      ctx.fillStyle = '#3f7fb8';
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,200,120,0.35)';
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#dceefc'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
      const c = projGround(LAKE.x, LAKE.z);
      if (c) ctx.fillText('BLUEBIRD LAKE', c.x, c.y);
    }
  }

  // Runway at base.
  {
    const h = deg2rad(BASE.runwayHeadingDeg);
    const dx = Math.sin(h), dz = Math.cos(h);
    const ax = -dz, az = dx;
    const corners = [
      [BASE.x - dx * 310 - ax * 23, BASE.z - dz * 310 - az * 23],
      [BASE.x + dx * 310 - ax * 23, BASE.z + dz * 310 - az * 23],
      [BASE.x + dx * 310 + ax * 23, BASE.z + dz * 310 + az * 23],
      [BASE.x - dx * 310 + ax * 23, BASE.z - dz * 310 + az * 23],
    ].map(([x, z]) => projGround(x, z));
    if (corners.every(Boolean)) {
      ctx.fillStyle = '#3a3a3e';
      ctx.beginPath(); ctx.moveTo(corners[0].x, corners[0].y);
      for (const p of corners) ctx.lineTo(p.x, p.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f5d76e'; ctx.lineWidth = 2;
      ctx.beginPath();
      const m1 = projGround(BASE.x - dx * 280, BASE.z - dz * 280), m2 = projGround(BASE.x + dx * 280, BASE.z + dz * 280);
      if (m1 && m2) { ctx.moveTo(m1.x, m1.y); ctx.lineTo(m2.x, m2.y); }
      ctx.stroke();
      const bc = projGround(BASE.x, BASE.z);
      if (bc) { ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('TANKER BASE 7', bc.x, bc.y - 14); }
    }
  }

  // Structures: town houses, hospital with cross, lookout tower.
  const drawBox = (x, z, w, d, hgt, col, label) => {
    const base = projGround(x, z);
    if (!base) return;
    const s = base.scale;
    const bw = w * s * 0.9, bh = hgt * s;
    ctx.fillStyle = col;
    ctx.fillRect(base.x - bw / 2, base.y - bh, bw, bh);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(base.x - bw / 2, base.y - bh, bw, bh * 0.25);
    if (label && s > 0.35) {
      ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(label, base.x, base.y - bh - 6);
    }
  };
  // Town cluster
  for (let i = 0; i < 9; i++) {
    const hx = 1050 + (i % 3) * 70, hz = 460 + Math.floor(i / 3) * 60;
    drawBox(hx, hz, 34, 30, 16 + (i % 3) * 6, i % 2 ? '#c9b18a' : '#a89a7c', i === 4 ? 'EMBERLINE TOWN' : null);
  }
  drawBox(520, 1220, 90, 60, 30, '#e8e4da', 'VALLEY GENERAL');
  // hospital cross
  {
    const p = projGround(520, 1220);
    if (p) {
      ctx.fillStyle = '#c1272d';
      ctx.fillRect(p.x - 4, p.y - 52 * p.scale - 8, 8, 16);
      ctx.fillRect(p.x - 8, p.y - 52 * p.scale - 4, 16, 8);
    }
  }
  // Lookout tower
  {
    const p = projGround(1520, -220);
    if (p) {
      const s = p.scale;
      ctx.strokeStyle = '#5a4632'; ctx.lineWidth = Math.max(1.5, 3 * s);
      ctx.beginPath();
      ctx.moveTo(p.x - 14 * s, p.y); ctx.lineTo(p.x - 5 * s, p.y - 46 * s);
      ctx.moveTo(p.x + 14 * s, p.y); ctx.lineTo(p.x + 5 * s, p.y - 46 * s);
      ctx.stroke();
      ctx.fillStyle = '#7a5a3a'; ctx.fillRect(p.x - 16 * s, p.y - 58 * s, 32 * s, 14 * s);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('RIDGE LOOKOUT', p.x, p.y - 58 * s - 6);
    }
  }

  // Evac strips: dirt strip + waiting-people markers.
  for (const zone of campaign.evacZones) {
    const p = projGround(zone.x, zone.z);
    if (!p) continue;
    const s = p.scale;
    ctx.fillStyle = '#a08050';
    ctx.fillRect(p.x - 60 * s, p.y - 4, 120 * s, 8);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${zone.name} — ${zone.waiting} WAITING`, p.x, p.y - 12);
    if (zone.waiting > 0) {
      ctx.fillStyle = '#ffd76e';
      for (let i = 0; i < zone.waiting; i++) {
        ctx.beginPath(); ctx.arc(p.x - 40 * s + i * 10 * s, p.y - 16, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // Trees: depth-scaled triangles scattered on the floor.
  for (let i = 0; i < 60; i++) {
    const tx = -1700 + ((i * 379) % 3400);
    const tz = -1600 + ((i * 631) % 3200);
    if (Math.abs(tx - LAKE.x) < 460 && Math.abs(tz - LAKE.z) < 340) continue;
    const p = projGround(tx, tz);
    if (!p || p.scale < 0.12) continue;
    const th = 26 * p.scale;
    ctx.fillStyle = i % 3 ? '#2f4a1e' : '#3c5a24';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - th); ctx.lineTo(p.x - th * 0.45, p.y); ctx.lineTo(p.x + th * 0.45, p.y);
    ctx.closePath(); ctx.fill();
  }

  // --- fires: flame clusters + smoke + embers, projected on the terrain ---
  for (const fire of campaign.fires) {
    if (fire.intensity <= 10) {
      // Contained: a blackened scar with a thin wisp.
      const p = projGround(fire.x, fire.z);
      if (p) {
        ctx.fillStyle = 'rgba(20,16,12,0.85)';
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 90 * p.scale, 18 * p.scale, 0, 0, Math.PI * 2); ctx.fill();
        if (p.scale > 0.5) {
          ctx.fillStyle = '#9fe8a8'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(`${fire.name} — CONTAINED`, p.x, p.y - 26);
        }
      }
      continue;
    }
    const n = 5 + Math.round(fire.intensity / 22);
    for (let i = 0; i < n; i++) {
      const fx = fire.x + Math.sin(i * 2.7 + fire.x) * 150 * (1 + i * 0.12);
      const fz = fire.z + Math.cos(i * 1.9) * 90;
      const p = projGround(fx, fz);
      if (!p) continue;
      const s = p.scale * (26 + fire.intensity * 0.55) * (0.8 + (i % 3) * 0.18);
      if (s < 3) continue;
      drawSmokeColumn(ctx, p.x, p.y - s * 0.4, s * 0.5, t, i * 1.3 + fire.x * 0.01, campaign.wind.kt);
      drawFlame(ctx, p.x, p.y, s, t, i * 1.7 + fire.x * 0.001);
      drawEmbers(ctx, p.x, p.y - s * 0.5, s, t, i + fire.z * 0.01);
    }
    const lp = projGround(fire.x, fire.z);
    if (lp && lp.scale > 0.2) {
      ctx.fillStyle = '#ffcf5e'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`${fire.name} ${Math.round(fire.intensity)}%`, lp.x, lp.y - 120 * lp.scale - 30);
    }
  }

  // --- objective target ring ahead ---
  if (opts.objective) {
    const op = projGround(opts.objective.x, opts.objective.z);
    if (op) {
      const r = 46 * op.scale + 14;
      ctx.strokeStyle = '#7dff9a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(op.x, op.y - 30, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#7dff9a'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(opts.objective.label, op.x, op.y - 30 - r - 10);
    }
  }

  ctx.restore(); // un-roll

  // --- the tanker, large in the lower-centre foreground ---
  const dropping = !!opts.dropping;
  const scooping = ac.scoopState === 'filling';
  const planeScale = 1.55;
  drawTanker(ctx, cx + 30, H * 0.6, planeScale, ac.bankDeg, ac.pitchDeg, dropping, scooping);

  // Speed streaks when fast and low.
  if (ac.speedKt > 120 && !ac.onGround) {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const y = 120 + i * 90 + Math.sin(t * 2 + i) * 20;
      ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(60 + ac.speedKt * 0.9, y); ctx.stroke();
    }
  }
}
