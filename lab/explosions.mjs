import { tunnelPoint, tunnelRadius, maxBurrowTime } from './flight.mjs'

// Draw one effect in local metres, with (0,0) at the surface, positive y down.
// All motion is a function of elapsed seconds so replay and seeking agree.
export const families = {
  kinetic: 'Kinetic', explosive: 'High Explosive', airburst: 'Nuclear · Air-Burst',
  mushroom: 'Nuclear · Mushroom', incendiary: 'Incendiary', cluster: 'Cluster',
  earth: 'Earth Displacement', vehicle: 'Vehicle Destruction',
  electrical: 'Electrical', burrow: 'Burrowing'
}

const defaults = {
  // radius, seconds, colour, debris, smoke, shockwave, plume size, plume seconds
  kinetic: [20, .65, '#ffc260', 32, 25, 0, 0, 0],
  explosive: [38, 1.4, '#ff7026', 48, 65, 65, 18, 4],
  airburst: [80, 2.2, '#ffac46', 0, 35, 100, 0, 0],
  mushroom: [60, 4, '#ff792e', 50, 85, 95, 42, 7],
  incendiary: [35, 3, '#ff4814', 18, 75, 25, 26, 6],
  cluster: [19, 1.3, '#ff9137', 22, 45, 35, 10, 3],
  earth: [36, 2, '#cb9960', 96, 95, 40, 0, 0],
  vehicle: [28, 2.5, '#ff6124', 65, 75, 50, 14, 5],
  electrical: [44, 1, '#52cbff', 14, 15, 55, 0, 0],
  burrow: [10, 2.4, '#daac72', 36, 50, 0, 6, 3]
}

export function preset(family) {
  const [radius, duration, colour, debris, smoke, shockwave, plume, lifetime] = defaults[family]
  return { family, radius, duration, colour, debris, smoke, shockwave,
    plume: plume || 15, lifetime: lifetime || 4, smoking: plume > 0,
    altitude: 95, depth: 55, intensity: 100 }
}

// The Digger profile shares the Earth renderer, but each round owns its radius.
export function diggerEffect(weapon) {
  return { ...preset('earth'), radius:weapon.radius, duration:2, colour:'#714b57',
    debris:96, smoke:50, shockwave:30, plume:15, lifetime:4, smoking:true, intensity:100 }
}

const clamp = x => Math.min(1, Math.max(0, x))
const tau = 2 * Math.PI
function noise(i) {
  const n = Math.sin(i * 123.456 + 2) * 43758.5453
  return n - Math.floor(n)
}

export function impacts(s) {
  if (s.family === 'cluster') return [0,-2,2,-1,1].map((n,i) =>
    ({ x:n*s.radius*1.55, y:0, delay:i*s.duration*.12 }))
  return [{ x:0, y:s.family === 'airburst' ? -s.altitude : 0, delay:0 }]
}

// Gopher dimensions are fixed in battlefield pixels. Convert physics y-up
// to canvas y-down once so the visible path and excavation share an endpoint.
export function burrowEffect(weapon, impact, pixelsPerMetre = 1) {
  const vx = impact.vx ?? 0, vy = impact.vy ?? 0
  const speed = Math.hypot(vx, vy)
  const angle = speed ? Math.atan2(-vy, Math.abs(vx)) : Math.PI/2
  const path = Array.from({length:37}, (_,i) => {
    const p = tunnelPoint(angle, weapon.flight.depth, weapon.flight.bend / 100, weapon.flight.depth*i/36)
    return { x:(vx < 0 ? -1 : 1)*p.x, y:p.y, radius:tunnelRadius(weapon.flight,i/36) }
  })
  return { ...preset('burrow'), radius:path[0].radius, path,
    // Limit the wait for nearly stationary impacts. Duration is in simulated seconds.
    duration: Math.min(maxBurrowTime, weapon.flight.depth / (pixelsPerMetre * speed * weapon.flight.burrowSpeed)),
    dx:path.at(-1).x, dy:path.at(-1).y }
}

export function drawAt(ctx, settings, seconds, x, y, pixelsPerMetre) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(pixelsPerMetre, pixelsPerMetre)
  drawEffect(ctx, settings, seconds)
  ctx.restore()
}

export function endTime(s) {
  return s.duration + (s.smoking && s.family !== 'airburst' ? s.lifetime : 0)
}

// The caller supplies the terrain. A game can use the same overlay without
// changing its own crater geometry, damage calculations or turn timing.
export function drawEffect(ctx, s, seconds) {
  const { family, radius:r, colour, duration } = s
  const gain = s.intensity / 100
  const air = family === 'airburst', digging = family === 'burrow'
  const dust = digging || family === 'earth'
  const electric = family === 'electrical'
  const nuclear = air || family === 'mushroom'
  const intensity = a => { ctx.globalAlpha = clamp(a * gain) }
  function puff(x,y,size,c,a,hot=false) {
    if (size <= 0 || a <= 0) return
    const g = ctx.createRadialGradient(x,y,0,x,y,size)
    g.addColorStop(0, hot ? '#fffde1' : c)
    if (hot) g.addColorStop(.26, '#ffe69a')
    g.addColorStop(.56,c)
    g.addColorStop(1,c+'00')
    intensity(a)
    ctx.fillStyle = g
    ctx.fillRect(x-size,y-size,2*size,2*size)
  }
  function line(x,y,u,v,width,c,a) {
    intensity(a)
    ctx.strokeStyle = c
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.lineTo(u,v)
    ctx.stroke()
  }
  function blast(x,y,size,t) {
    if (t < 0 || t >= 1) return
    const expansion = Math.sqrt(clamp(t*3))
    puff(x,y,size*1.8,colour,.8*(1-t)**6,true)
    for (let i=0;i<16;i++) {
      const angle = tau*i/16
      const d = expansion*size*(.25+.46*noise(i))
      puff(x+d*Math.cos(angle),y+d*Math.sin(angle)-t*size*.35,
        size*(.18+.38*noise(i+39))*expansion,colour,(1-t)**2,true)
    }
    puff(x,y,size*(.3+expansion*.5),colour,1-t,true)
  }
  function wave(t) {
    if (!s.shockwave || t >= 1) return
    const strength = s.shockwave/100
    const size = r*(1+1.8*strength)*(1-(1-t)**2)
    for (const w of [6,1]) {
      intensity((1-t)*strength*(w===1 ? 1 : .22))
      ctx.strokeStyle = w===1 ? '#fffbe6' : colour
      ctx.lineWidth = w
      ctx.beginPath()
      ctx.arc(0,0,size,0,tau)
      ctx.stroke()
    }
  }
  for (const {x,y,delay} of impacts(s)) {
    const age = seconds-delay
    if (age < 0) continue
    const t = age/(duration-delay)
    ctx.save()
    ctx.translate(x,y)
    ctx.lineCap = 'round'
    if (t < 1) {
      wave(t*1.6)
      if (digging) {
        const tip = s.dx == null ? clamp(t*1.3) : t
        const dx = s.dx ?? s.depth*1.65, dy = s.dy ?? s.depth
        let head = { x:0, y:0, radius:s.radius }
        for (let i=0;i<36*tip;i++) {
          const f=i/36
          const end = s.path?.[i+1] ?? { x:(i+1)*dx/36, y:(i+1)*dy/36 }
          const part = Math.min(1,36*tip-i)
          const next = { x:head.x+(end.x-head.x)*part, y:head.y+(end.y-head.y)*part }
          next.radius = head.radius + ((end.radius ?? s.radius)-head.radius)*part
          line(head.x,head.y,next.x,next.y,s.path ? head.radius+next.radius : s.radius*1.4,'#1b1514',1)
          puff(head.x,head.y,head.radius,colour,.65*clamp(1-(tip-f)*8))
          head = next
        }
        const r = head.radius
        // Local, time-based particles. No terrain deposits or damage callbacks.
        const fade = clamp((1-t)*8)
        const direction = Math.sign(dx) || 1
        for (let i=0;i<9 && s.smoke;i++) {
          const f = (tip*2.5+noise(i+21))%1
          const drift = (noise(i+37)-.5)*1.5-direction*f*.9
          puff(head.x+r*drift,head.y-r*f*1.55,r*(.35+.55*f),
            i%2 ? '#90847b' : '#c2afa0',fade*s.smoke/100*(1-f))
        }
        puff(head.x,head.y,r,colour,fade,true)
        for (let i=0;i<Math.min(18,s.debris);i++) {
          const f = (tip*3+noise(i+86))%1
          const side = noise(i+103)*2-1
          const u = head.x+r*side*(.3+f*1.5)
          const v = head.y-r*(.2+4*f*(1-f)*(.35+noise(i+55)))
          line(u,v,u+r*.15*side,v+r*.12*(2*f-1),r*(.08+.09*noise(i)),
            i%3 ? '#bd8652' : '#503423',fade*(1-f*f))
        }
      }
      // Earth, soot and vapour rise independently of the luminous flash.
      for (let i=0;i<24 && s.smoke;i++) {
        const drift = (noise(i)-.5)*r
        puff(drift*(1+t*2),-r*t*(.25+noise(i+31)*1.2),
          r*(.12+.46*t),dust ? colour : '#38363c',s.smoke/100*(1-t)*.52)
      }
      if (nuclear) {
        puff(0,0,r*3,colour,clamp(1-t*5),true)
        if (!air && s.smoke) {
          const h = r*2.45*(1-(1-t)**3)
          for (let i=0;i<18;i++) {
            puff(Math.sin(i)*r*.07,-h*i/18,r*(.25+noise(i)*.19),'#665456',(1-t*t)*s.smoke/100)
          }
          for (let i=0;i<42;i++) {
            const a = tau*i/42
            const u = Math.cos(a)*r*(.3+t)*(.5+noise(i)*.5)
            const v = -h+Math.sin(a)*r*.27
            puff(u,v,r*(.25+.3*noise(i+7)),i%2 ? '#89736b':'#53454b',(1-t*t)*s.smoke/100)
            puff(u,v+r*.12,r*.29,colour,clamp(1-1.6*t),true)
          }
        }
      }
      if (electric) {
        puff(0,0,r,colour,1-t,true)
        for (let i=0;i<13;i++) {
          let u=0,v=0
          for (let j=1;j<=8;j++) {
            const a=tau*i/13+(noise(i*8+j+Math.floor(age*20))-.5)*.42
            const x=r*j*Math.cos(a)/8,y=r*j*Math.sin(a)/8
            line(u,v,x,y,4,colour,.45*(1-t))
            line(u,v,x,y,.85,'#efffff',1-t)
            u=x; v=y
          }
        }
      } else if (!dust) {
        blast(0,0,family === 'kinetic' ? r*.5 : r,t*(nuclear && !air ? 3 : 1))
        if (family === 'vehicle') {
          blast(-r*.7,-r*.4,r*.65,(t-.24)*2)
          blast(r*.65,-r*.2,r*.8,(t-.48)*2)
        }
        if (family === 'incendiary') {
          for (let i=0;i<38;i++) {
            const f=(noise(i)+age*1.7)%1
            puff((noise(i+75)-.5)*r*3+Math.sin(f*6)*2,-f*r*1.35,
              r*(.36-.26*f),colour,(1-f)*clamp((1-t)*5),true)
          }
        }
      }
      for (let i=0;i<s.debris;i++) {
        const f=t/(.38+.62*noise(i))
        if (f>=1) continue
        const dx=r*(noise(i+65)-.5)*4
        const dy=r*(.35+noise(i+50))*(dust ? 1.6 : 1)
        const streak = family === 'kinetic' ? Math.abs(dx)*1.6 : dx
        const u=streak*f,v=-4*dy*f*(1-f)
        const rock=dust || i%3===0
        line(u,v,u-streak*(rock ? .012 : .075),v+4*dy*(1-2*f)*(rock ? .012 : .075),
          rock ? 1+noise(i)*2 : .95,rock ? '#463532' : electric ? colour : '#ffe5a2',1-f*f)
      }
    }
    if (s.smoking && !air && age < duration-delay+s.lifetime) {
      const size = s.plume
      const fade = clamp((endTime(s)-seconds)/Math.min(1,s.lifetime))
      for (let i=0;i<34;i++) {
        const f = (age*.62+noise(i))%1
        if (f > age*.62) continue
        const u = size*((noise(i+38)-.5)*1.6+f*f*.85+Math.sin(i+f*7)*.13)
        puff(u,(digging || electric ? 0 : .32*r)-size*2.55*f,size*(.2+.48*f),i%2 ? '#56545b':'#312f36',
          .48*(1-f)*fade)
      }
    }
    ctx.restore()
  }
}
