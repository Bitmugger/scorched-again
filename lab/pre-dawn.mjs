// Keep the static sky separate from drifting clouds and destructible ground.
const skies = new WeakMap()

export function drawPreDawn(target) {
  const { width, height } = target.canvas
  let layer = skies.get(target)
  if (!layer || layer.width !== width || layer.height !== height) {
    layer = document.createElement('canvas')
    layer.width = width
    layer.height = height
    const ctx = layer.getContext('2d')
    ctx.scale(width / 1280, height / 680)
    const sky=ctx.createLinearGradient(0,0,0,680)
    sky.addColorStop(0,'#10223d')
    sky.addColorStop(.78,'#b58276')
    sky.addColorStop(1,'#ffbb85')
    ctx.fillStyle=sky
    ctx.fillRect(0,0,1280,680)
    for (let k=0;k<3;k++) {
      ctx.fillStyle=['#635a70','#424358','#303548'][k]
      ctx.beginPath()
      ctx.moveTo(0,680)
      for(let x=0;x<=1280;x+=4) {
        ctx.lineTo(x,360+k*47+39*Math.sin(x/126+k*5)+15*Math.sin(x/48+k)+6*Math.cos(x/17))
      }
      ctx.lineTo(1280,680)
      ctx.fill()
    }
    skies.set(target, layer)
  }
  target.drawImage(layer, 0, 0)
}
