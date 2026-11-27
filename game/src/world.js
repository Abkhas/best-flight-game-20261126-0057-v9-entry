// EMBERLINE — world.js — the valley: terrain height, wind, fire spread, projection.
// The valley is a real 3D heightfield (ridges ring a flat floor) and every object
// the renderer draws — lake, runway, town, fires, strips — is placed in that
// world and perspective-projected by projectToScreen, so the chase view reads
// as flown over 3D terrain, not as a flat picture.
import { MAP_SIZE, LAKE, BASE, WIND_SHIFT } from './state.js';

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapDeg = (a) => { while (a > 180) a -= 360; while (a < -180) a += 360; return a; };
export const deg2rad = (d) => (d * Math.PI) / 180;
export const dist2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// Terrain height in metres: flat valley floor, ridges rising toward the edges,
// a low spur behind the town and a knoll under the lookout tower.
export function terrainHeight(x, z) {
  const edge = Math.min(1.35, Math.max(Math.abs(x), Math.abs(z)) / (MAP_SIZE / 2));
  const ridge = Math.min(230, Math.pow(Math.max(0, edge - 0.55) / 0.45, 2) * 190);
  const spur = 46 * Math.exp(-(Math.pow(x - 1350, 2) + Math.pow(z + 350, 2)) / (2 * 420 * 420));
  const knoll = 30 * Math.exp(-(Math.pow(x - 1520, 2) + Math.pow(z + 220, 2)) / (2 * 260 * 260));
  const ripple = 6 * Math.sin(x * 0.004) * Math.cos(z * 0.005) + 4 * Math.sin((x + z) * 0.0021);
  const h = Math.max(0, ridge + spur + knoll + ripple);
  // Flattened discs at every landing surface, so an approach can actually
  // descend onto the runway / strips instead of skimming a rising slope.
  const flats = [[-1420, 920, 480], [-220, 1320, 430], [1420, -1120, 430]];
  let flat = h;
  for (const [fx, fz, fr] of flats) {
    const d = Math.hypot(x - fx, z - fz);
    if (d < fr) {
      const k = 0.5 + 0.5 * Math.cos(Math.PI * (d / fr)); // 1 at centre, 0 at edge
      flat = flat * (1 - k) + 6 * k;
    }
  }
  return flat;
}

export function isOverLake(x, z) {
  const dx = (x - LAKE.x) / LAKE.rx;
  const dz = (z - LAKE.z) / LAKE.rz;
  return dx * dx + dz * dz <= 1;
}

export function isOnRunway(x, z) {
  // Base runway: centred on BASE, along its heading, 620 m long, 46 m wide.
  const dx = x - BASE.x, dz = z - BASE.z;
  const along = dx * Math.cos(deg2rad(BASE.runwayHeadingDeg - 90)) + dz * Math.sin(deg2rad(BASE.runwayHeadingDeg - 90));
  const across = -dx * Math.sin(deg2rad(BASE.runwayHeadingDeg - 90)) + dz * Math.cos(deg2rad(BASE.runwayHeadingDeg - 90));
  return Math.abs(along) <= 310 && Math.abs(across) <= 30;
}

export function isOnEvacStrip(zone, x, z) {
  const dx = x - zone.x, dz = z - zone.z;
  const h = deg2rad(zone.stripHeadingDeg - 90);
  const along = dx * Math.cos(h) + dz * Math.sin(h);
  const across = -dx * Math.sin(h) + dz * Math.cos(h);
  return Math.abs(along) <= 210 && Math.abs(across) <= 22;
}

export function windAt(campaign) {
  if (!campaign.windShifted && campaign.simTimeS >= WIND_SHIFT.atSimS) {
    campaign.windShifted = true;
    campaign.wind = { fromDeg: WIND_SHIFT.fromDeg, kt: WIND_SHIFT.kt };
    campaign.events.push({ t: campaign.simTimeS, text: 'WIND SHIFT — now 295° at 26 kt. The Ridge Line just jumped the break.', kind: 'wind' });
    campaign.momentLine = 'WIND SHIFT 295° / 26 KT — LINE JUMPED';
    campaign.momentUntilS = campaign.simTimeS + 6;
    campaign.radioLine = 'DISPATCH: "Wind just swung to 295 — Ridge Line jumped the break, re-plan your drop."';
    campaign.radioUntilS = campaign.simTimeS + 9;
  }
  return campaign.wind;
}

// Fire spread: every line grows with the wind, and the structure it threatens
// counts down faster while its line burns hot. A line under 10 intensity is
// contained — its structure is saved and the countdown stops.
export function updateFires(campaign, dt) {
  const wind = windAt(campaign);
  for (const fire of campaign.fires) {
    if (fire.intensity <= 10) continue;
    const growth = 0.12 * (wind.kt / 18) * dt;
    fire.intensity = clamp(fire.intensity + growth, 0, 100);
    fire.acres += growth * 2.2 * dt;
    const structure = campaign.structures.find((s) => s.id === fire.threatens);
    if (structure && !structure.saved && !structure.lost) {
      structure.countdownS -= dt * (0.55 + fire.intensity / 130);
      if (structure.countdownS <= 0) {
        structure.countdownS = 0;
        structure.lost = true;
        campaign.events.push({ t: campaign.simTimeS, text: `${structure.name.toUpperCase()} LOST TO THE FIRE`, kind: 'loss' });
        campaign.radioLine = `DISPATCH: "${structure.name} is gone — do not let the next one go the same way."`;
        campaign.radioUntilS = campaign.simTimeS + 9;
      }
    }
  }
}

// Perspective projection: world point -> screen point for a chase camera
// sitting behind and above the aircraft, looking along its heading. (ax,az,
// aaltM) is the aircraft; (px,pz,paltM) is the point. Returns null when the
// point is behind the camera. screenY uses true altitude so ridges, the lake
// and the fire columns sit in the world correctly.
export function projectToScreen(ax, az, aaltM, px, pz, paltM, headingDeg, camBackM, camUpM, focal, cx, horizonY) {
  const h = deg2rad(headingDeg);
  const camX = ax - Math.sin(h) * camBackM;
  const camZ = az - Math.cos(h) * camBackM;
  const camAlt = aaltM + camUpM;
  const dx = px - camX, dz = pz - camZ;
  // forward = direction of heading (x = sin, z = cos in our world axes)
  const fwd = dx * Math.sin(h) + dz * Math.cos(h);
  const right = dx * Math.cos(h) - dz * Math.sin(h);
  if (fwd < 8) return null;
  const altDiff = paltM - camAlt;
  return {
    x: cx + (right / fwd) * focal,
    y: horizonY - (altDiff / fwd) * focal,
    depth: fwd,
    scale: focal / fwd,
  };
}

export function headingToTarget(fx, fz, tx, tz) {
  // Heading convention (matches projectToScreen's forward vector):
  // 0 = +z, 90 = +x (east), 180 = -z, 270 = -x.
  const dx = tx - fx, dz = tz - fz;
  const a = (Math.atan2(dx, dz) * 180) / Math.PI;
  return (a + 360) % 360;
}

export function bearingTo(x, z, tx, tz) {
  return headingToTarget(x, z, tx, tz);
}
