// Keep the static sky separate from drifting clouds and destructible ground.
const skies = new WeakMap()
const { sin, cos, abs } = Math
const profiles = {
  'pre-dawn': {
    colours: ['#635a70', '#424358', '#303548'],
    height: (x,k) => 360+k*47+39*sin(x/126+k*5)+15*sin(x/48+k)+6*cos(x/17)
  },
  // Broad, sunlit foothills with open space between the crests.
  sunny: {
    colours: ['#739fc1', '#5688a1', '#3c707d'],
    height: (x,k) => 328+k*57+33*sin(x/151+2*k)+13*cos(x/67-k)+3*sin(x/23+k)
  },
  // Closely stacked slate peaks, with broken edges beneath the clouds.
  stormy: {
    colours: ['#46566f', '#2b394e', '#162334'],
    height: (x,k) => 253+k*55+71*abs(sin(x/91+2*k))+21*sin(x/32-k)+8*cos(x/9+k)+4*sin(x/4)
  },
  // A low saddle leaves a wide central window for the night sky.
  stars: {
    colours: ['#30365b', '#212745', '#10152e'],
    height: (x,k) => 308+k*44+75*sin(Math.PI*x/1280)+26*cos(x/114+k*2)+10*sin(x/36-k)+3*cos(x/11)
  }
}

export function drawScenery(target, type) {
  const profile = profiles[type]
  if (!profile) return
  const { width, height } = target.canvas
  const cached = skies.get(target)
  let layer = cached?.layer
  if (cached?.type !== type || !layer || layer.width !== width || layer.height !== height) {
    layer = document.createElement('canvas')
    layer.width = width
    layer.height = height
    const ctx = layer.getContext('2d')
    ctx.scale(width / 1280, height / 680)
    // Other skies have their own sun, moon and stars behind the ridges.
    if (type === 'pre-dawn') {
      const sky = ctx.createLinearGradient(0,0,0,680)
      sky.addColorStop(0,'#10223d')
      sky.addColorStop(.78,'#b58276')
      sky.addColorStop(1,'#ffbb85')
      ctx.fillStyle = sky
      ctx.fillRect(0,0,1280,680)
    }
    for (let k=0;k<3;k++) {
      ctx.fillStyle = profile.colours[k]
      ctx.beginPath()
      ctx.moveTo(0,680)
      for(let x=0;x<=1280;x+=4) {
        ctx.lineTo(x, profile.height(x,k))
      }
      ctx.lineTo(1280,680)
      ctx.fill()
    }
    skies.set(target, { type, layer })
  }
  target.drawImage(layer, 0, 0)
}
