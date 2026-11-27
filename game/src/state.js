// EMBERLINE — state.js — the campaign state: sortie, fires, evacuees, fuel, score.
// One sortie of the graded wildfire campaign over Emberline Valley: three fire
// lines escalate with the wind, two evacuation zones wait, three structures
// count down, and every drop / evacuation / divert decision costs fuel, water
// or passenger capacity. All numbers here are the single source of truth the
// HUD, the debrief and the screenshots read from.
export const EMBERLINE_VERSION = 'v9-emberline-1.0';
export const MAP_SIZE = 3600; // metres, world is MAP_SIZE x MAP_SIZE centred on 0
export const WATER_CAPACITY_GAL = 3000;
export const PAX_CAPACITY = 12;
export const PAX_WATER_COST_GAL = 250; // each passenger aboard displaces this much water
export const BINGO_FUEL_PCT = 25;
export const SCOOP_MAX_ALT_M = 20; // above lake surface
export const SCOOP_MIN_KT = 80;
export const SCOOP_MAX_KT = 140;
export const ROTATE_KT = 85;
export const MAX_SPEED_KT = 195;

export const LOADOUTS = {
  water: { name: 'WATER', dropPower: 55, radiusM: 260, cooldownS: 6, blurb: 'Wide drop, fast turnaround' },
  retardant: { name: 'RETARDANT', dropPower: 72, radiusM: 170, cooldownS: 14, blurb: 'Narrow line that holds — slow reload' },
  mixed: { name: 'MIXED', dropPower: 60, radiusM: 210, cooldownS: 9, blurb: 'Half water, half retardant' },
};

export const WIND_START = { fromDeg: 240, kt: 18 };
export const WIND_SHIFT = { fromDeg: 295, kt: 26, atSimS: 95 }; // mid-sortie shift forces re-planning

export const STRUCTURES = [
  { id: 'town', name: 'Emberline Town', x: 1120, z: 520, countdownS: 720, saved: false, lost: false },
  { id: 'hospital', name: 'Valley General Hospital', x: 520, z: 1220, countdownS: 570, saved: false, lost: false },
  { id: 'lookout', name: 'Ridge Lookout Tower', x: 1520, z: -220, countdownS: 405, saved: false, lost: false },
];

export const FIRE_LINES = [
  { id: 'ridge', name: 'RIDGE LINE', x: 720, z: -620, intensity: 78, acres: 340, threatens: 'lookout' },
  { id: 'town-edge', name: 'TOWN EDGE', x: 920, z: 300, intensity: 88, acres: 510, threatens: 'town' },
  { id: 'hospital-flank', name: 'HOSPITAL FLANK', x: 320, z: 1020, intensity: 64, acres: 260, threatens: 'hospital' },
];

export const EVAC_ZONES = [
  { id: 'pine-hollow', name: 'PINE HOLLOW', x: -220, z: 1320, waiting: 8, boarded: 0, stripHeadingDeg: 90 },
  { id: 'ridge-cabins', name: 'RIDGE CABINS', x: 1420, z: -1120, waiting: 6, boarded: 0, stripHeadingDeg: 180 },
];

export const LAKE = { name: 'Bluebird Lake', x: -620, z: -720, rx: 430, rz: 310 };
export const BASE = { name: 'Tanker Base 7', x: -1420, z: 920, runwayHeadingDeg: 90, runwayLenM: 620 };

export function newCampaignState(loadoutId = 'water') {
  return {
    phase: 'title', // title | briefing | flying | debrief | crashed
    loadoutId,
    simTimeS: 0,
    score: 0,
    drops: 0,
    waterDroppedGal: 0,
    evacueesSaved: 0,
    acresSaved: 0,
    structuresSaved: 0,
    scoopFails: 0,
    windShifted: false,
    wind: { ...WIND_START },
    fires: FIRE_LINES.map((f) => ({ ...f })),
    structures: STRUCTURES.map((s) => ({ ...s })),
    evacZones: EVAC_ZONES.map((z) => ({ ...z })),
    events: [], // {t, text, kind}
    momentLine: '',
    momentUntilS: 0,
    radioLine: 'DISPATCH: "Emberline 7, three lines running — Town Edge first, it is walking toward the town."',
    radioUntilS: 0,
  };
}

export function newAircraftState() {
  return {
    x: BASE.x, z: BASE.z, altM: 0, headingDeg: BASE.runwayHeadingDeg,
    speedKt: 0, bankDeg: 0, pitchDeg: 0, throttle: 0,
    fuelPct: 100, waterGal: 0, pax: 0, // tank starts EMPTY — the sortie scoops its own water
    onGround: true, stopped: true, airborne: false,
    dropCooldownS: 0, scoopState: 'idle', // idle | filling | failed-high | failed-fast
    boardingS: 0, turnaroundS: 0, crashed: false,
  };
}

export function waterCapacityFor(pax) {
  return WATER_CAPACITY_GAL - pax * PAX_WATER_COST_GAL;
}

export function fireContainedPct(campaign) {
  // Share of the worst case prevented: every line at 100 is the valley lost.
  const max = campaign.fires.length * 100;
  const now = campaign.fires.reduce((a, f) => a + f.intensity, 0);
  return Math.max(0, Math.min(100, Math.round(((max - now) / max) * 100)));
}

export function computeScore(c) {
  return Math.round(
    500 + c.acresSaved * 1.5 + c.evacueesSaved * 120 + c.structuresSaved * 250 + c.waterDroppedGal * 0.08,
  );
}

export function formatClock(totalS) {
  const s = Math.max(0, Math.floor(totalS));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function formatCountdown(s) {
  if (s <= 0) return '00:00';
  return formatClock(s);
}
