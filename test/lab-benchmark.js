// Run with node test/lab-benchmark.js after the Playwright setup in test/README.md.
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const { chromium } = require('playwright')

// Playwright runs this function in a blank page. Only the lab modules load.
async function benchmark({ count, seed, schedules }) {
  const { conditions, edgesOf, launchState, predict } = await import('/lab/trajectory.mjs')
  const { rounds, testFlight } = await import('/lab/rounds.mjs')
  const { frameAt, playback } = await import('/lab/playback.mjs')
  const { terrain } = await import('/lab/terrain.mjs')
  const { drawBackground, drawCannon, drawProjectile } = await import('/lab/range.mjs')

  // Restart the generator so larger batches include every smaller batch.
  let value = seed
  function random() {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0
    return value / 2**32
  }
  const ground = terrain('Rolling', seed)
  const configs = Array.from({ length:count }, () => ({
    ...rounds.HEAT, round:'HEAT', x:70, y:85, speed:70+25*random(), angle:25+30*random(),
    spin:0, gravity:9.81, wind:5, airDensity:1.225, targetMode:'Off', offset:20, terrain:'Rolling', seed,
  }))
  function check(ok, i, detail) {
    if (!ok) throw Error(`Seed ${seed}, shot ${i+1} of ${count}, ${innerWidth}×${innerHeight}, ${detail}`)
  }
  const now = performance.now.bind(performance)
  const median = times => times.sort((a,b) => a-b)[Math.floor(times.length/2)]
  const fields = ['time', 'x', 'y', 'vx', 'vy']
  const sameState = (a,b) => fields.every(key => a[key] === b[key])

  // Measure the same four seconds at full load, then continue to impact for validation.
  const ticks = 4 * 120
  const sim = [], capture = []
  let reports
  for (let run = 0; run <= 5; run++) {
    const flights = configs.map(c => testFlight(launchState(c), conditions(c), ground, edgesOf(ground)))
    const start = now()
    for (let tick = 0; tick < ticks; tick++) {
      for (const advance of flights) advance(1/120)
    }
    const elapsed = now() - start
    const before = now()
    reports = configs.map(c => predict(c, ground))
    const recorded = now() - before
    if (run) {
      sim.push(elapsed / ticks)
      capture.push(recorded)
    }
    reports.forEach((report,i) => {
      check(report.outcome.result === 'Impact' && report.outcome.time > 4, i, 'expected impact after 4 s')
      check(sameState(flights[i](0).state, report.paths.primary[ticks]), i, 'state differs at 4 s')
      check(sameState(flights[i](60).state, report.paths.primary.at(-1)), i, 'impact differs from prediction')
    })
  }

  // Advance all unfinished shots together. Check event order and final samples, including skipped ticks.
  const reference = reports.map(report => ({
    events:JSON.stringify(report.events), time:report.outcome.time, last:{ ...report.paths.primary.at(-1) },
  }))
  const duration = Math.max(...reference.map(r => r.time))
  for (const [hz, rate] of schedules) {
    const label = `${hz} Hz, ${rate === 'switch' ? '1× to 8×' : rate+'×'}`
    const players = reports.map(report => playback(report))
    const seen = reports.map(() => [])
    let remaining = count, elapsed = 0
    for (let frame = 0; elapsed < duration && remaining; frame++) {
      const speed = rate === 'switch' ? (frame < 2*hz ? 1 : 8) : rate
      elapsed += speed/hz
      for (const [i, advance] of players.entries()) {
        if (!advance) continue
        const result = advance(speed/hz)
        const expected = reference[i]
        check(result.frame.time === Math.min(elapsed, expected.time) && result.done === (elapsed >= expected.time),
          i, `${label} playback clock differs at frame ${frame}`)
        seen[i].push(...result.events)
        if (!result.done) continue
        const last = result.frame.trail.at(-1)
        check(sameState(last, expected.last) && last.energy === expected.last.energy,
          i, label + ' final sample differs')
        check(JSON.stringify(seen[i]) === expected.events, i, label + ' events differ')
        players[i] = null
        remaining--
      }
    }
    check(remaining === 0, players.findIndex(Boolean), label + ' playback timed out')
  }

  // Time frame preparation and rasterisation separately. Every trail is visible.
  const canvas = document.querySelector('canvas')
  canvas.width = innerWidth
  canvas.height = innerHeight
  const ctx = canvas.getContext('2d', { willReadFrequently:true })
  ctx.setTransform(innerWidth/1000, 0, 0, innerHeight/600, 0, 0)
  const prepare = [], draw = []
  // Batch small samples to keep preparation time above the browser clock resolution.
  const repeats = Math.ceil(40/count)
  for (let frame = -4; frame <= 41; frame++) {
    const time = Math.max(1, frame) * 4/41
    const start = now()
    let views
    for (let n = 0; n < repeats; n++) views = reports.map(report => frameAt(report, time))
    const ready = now()
    drawBackground(ctx, ground)
    drawCannon(ctx, views[0].origin, configs[0].angle)
    for (const view of views) drawProjectile(ctx, view, true)
    ctx.getImageData(0, 0, 1, 1) // Flush deferred Canvas work before stopping the timer.
    const end = now()
    if (frame > 0) {
      prepare.push((ready - start) / repeats)
      draw.push(end - ready)
    }
  }
  const ms = times => +median(times).toFixed(3)
  return {
    timing: { size:`${innerWidth}×${innerHeight}`, shots:count, simulationMsPerTick:ms(sim),
      predictionMsPerBatch:ms(capture), prepareMsPerFrame:ms(prepare), drawMsPerFrame:ms(draw) },
    outcomes: reports.map(r => [r.events, r.outcome, r.paths.primary.at(-1)]),
  }
}

async function run() {
  const seed = 659
  const rates = [0.1, 0.5, 1, 2, 4, 5, 8, 'switch']
  const schedules = [[30,1], [120,1], ...rates.map(rate => [60, rate])]
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    // Serve the isolated modules from this checkout without opening a network port.
    await page.route('**/*', route => {
      const file = new URL(route.request().url()).pathname
      if (file === '/') return route.fulfill({ contentType:'text/html', body:'<canvas></canvas>',
        headers:{ 'Cross-Origin-Opener-Policy':'same-origin', 'Cross-Origin-Embedder-Policy':'require-corp' } })
      if (!/^\/lab\/[\w-]+\.mjs$/.test(file)) return route.abort()
      return route.fulfill({ path:path.join(__dirname, '..', file), contentType:'text/javascript' })
    })
    await page.goto('http://127.0.0.1/')
    console.log(`Chromium ${browser.version()}, ${os.type()} ${os.cpus()[0].model}, Rolling seed ${seed}`)
    const results = []
    for (const count of [1,10,100]) {
      let reference
      for (const [width,height] of [[1000,600], [1500,900]]) {
        await page.setViewportSize({ width, height })
        const { timing, outcomes } = await page.evaluate(benchmark, { count, seed, schedules })
        if (reference) assert.deepEqual(outcomes, reference, `Seed ${seed}, ${count} shots differ across sizes`)
        reference = outcomes
        results.push(timing)
      }
    }
    console.table(results)
    console.log(`All impacts and events matched across ${schedules.length} playback schedules and both sizes.`)
  } finally {
    await browser.close()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
