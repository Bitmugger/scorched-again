// Scorched Again — weapon descriptions, tips, and demo configuration
// Used by the Help panel and Shop info drawer.

import { damageLabel, radiusLabel } from './weapons.js';

const INFO = {
  'baby-missile': {
    narrative: "The humble workhorse of tank-to-tank diplomacy. Every commander starts with an unlimited supply of these. Don't be embarrassed to use them — a kill is a kill.",
    tips: ["Aim for a 45° angle for maximum range.", "In low-gravity environments this round travels much further — adjust your power down.", "Great for close-range harassment when you can't afford better."],
    demoAngle: 45,
  },
  'missile': {
    narrative: "The High Explosive Tank Round packs a proper warhead — larger blast radius and twice the punch of the basic round. The first upgrade most commanders reach for.",
    tips: ["Deals respectable splash damage to nearby targets.", "Only slightly more expensive than the basic round — always worth buying a few.", "Good all-rounder for mid-range engagements."],
    demoAngle: 45,
  },
  'nuke-sm': {
    narrative: "A compact nuclear warhead that carves a satisfying crater and sends a distinctive mushroom cloud skyward. Your enemies will notice.",
    tips: ["The blast radius is large enough to threaten tanks 50m away.", "Watch the mushroom cloud — it's your signal to reload.", "Often one-shots lightly shielded opponents."],
    demoAngle: 42,
  },
  'nuke': {
    narrative: "The workhorse of mass-destruction ordnance. Detonates with a wide killing radius that can reshape the battlefield in one shot.",
    tips: ["Can destroy terrain cover that enemies are hiding behind.", "Best fired at a moderate angle — you want it to come down steeply.", "One well-placed Nuke can end a defensive turtle strategy."],
    demoAngle: 50,
  },
  'nuke-xl': {
    narrative: "Armageddon detonates with a 220-metre radius — the largest blast radius of any single warhead. It was designed for one purpose only.",
    tips: ["Nothing within 100 metres of ground zero survives a direct hit.", "One of the most decisive single-shot weapons in the game — save it for when you need to erase everything.", "Even a near miss deals substantial damage."],
    demoAngle: 55,
  },
  'mirv-3-light': {
    narrative: "Climbs to altitude then splits into three independently-falling warheads. Covers a wide arc of the battlefield in a single shot.",
    tips: ["The split happens at the trajectory apex — aim for high angles to control where it fans out.", "Great for enemies hiding behind terrain you can't reach with a flat shot.", "Three separate explosions means triple chances of a hit."],
    demoAngle: 65,
  },
  'mirv-3-heavy': {
    narrative: "Three heavy re-entry vehicles, each hitting harder than a standard Missile. Dangerous against anything caught in its spread.",
    tips: ["Heavier warheads = deeper craters. Good for destabilising high-ground defenders.", "Pairs well with shields of your own — fire over their cover.", "One MIRV-3 Heavy can often finish off a weakened tank."],
    demoAngle: 65,
  },
  'mirv-5-light': {
    narrative: "Five warheads fan out from a single launch, blanketing an area with smaller but persistent explosions. Hard to dodge when aimed right.",
    tips: ["Wide spread makes it ideal for targeting groups of closely packed enemies.", "Fire at high angles to maximise the fan spread.", "Five chances to hit is five times the fun."],
    demoAngle: 65,
  },
  'mirv-5-heavy': {
    narrative: "Five heavy warheads. This is the kind of weapon that ends arguments. Clears a wide killing field with devastating force.",
    tips: ["Devastating against two or more enemies in the same area.", "High-angle shots create a wider landing footprint.", "Save it for when you have a clear shot and can afford to let it rip."],
    demoAngle: 65,
  },
  'napalm-s': {
    narrative: "Bursts on impact and spills burning liquid fire downhill across the terrain. Cheap, nasty, and surprisingly effective against tanks sitting in depressions.",
    tips: ["Aim above the target — the napalm flows toward the lowest point.", "Less effective on flat ground; best where terrain slopes toward your enemy.", "Useful for forcing tanks off high ground."],
    demoAngle: 48,
  },
  'napalm': {
    narrative: "A larger napalm payload that flows further and burns hotter. The napalm river will seek out anything that sits below the impact point.",
    tips: ["The fire flows like water — aim uphill from your target.", "Can torch multiple tanks if they're spread along a valley.", "Leaves the terrain scorched but passable."],
    demoAngle: 48,
  },
  'napalm-l': {
    narrative: "Heavy Napalm unleashes a torrent of burning material that flows a considerable distance. A valley full of enemies has nowhere to run.",
    tips: ["A well-aimed Heavy Napalm can flow through an entire valley, hitting everyone in it.", "High damage per pixel makes it one of the most cost-effective area weapons.", "Terrain slopes determine flow — learn the landscape before you fire."],
    demoAngle: 50,
  },
  'napalm-inferno': {
    narrative: "The Inferno is a catastrophic napalm strike that floods entire sections of the battlefield in burning liquid. Absolutely devastating when aimed at a depression.",
    tips: ["Point this at the lowest terrain point in your enemy cluster.", "The sheer volume of napalm makes precise aiming less critical.", "One Inferno can determine the outcome of a round."],
    demoAngle: 50,
  },
  'roller-s': {
    narrative: "The Pebble Roller lands and rolls downhill until it hits something or runs out of steam. Frustrating for enemies hiding just around a corner.",
    tips: ["Aim above your target and let the terrain do the work.", "Loses speed quickly — best for short-range rolling shots.", "Roll it into a depression and let it sit next to the enemy."],
    demoAngle: 35,
  },
  'roller-m': {
    narrative: "The Roller covers more ground before stopping, making it effective for reaching enemies tucked behind slopes or at the bottom of hills.",
    tips: ["A rolling weapon hugs the terrain — it goes where flat shots can't.", "The larger blast radius means you don't need a direct hit.", "Combo with a terrain weapon to build a ramp and control the roll path."],
    demoAngle: 38,
  },
  'roller-l': {
    narrative: "The Boulder crashes down, rolls hard, and delivers a bruising explosion wherever it comes to rest. Momentum keeps this round moving for a long time.",
    tips: ["Use steep downhill terrain to build speed — the faster it rolls, the further it travels.", "Excellent for clearing tanks out of valleys.", "The impact radius is large enough to damage nearby tanks."],
    demoAngle: 40,
  },
  'roller-xl': {
    narrative: "The Avalanche is a massive rolling projectile that barely slows down. It will travel across half the battlefield if the terrain cooperates.",
    tips: ["Aim from a high elevation for maximum roll distance.", "The Avalanche barely slows on gentle slopes — it can cross almost flat terrain.", "Absolutely devastating when it rolls through an occupied valley."],
    demoAngle: 42,
  },
  'spike-strip': {
    narrative: "Fires a 5-warhead MIRV — but instead of craters, each bomblet punches a narrow spike up from the terrain. Zero direct damage, but spikes are lethal chokepoints: napalm pools behind them, rollers deflect off them, and any tank dumb enough to drive into one will regret it.",
    tips: ["Seed spikes in a napalm user's downhill flow path — the spikes dam the fire and waste the shot.", "Plant spikes just uphill from your own position to deflect incoming rollers.", "A spike on top of a buried mine triggers the mine instantly."],
    demoAngle: 50,
  },
  'dirt-ball-s': {
    narrative: "Builds terrain rather than destroying it. Use Dirt Balls to construct cover for yourself or block enemies from moving.",
    tips: ["Fire at close range to build a wall between you and an aggressive enemy.", "Dump terrain into depressions to give yourself a better firing platform.", "No damage on impact — purely a terrain shaping tool."],
    demoAngle: 55,
  },
  'dirt-ball-l': {
    narrative: "The Heavy Dirt Ball raises a larger mound of terrain on impact. Build bigger fortifications or fill in those troublesome craters.",
    tips: ["Great for rebuilding after a Nuke levels your cover.", "Drop it in a pit near an enemy tank to raise them up and expose them.", "Combine with the small version for more precise earthworks."],
    demoAngle: 55,
  },
  'mud-bomb-s': {
    narrative: "Muddy Mirtle explodes into a river of heavy mud that flows across the battlefield. Mud flowing over a tank buries it slowly, dealing contact damage.",
    tips: ["Aim above the target and let the mud flow down onto it.", "More effective on sloped terrain where the mud can flow a distance.", "Cheap and surprisingly effective as a pressure weapon."],
    demoAngle: 50,
  },
  'mud-bomb-l': {
    narrative: "Muddy Mirtle Mark 2 releases a substantially larger mud flow. A well-aimed hit can bury an entire section of the battlefield.",
    tips: ["The mud volume is large enough to reach tanks far below the impact point.", "Can bury mines, which will then trigger when the terrain is later disturbed.", "Combined with high terrain, this can completely cover an enemy position."],
    demoAngle: 50,
  },
  'digger-1': {
    narrative: "The Digger Mark 1 hits the terrain and blasts a clean crater through it, exposing anything buried below. It's a dud if it hits a tank directly — purely a terrain tool.",
    tips: ["Aim at the ground beside a tank to collapse their footing.", "Useful for undermining fortified high-ground positions.", "Harmless on direct tank contact — aim at terrain, not the tank itself."],
    demoAngle: 43,
  },
  'digger-2': {
    narrative: "The Digger Mark 2 carves a larger crater, capable of reshaping significant sections of terrain in a single shot.",
    tips: ["A well-placed Digger 2 can drop a tank that was sitting on a ridge.", "Use to clear terrain obstructions before firing a precision weapon.", "Pairs well with any weapon that benefits from exposed, flat lines of fire."],
    demoAngle: 43,
  },
  'digger-3': {
    narrative: "The Digger Mark 3 removes a massive section of terrain in one catastrophic detonation. Few defensive positions survive this.",
    tips: ["The largest blast radius of any terrain-removal weapon.", "Fire near entrenched tanks to remove their cover and expose them to follow-up shots.", "Can dramatically change the battlefield topology in one shot."],
    demoAngle: 45,
  },
  'bounce-round': {
    narrative: "Bounces off terrain rather than detonating on impact, allowing it to reach enemies tucked behind walls and in valleys inaccessible to direct fire.",
    tips: ["Takes practice to judge the bounce angle — start by aiming at steep slopes.", "One well-judged bounce can deliver an explosion behind a fortified position.", "In Bounce Edge mode the round also ricochets off screen edges."],
    demoAngle: 30,
  },
  'betty-s': {
    narrative: "The Bouncing Betty skips across the battlefield before detonating, potentially hitting the same tank multiple times if it's unlucky enough to be in the bounce path.",
    tips: ["Each bounce is another chance to deal damage.", "Best against targets in depressions where there's nowhere to run.", "Relatively cheap for a multi-hit weapon."],
    demoAngle: 35,
  },
  'betty-l': {
    narrative: "The Heavy Betty hits harder on each bounce and maintains momentum for longer. A single Heavy Betty can bounce its way across half the map.",
    tips: ["More damage per bounce means fewer bounces needed to finish the job.", "Great for forcing heavy-shielded enemies to burn through their protection.", "Pairs well with shields of your own — fire without fear of the blowback."],
    demoAngle: 35,
  },
  'betty-chain': {
    narrative: "The Chain Betty bounces more than the standard model, creating a chain of detonations that can punish any tank unlucky enough to be in its path.",
    tips: ["More bounces means more coverage — aim for open terrain next to enemies.", "The bounce pattern is semi-random, so a wide area gets hit.", "Excellent for enemies bunched close together."],
    demoAngle: 35,
  },
  'betty-super': {
    narrative: "The Super Betty is the ultimate bouncing weapon — maximum bounces, maximum damage per hit. When this thing starts jumping, everyone on the battlefield worries.",
    tips: ["Treat it like a tactical area-denial weapon rather than a precision shot.", "The more bounces it gets, the more damage it deals in total.", "Best value when aimed into a group of two or more enemies."],
    demoAngle: 35,
  },
  'sweeper-s': {
    narrative: "Fires a sweeping arc that detonates any mine within range on impact. Clear a safe path before advancing a tank across mined terrain.",
    tips: ["Use before moving a tank through terrain you suspect is mined.", "The sweep radius is small — fire directly at the mine area.", "Cheap and essential when enemies favour Mine Field strategies."],
    demoAngle: 45,
  },
  'sweeper-l': {
    narrative: "The Heavy Mine Sweeper clears a larger radius, making it practical to clear a wide area in a single shot.",
    tips: ["Covers twice the radius of the standard sweeper — one shot can clear a heavily mined zone.", "If you're not sure exactly where the mines are, the larger radius gives you more margin.", "Consider buying one before entering a later round against an enemy who favours mines."],
    demoAngle: 45,
  },
  'minefield-3-light': {
    narrative: "Disperses three light proximity mines around the impact zone. Any tank that moves into range will trigger a detonation.",
    tips: ["Lay mines in a bottleneck where enemies must pass.", "Mines persist across turns — set them early and let them work for you.", "Light mines are cheaper; use them to mine wide areas."],
    demoAngle: 55,
  },
  'minefield-3-heavy': {
    narrative: "Three heavy mines, each capable of one-shotting a lightly armoured tank. A well-placed heavy minefield is a serious deterrent.",
    tips: ["Heavy mines are powerful enough to threaten even shielded tanks.", "Place near high-value targets or chokepoints.", "The lifespan is short — lay them when you expect enemy movement soon."],
    demoAngle: 55,
  },
  'minefield-5-light': {
    narrative: "Five light mines spread across a wider arc. This covers more ground than the smaller version, making it harder for enemies to find a safe path.",
    tips: ["Wider spread = more coverage = more paranoid enemies.", "Combine with a few heavy mines to create a mixed minefield.", "The best defence is a minefield between you and everyone else."],
    demoAngle: 55,
  },
  'minefield-5-heavy': {
    narrative: "Five heavy mines. The most comprehensive minefield available. Once this is down, the entire approach is compromised.",
    tips: ["The wide spread with heavy mines makes this exceptionally threatening.", "Best laid at the start of a round before enemies can establish positions.", "If you can afford this, it usually pays for itself."],
    demoAngle: 55,
  },
  // ── Equipment ──────────────────────────────────────────────────────────────
  'chute-standard': {
    narrative: "A standard parachute automatically deploys on every drop-in and during significant falls. Reduces impact damage substantially.",
    tips: ["Essential if you're playing in high-gravity environments.", "Always buy at least one parachute — the fall damage reduction can keep you alive.", "Stacks with other defensive items."],
  },
  'chute-deluxe': {
    narrative: "The Parachute Mark 2 eliminates all fall damage on every drop and fall. Never lose Health to a stumble again.",
    tips: ["Complete immunity to fall damage — worth the price in mountainous terrain.", "Frees you to take riskier terrain positions without fear of self-damage.", "Best value in heavy-gravity or mountainous settings."],
  },
  'chute-emergency': {
    narrative: "Only deploys if the fall would otherwise be lethal. Saves you from killing yourself but won't help with minor falls.",
    tips: ["The cheapest full-fall protection — a safety net for catastrophic drops only.", "Good value if you're mostly safe but want insurance against accidents.", "Doesn't help with repeated minor fall damage over time."],
  },
  'chute-smart': {
    narrative: "Deploys when Health drops below 10%. Protects you when you can least afford to lose more Health from a fall.",
    tips: ["Excellent when you're already damaged — prevents the final insult of fall damage killing you.", "Pairs well with repair kits for a resilient defensive build.", "Automatically triggers when you're most vulnerable."],
  },
  'chute-smart-deluxe': {
    narrative: "The Smart Parachute Mark 2 deploys when Health is below 5% and eliminates all fall damage. The last line of defence for a nearly-destroyed tank.",
    tips: ["Saves you in genuinely desperate situations.", "Combine with a Super Repair Kit for a remarkable comeback strategy.", "Very situation-specific, but can be a game-changer at the right moment."],
  },
  'fuel': {
    narrative: "A Fuel Can lets you drive your tank across the terrain before firing. Reposition to a better firing angle, dodge incoming fire, or seize the high ground.",
    tips: ["Move before firing to get a clear line of sight.", "Uphill movement costs more fuel — plan your route.", "Can be used to escape a surrounded position or close range on a distant enemy."],
  },
  'shield': {
    narrative: "The Shield Mark 1 wraps your tank in a bright yellow defensive ring. It absorbs a direct hit completely and proportionally reduces splash damage. Strength fades with each hit — watch the percentage.",
    tips: [
      "On a direct hit the shield absorbs all damage and loses 20 strength points.",
      "On splash, the shield reduces damage proportionally — 60% strength means you take 40% of normal damage.",
      "Use a Recharge Battery to top it back up before it runs out.",
    ],
  },
  'shield-2': {
    narrative: "The Shield Mark 2 improves on the original — same protection but each hit costs less strength. A well-maintained Mark 2 lasts significantly longer under sustained fire.",
    tips: [
      "Only 15 strength lost per direct hit versus 20 for Mark 1.",
      "Splash damage costs only 30% of would-be tank damage (vs 50% for Mark 1).",
      "The extra durability is worth the premium in longer battles.",
    ],
  },
  'one-hit-wonder': {
    narrative: "The One Hit Wonder is a cheap, single-use shield — it absorbs one direct hit or one splash event completely, then vanishes. The red ring tells you it's ready; it disappears the moment it activates.",
    tips: [
      "Great insurance against a precision shot from a Marksman.",
      "Absorbs the first hit regardless of damage — even Armageddon.",
      "Buy several and use one per round for cheap consistent protection.",
    ],
  },
  'alien-shield': {
    narrative: "The Alien Shield doesn't block incoming fire — it gets out of the way. When a projectile enters its trigger zone on a low angle, it teleports your tank 50–100 metres left or right. The shield dims with each teleport.",
    tips: [
      "Trigger zone is within 50 metres on angles between ±45° — steep arcs won't trigger it.",
      "Each teleport costs 34 shield strength — good for 2-3 saves.",
      "Your new landing spot is on the terrain surface — watch for cliff edges.",
    ],
  },
  'alien-shield-2': {
    narrative: "The Alien Shield Mark 2 teleports farther (75–150 metres) and costs less strength per use. Its narrower trigger angle (±30°) means it's more selective but each activation is more decisive.",
    tips: [
      "Only 25 strength per teleport — good for 4 saves at full strength.",
      "Teleports up to 150 metres — can completely change your tactical position.",
      "The narrower trigger angle makes it less reactive to steep shots, so pair with terrain awareness.",
    ],
  },
  'battery': {
    narrative: "The Recharge Battery restores 25 shield strength points. Use it when your shield has taken a few hits but you want to extend its useful life.",
    tips: [
      "More cost-effective than a new shield if you've only lost 20–30 strength.",
      "Stack a few in your inventory for extended defensive campaigns.",
      "Works on all shield types — Mark 1, Mark 2, One Hit Wonder (if somehow partially intact), and Alien Shields.",
    ],
  },
  'repair-kit': {
    narrative: "Restores 5 Health directly to your tank. A small but cheap way to stay healthy when you've taken a grazing hit.",
    tips: ["Cheap enough to buy several per round.", "Best used proactively — repair before you're critically low.", "Combines well with shields to maintain both defences."],
  },
  'repair-kit-super': {
    narrative: "The Super Repair Kit restores full Health — a complete emergency rebuild for a heavily damaged tank. Expensive but potentially match-saving.",
    tips: ["Save this for a truly desperate situation — it's too expensive to use casually.", "If you can survive to the next buy phase, the Super Repair Kit can bring you back from the brink.", "Consider buying this when you have more cash than weapons worth purchasing."],
  },
  'fsc-spotter': {
    narrative: "The Ballistic Computer uses imprecise triangulation data to calculate a firing solution. It's better than pure guesswork, but the solution still has significant error.",
    tips: ["Gives you a rough angle/power setting — a starting point, not a guarantee.", "Useful when you have no idea of the range or elevation.", "Upgrade to Mark 2 or 3 for dramatically improved accuracy."],
  },
  'fsc-ballistic': {
    narrative: "The Ballistic Computer Mark 2 provides a substantially more accurate firing solution, with refined wind and position data.",
    tips: ["Mark 2 gives you a much tighter firing solution — usually within one or two corrections.", "Worth the upgrade over Mark 1 when cash allows.", "Best when combined with a steady hand to fine-tune the solution."],
  },
  'fsc-firecontrol': {
    narrative: "The Mark 3 Fire Control System provides near-perfect firing solutions with minimal wind and position error. Click a target and trust the computer.",
    tips: ["The Mark 3 is as close to auto-aim as this game gets.", "Still requires you to click the target accurately.", "Absolutely devastating in the hands of a patient commander."],
  },
  'self-destruct': {
    narrative: "When all hope is lost, go out on your own terms. Self-Destruct destroys your tank without awarding the enemy a kill or points. Free and always available.",
    tips: ["Use when you're about to be destroyed anyway — deny the enemy the kill reward and score.", "In Money scoring mode, self-destructing saves you from your opponent gaining cash.", "No explosion radius — only your own tank is affected."],
  },
  'gopher-1': {
    narrative: "The Gopher Hole silently carves a narrow tunnel into terrain at the angle of impact. No explosion, no damage — just a clean passage that collapses the ground above it.",
    tips: ["Aim at the base of a hill to collapse it and expose tanks on top.", "Steep angles dig vertically; shallow angles cut diagonal passages.", "Safe to fire near your own tanks — it does zero damage."],
    demoAngle: 43,
  },
  'gopher-2': {
    narrative: "Gopher Hole Mark 2 bores a wider, deeper tunnel than the Mark 1, reshaping more terrain in a single pass.",
    tips: ["Wider tunnel means more surface collapse over the carved area.", "Great for cutting paths through ridgelines.", "Combine with follow-up shots — the tunnel creates new angles of attack."],
    demoAngle: 43,
  },
  'gopher-3': {
    narrative: "The Mark 3 Gopher Hole carves the deepest and widest tunnel available. Reshape entire terrain sections without a single explosion.",
    tips: ["Use on steep terrain to carve a passage tanks can drop through.", "Silent — no explosion means no warning to the enemy.", "Save it for critical terrain control — biggest tunnel in the game."],
    demoAngle: 45,
  },
  'dirty-dan-1': {
    narrative: "Dirty Dan explodes like a normal shell, then scatters live dirt bombs that fly outward and pile terrain wherever they land. Messy, unpredictable, and surprisingly effective.",
    tips: ["Fire near a tank to pile terrain on top of it.", "Dirt bombs cluster near the impact — aim close to your target.", "Terrain raised by the dirt bombs can bury mines, block shots, and change tank footing."],
    demoAngle: 45,
  },
  'dirty-dan-2': {
    narrative: "More bombs, bigger fills. Dirty Dan Mark 2 throws 15 dirt bombs, raising terrain in a wider area around the impact point.",
    tips: ["The larger fill radius means each bomb raises more terrain — great for entombing entrenched tanks.", "Aim at the terrain beside a tank rather than directly at it.", "Chain with another Dirty Dan for maximum terrain chaos."],
    demoAngle: 45,
  },
  'dirty-dan-3': {
    narrative: "Twenty dirt bombs, maximum fill radius. Dirty Dan Mark 3 can completely reshape a section of the battlefield in one shot.",
    tips: ["The sheer number of bombs means significant terrain growth in all directions.", "Best used to rapidly fortify your own position or bury an enemy.", "One well-aimed shot can deny a whole area of the map."],
    demoAngle: 45,
  },
  'dirty-dan-carpet-1': {
    narrative: "Three Dirty Dan warheads split at apex and fall across a wide area, each scattering its own dirt bomb payload. Covers the battlefield in raised terrain.",
    tips: ["Like a MIRV, the spread is wide — great for raising terrain across a broad zone.", "Each sub-bomb lands and fills independently.", "Devastating against tanks spread across the terrain."],
    demoAngle: 65,
  },
  'dirty-dan-carpet-2': {
    narrative: "Five Dirty Dan warheads, maximum area coverage. The Carpet Bomb Mark 2 turns a wide stretch of battlefield into an unrecognisable mud-heap.",
    tips: ["Five payload sites means the terrain changes are extensive and chaotic.", "Useful for disrupting an entire defensive line in one shot.", "Very expensive but the terrain control it provides can be match-winning."],
    demoAngle: 65,
  },
  'tracer': {
    narrative: "Fire a harmless ranging shot to see the actual flight path before committing a real weapon. The cyan trail persists on screen for 5 seconds so you can dial in your angle and power.",
    tips: ["Fire at the same angle and power as your intended shot — the trail shows exactly where it will land.", "Cheap enough to use multiple times before committing to an expensive weapon.", "If the shot passes through an enemy tank, the Battle Log records it as a direct hit."],
    demoAngle: 45,
  },
};

// Return info object for a weapon ID, or null.
// Returns { narrative, tips, demoAngle } — narrative is the long description
// shown in the info panel; tips is an array of strings; demoAngle is optional.
export function getInfo(weaponId) {
  const entry = INFO[weaponId];
  if (!entry) return null;
  return { narrative: entry.narrative, tips: entry.tips, demoAngle: entry.demoAngle };
}

// Stat summary for the info panel: returns array of { label, value } pairs.
export function getStatSummary(weapon) {
  if (!weapon) return [];
  const stats = [];

  if (weapon.cost > 0) {
    stats.push({ label: 'Cost', value: '$' + weapon.cost });
  } else if (weapon.unlimited) {
    stats.push({ label: 'Cost', value: 'Free' });
  }

  if (weapon.damage) {
    stats.push({ label: 'Damage', value: damageLabel(weapon) });
  } else if (weapon.mineDamage) {
    // Mine damage uses same scale but via a synthetic object
    stats.push({ label: 'Mine Damage', value: damageLabel({ damage: weapon.mineDamage }) });
  }

  if (weapon.radius) {
    stats.push({ label: 'Blast Radius', value: radiusLabel(weapon) });
  } else if (weapon.mineRadius) {
    // Mine radius: use same qualitative scale (#367)
    stats.push({ label: 'Mine Radius', value: radiusLabel({ mineRadius: weapon.mineRadius }) });
  } else if (weapon.sweepRadius) {
    stats.push({ label: 'Sweep Radius', value: radiusLabel({ radius: weapon.sweepRadius }) });
  }

  if (weapon.warheads) {
    stats.push({ label: 'Warheads', value: weapon.warheads });
  }

  if (weapon.mineCount) {
    stats.push({ label: 'Mine Count', value: weapon.mineCount });
  }

  if (weapon.mineLifespan) {
    stats.push({ label: 'Lifespan', value: weapon.mineLifespan + ' rounds' });
  }

  if (weapon.shieldStrength) {
    stats.push({ label: 'Shield Strength', value: weapon.shieldStrength + '%' });
  }
  if (weapon.alienShield) {
    stats.push({ label: 'Trigger Radius', value: weapon.alienTriggerRadius + ' m' });
    stats.push({ label: 'Teleport Range', value: weapon.alienTeleportMin + '–' + weapon.alienTeleportMax + ' m' });
    stats.push({ label: 'Cost per Teleport', value: weapon.alienStrengthCost + '%' });
  }

  if (weapon.repairHp) {
    stats.push({ label: 'Repairs', value: '+' + weapon.repairHp + ' Health' });
  }

  if (weapon.recharge) {
    stats.push({ label: 'Recharges', value: '+' + weapon.recharge + '% strength' });
  }

  if (weapon.moves) {
    const m = Math.round(weapon.moves / 60 * 1000); // px→m approx
    stats.push({ label: 'Movement', value: '~' + weapon.moves + ' units' });
  }

  if (weapon.chuteReduction != null) {
    stats.push({ label: 'Fall Protection', value: Math.round(weapon.chuteReduction * 100) + '%' });
  }

  if (weapon.fsc && weapon.fscNoise) {
    const acc = weapon.fscNoise.pos;
    const tier = acc <= 10 ? 'Excellent' : acc <= 30 ? 'Good' : 'Rough';
    stats.push({ label: 'Accuracy', value: tier });
  }

  if (weapon.napalmVolume) {
    const tier = weapon.napalmVolume >= 5000 ? 'Massive' : weapon.napalmVolume >= 2000 ? 'Heavy' : weapon.napalmVolume >= 1000 ? 'Medium' : 'Light';
    stats.push({ label: 'Flow Volume', value: tier });
  }

  if (weapon.spike) {
    stats.push({ label: 'Spike Height', value: (weapon.spikeHeight || 16) + ' units' });
  }

  // ── Effect category (#509) ────────────────────────────────────────────
  // Derived from weapon properties — reflects the primary battlefield effect.
  {
    let effect;
    if (weapon.spike) {
      effect = 'Adds Terrain';
    } else if (weapon.mudFlow) {
      effect = 'Adds Terrain';
    } else if (weapon.napalmVolume) {
      effect = 'Burns';
    } else if (weapon.roller) {
      effect = 'Blast';                        // rolls then explodes
    } else if (weapon.mineField) {
      effect = 'Special';                      // proximity mine
    } else if (weapon.utility) {
      effect = 'Special';
    } else if (weapon.tracer) {
      effect = 'Special';
    } else if (weapon.fsc) {
      effect = 'Blast';                        // FSC fires a warhead
    } else if (weapon.damage || weapon.radius) {
      effect = 'Blast';
    } else {
      effect = 'Special';
    }
    stats.push({ label: 'Effect', value: effect });
  }

  return stats;
}

// Whether this weapon type warrants a mini-battlefield demo.
export function hasDemoAnimation(weapon) {
  if (!weapon) return false;
  // Utility/passive items: no demo
  if (weapon.utility) return false;
  // Tracer has no visible impact effect to demo
  if (weapon.tracer) return false;
  // All fired weapons now have a demo (fill/mudFlow show post-impact animation)
  return true;
}
