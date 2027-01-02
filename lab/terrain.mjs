// Ordered vertices in metres. Repeated x coordinates describe vertical faces.
// Half-cosine slopes meet horizontally at the peaks and valley floors.
// The lower middle crest gives a fast Roller a run-up into the broad basin.
function peaks() {
  const points = [[0,345], [75,345], [170,125], [265,320], [430,90],
    [520,155], [630,130], [800,475], [915,90], [1000,110]]
  const vertices = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const [x0,y0] = points[i-1]
    const [x1,y1] = points[i]
    const steps = Math.ceil((x1-x0)/5)
    for (let j = 1; j <= steps; j++) {
      const t = j/steps
      vertices.push([x0 + (x1-x0)*t, y0 + (y1-y0)*(1-Math.cos(Math.PI*t))/2])
    }
  }
  return vertices
}

// Identical approaches for paired Roller runs. The curved ramp rises
// 12 m over 25 m, then drops away from a sharp lip at the basin centre.
function deepValley(ramp = false) {
  return Array.from({ length: 201 }, (_, i) => {
    const x = i * 5
    const u = (x - 500) / 500
    const floor = 60 + 160 * (u**2 + u**4)
    if (!ramp || x < 475 || x > 520) return [x, floor]
    const rise = x <= 500 ? ((x - 475) / 25)**2 : ((520 - x) / 20)**2
    return [x, floor + 12 * rise]
  })
}

const profiles = {
  Peaks: peaks(),
  Flat: [[0,60],[1000,60]],
  Uphill: [[0,60],[1000,360]],
  Downhill: [[0,360],[1000,60]],
  Valley: [[0,310],[500,60],[1000,310]],
  'Deep Valley': deepValley(),
  'Valley Jump': deepValley(true),
  Crest: [[0,60],[400,260],[475,285],[525,285],[600,260],[1000,60]],
  Cliff: [[0,310],[500,310],[500,60],[1000,60]],
  Wall: [[0,60],[500,60],[500,380],[550,380],[550,60],[1000,60]],
  Steps: [[0,60], ...Array.from({length: 6}, (_, i) =>
    [[200+i*100,60+i*40],[200+i*100,100+i*40]]).flat(), [1000,300]],
}
export const presets = ['Rolling', ...Object.keys(profiles), 'Rough']

export function terrain(name, seed) {
  if (profiles[name]) return profiles[name].map(([x,y]) => ({x,y}))
  const rough = name === 'Rough'
  const count = rough ? 200 : 50
  return Array.from({ length: count + 1 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const x = i * 1000 / count
    const y = rough ? 80 + seed / 2 ** 27
      : x < 200 ? 60 : 60 + 75 * Math.sin((x - 180) / 180) ** 2 + seed / 2 ** 29
    return { x, y }
  })
}

export function elevation(ground, x) {
  let height = -Infinity
  for (let i = 1; i < ground.length; i++) {
    const a = ground[i-1], b = ground[i]
    if (a.x > x) break
    if (b.x < x) continue
    const y = a.x === b.x ? Math.max(a.y,b.y) : a.y + (b.y-a.y)*(x-a.x)/(b.x-a.x)
    height = Math.max(height, y)
  }
  return height
}

// Positive elevations point up. Sample the original profile without changing it.
export function sampleSlope(ground, x, offset) {
  if (!Number.isFinite(offset) || offset <= 0) throw new RangeError('Invalid sample offset')
  const leftX = Math.max(ground[0].x, x - offset)
  const rightX = Math.min(ground.at(-1).x, x + offset)
  if (rightX <= leftX) return null
  const left = { x: leftX, y: elevation(ground, leftX) }
  const right = { x: rightX, y: elevation(ground, rightX) }
  const slope = (right.y - left.y) / (right.x - left.x)
  return { left, right, slope, angle: Math.atan(slope) }
}
