// Scorched Again — shared mutable game state
// All modules import G and access G.canvas, G.players, G.state etc.

// All tank artwork uses the same hull. Mass is in kg, strength is a kinetic
// threshold in J and density is a game multiplier. Keep HP and blast balance
// independent of these reference values during weapon migration.
export const TANK_PROFILE = Object.freeze({
  mass: 1000, strength: 8000, density: 1,
  width: 32, height: 18, directHitRadius: 12,
});

export const G = {
  canvas: null,
  ctx: null,
  state: 'MENU',
  devMode: new URLSearchParams(location.search).has('dev'),
  shotPlaybackRate: 4, // Simulated flight seconds per second of animation. Physics-engine weapons default to 4×; legacy weapons use frame-based timing and are unaffected.
  shotSpeedMult: 4,   // Launch speed multiplier (#843): 2×, 3×, 4×(Normal), 6×, 8×
  players: [],
  activeIdx: 0,
  round: 1,
  wind: 0,
  windMinKmh: 0,
  windMaxKmh: 30,
  gravity: 1,
  tanksPerPlayer: 3,
  killedThisRound: [],
  terrainProfile: 'hilly',
  aimInternal: 90,
  aimDir: 'R',
  particles: [],
  gameLoopId: null,
  labelShowTime: 0,
  shiftHeld: false,
  shiftReleaseTime: null,

  // ── Extended state variables ──
  balloonMaxWindKmh: 20,
  shotWrap: 'off',
  enableDebris: true,
  cloudDensity: 'light',
  postApocalypse: false,
  dropOrder: 'grouped',

  interestRate: 0.05,
  weaponPriceInflation: false,
  weaponPrices: {},
  roundPurchases: {},
  scoreMode: 'kills',
  rewardMode: 'fixed',      // 'fixed' | 'progressive-kills' | 'progressive-rounds'
  killReward: 1000,         // current reward per kill (updated dynamically)
  killCount: 0,             // total kills this battle (for progressive-kills)
  turnCycle: 1,
  turnsThisCycle: 0,
  livingAtCycleStart: 0,
  turnNum: 0,            // monotonically increasing turn counter within current round (#814)

  // ── Audio ──
  audioCtx: null,
  masterVolume: 1.0,  // default full volume (#492)

  // ── Battle name ──
  battleName: '',
  generatedBattleName: '',

  // ── Battle log ──
  battleLog: [],        // array of log entries
  battleOver: false,    // true after final round ends
  roundSnapshots: [],   // per-round player snapshots for export (#821)

  // ── Background ──
  bgType: 'stars',
  bgStars: [],
  bgClouds: [],
  staticBgClouds: [],  // large fixed clouds behind wind-driven clouds (cloudy sky only, #407)

  // ── Shield system ──
  // Per-player shield state lives on the player object (shieldStrength, activeShieldId).
  // These are initialised in startGame / startRound — not here in G.

  // ── Flying craft system ──
  balloons: [],
  floatingMessages: [],
  flyingCraftEnabled: true,
  nextCraftSpawnAt: 0,  // ms timestamp; craft won't spawn until after this time

  // ── FSC (Firing Solution Computer) state ──
  fscUsedThisTurn: false,
  fscPicking: false,
  fscWeaponId: null,
  teleporterPicking: false,

  // ── Targeting banner (shown during FSC/teleporter target pick) ──
  targetingBanner: null,  // null | { message, alpha, fading }

  // ── Active mines ──
  activeMines: [],

  // ── Active sweep animations ──
  activeSweeps: [],

  // ── Tracer trails — persistent shot paths from tracer rounds ──
  tracerTrails: [],

  // ── Tank death sequence state ──
  diedThisTurn: [],
  terrain_charred: null,

  // ── Active mud / napalm flows ──
  activeMud: null,
  activeNapalm: null,

  // ── Mushroom cloud state ──
  mushrooms: [],

  // ── Shockwave ring state ──
  shockwaves: [],

  // ── Fall damage state ──
  fallers: [],

  // ── Post-explosion fall state (#613) ──
  // Count of tanks currently falling after an explosion; fires done callback when 0.
  postExplosionFallCount: 0,
  postExplosionFallDone:  null,

  // ── Post Apocalypse bombing state ──
  bombsInFlight: [],

  // ── Parachute drop-in state ──
  droppers: [],

  // ── Surrender state ──
  surrenderPending: false,
  surrenderTimer: null,

  // ── Fuel movement state ──
  fuelMoving: false,
  fuelUsed: 0,
  fuelMax: 0,

  // ── Floating damage numbers ──
  floatingDamageNumbers: [],   // { x, y, amount, isSelf, age, maxAge }

  // ── Pause flag (set while any in-game overlay/dialog is open) ──
  paused: false,

  // ── Supply drop crates (from plane weapon drops) ──
  dropCrates: [],

  // ── Ordnance explosions queued by entities.js for game.js to process (#343) ──
  pendingOrdnanceHits: [],

  // ── Destroyed Tank Hulls (#369) ──
  destroyedHulls: [],

  // ── Landed supply crates (#369) ──
  supplyCrates: [],

  // ── Loot boxes dropped from dead tanks (#371) ──
  lootBoxes: [],

  // ── Fast-finish mode (#812) ──
  noHitRoundCount: 0,    // consecutive rounds with no tank HP damage
  fastFinish:      false, // true once fast-finish mode activates

  // ── Repair-kit / fuel turn-lock (#364, #365) ──
  tankLockedThisTurn: false,  // true after repair kit used — blocks TAB/SHIFT-TAB
  enforceTurnOrder:   false,  // true when Enforce Turn Order is enabled — also blocks TAB/SHIFT-TAB (#760)
  playingOrder:    'random',  // 'random' or 'fixed' — playing order per round (#769)
  roundPlayOrder:  [],        // player indices in play order for current round (#769)
  roundPlayIdx:    0,         // current position in roundPlayOrder (#769)
  fuelUsedThisTurn: 0,        // count of fuel cans used this turn (#365)

  // ── Per-player battle statistics (#382) ──
  // Array indexed by player id; each entry is a stat object initialized in startGame.
  battleStats: [],

  // ── Dev Mode tuning values (#523) ──
  // Only used when G.devMode is true. Exposed via the Tinker Tools tab in Advanced Settings.
  // All reset to defaults on page reload — no persistence intended.
  dev_taperWidth:       40,   // px taper on each side of a flat terrain pad (default matches TAPER_WIDTH)
  dev_padHalfWidth:     38,   // half-width of the flat pad carved at tank placement (default 38 → 76 px pad)
  dev_apocStrikes:      10,   // number of bombs in Post Apocalypse bombardment (default matches NUM_BOMBS)
  dev_randomHealth:     false, // when true, each tank starts with random HP 10–100 instead of 100
  dev_chuteTerminalV:   3.5,  // #525: opening drop-in terminal velocity (px/frame); default 3.5
  dev_chuteStdV:        3.0,  // #534: in-battle fall speed — chute-standard + chute-smart (px/frame)
  dev_chuteDeluxeV:     2.0,  // #534: in-battle fall speed — chute-deluxe + chute-smart-deluxe (px/frame)
  dev_chuteEmergV:      3.8,  // #534: in-battle fall speed — chute-emergency (px/frame)
  dev_slideHorizMove:   2,    // #589: px nudged horizontally per slide step on steep terrain
  dev_slideNudge:       2,    // #589: px lifted off surface before re-drop on steep terrain

  // ── Dev drag-and-drop tank repositioning (#596) ──
  // Set while the user is dragging a tank in Dev Mode.
  // { tank, offsetX, offsetY } or null when not dragging.
  devDrag: null,

  // ── Campaign state (#807, #808) ──
  // Array of completed campaign battles. Each entry:
  //   { num, battleName, results: [{ rank, name, colour, score, totalRewards, finalCash }] }
  campaign:           [],
  campaignActive:     false,
  campaignStartCash:  0,       // saved from startGame() for use in continueCampaign()
  campaignPackBudget: 0,       // saved from startGame() for use in continueCampaign()
};
