import { families, preset, impacts, endTime, drawEffect } from './explosions.mjs'

export function mountExplosionLab(panel) {
  panel.innerHTML = `
    <aside><h3>Effect family</h3><div class="el-list"></div></aside>
    <section>
      <canvas width="1280" height="680" aria-label="Explosion preview"></canvas>
      <div class="el-time"><input aria-label="Preview time" type="range" min="0" step="0.01"><output></output></div>
      <div class="el-actions">
        <button class="game-btn" data-action="play">Detonate</button>
        <button class="game-btn" data-action="pause">Pause</button>
        <label><input type="checkbox" data-action="repeat"> Repeat</label>
        <button class="game-btn" data-action="copy">Copy settings</button>
      </div>
      <div role="status"></div>
      <textarea hidden readonly aria-label="Explosion settings"></textarea>
    </section>
    <aside><h3>Effect settings</h3><div class="el-fields"></div>
      <button class="game-btn" data-action="reset">Reset preset</button>
    </aside>`
  const find = selector => panel.querySelector(selector)
  const action = key => find('[data-action="'+key+'"]')
  const canvas = find('canvas')
  const ctx = canvas.getContext('2d')
  const seek = find('.el-time input')
  const note = find('[role="status"]')
  const saved = new Map()
  let s, time=0, frame=0, start=0, running=false, active=false
  const descriptions = {
    airburst:'Aerial flash and pressure wave above intact terrain.',
    mushroom:'Ground contact with a rising column and cap.',
    burrow:'Gopher Hole · A moving underground impact and surface dust.',
    cluster:'Five staggered impacts. Radius applies to each blast.'
  }

  function render() {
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
    const scale=2*Math.min(2, 233/Math.max(130,s.family==='mushroom' ? s.radius*3.2 :
      s.family==='airburst' ? s.altitude+s.radius*1.4 : s.radius*2,
      s.family==='cluster' ? s.radius*4 : 0, s.family==='burrow' ? (s.depth+s.radius*.8)*2.7 : 0))
    ctx.save()
    ctx.translate(640,496)
    ctx.scale(scale,scale)
    const hits=impacts(s)
    const depth = x => {
      if (['airburst','electrical','burrow'].includes(s.family)) return 0
      let d=0
      for(const hit of hits) {
        const width=s.radius*.78
        const progress=Math.min(1,Math.max(0,(time-hit.delay)*8))
        d=Math.max(d,progress*width*.43*Math.max(0,1-((x-hit.x)/width)**2))
      }
      return d
    }
    for(const [offset,fill] of [[0,'#d29d62'],[1.5,'#79503b'],[8,'#523a34'],[22,'#342b30']]) {
      ctx.beginPath()
      ctx.moveTo(-650/scale,780/scale)
      for(let i=-650;i<=650;i+=2) {
        const x=i/scale
        ctx.lineTo(x,depth(x)+offset+.28*Math.sin(3*x)+offset*.1*Math.sin(x/8))
      }
      ctx.lineTo(650/scale,780/scale)
      ctx.fillStyle=fill
      ctx.fill()
    }
    if (time>0) drawEffect(ctx,s,time)
    ctx.restore()
    ctx.fillStyle='#fff4d6'
    ctx.font='bold 29px system-ui'
    ctx.fillText(families[s.family],32,52)
    ctx.font='24px system-ui'
    ctx.fillRect(36,635,scale*25,3)
    ctx.fillText('25 m',36,622)
    seek.max=endTime(s)
    seek.value=time
    find('.el-time output').value=time.toFixed(2)+' / '+endTime(s).toFixed(2)+' s'
  }

  function stop() {
    cancelAnimationFrame(frame)
    running=false
    action('pause').textContent='Resume'
  }
  function tick(now) {
    time=Math.min(endTime(s),Math.max(0,(now-start)/1000))
    render()
    if (time>=endTime(s)) {
      if (!action('repeat').checked) return stop()
      if (now-start>=endTime(s)*1000+400) start=now
    }
    frame=requestAnimationFrame(tick)
  }
  function play(from=0) {
    stop()
    if (!active) return
    running=true
    action('pause').textContent='Pause'
    start=performance.now()-from*1000
    frame=requestAnimationFrame(tick)
  }
  function describe() {
    find('textarea').hidden=true
    note.textContent=descriptions[s.family] || 'Preview only. Copy settings to share this preset in a ticket.'
  }
  function select(id) {
    if (!saved.has(id)) saved.set(id,preset(id))
    s=saved.get(id)
    describe()
    for (const b of panel.querySelectorAll('.el-list button')) b.setAttribute('aria-pressed',b.dataset.family===id)
    const fields=find('.el-fields')
    fields.replaceChildren()
    function field(key,title,min,max,step=1,unit='') {
      const label=document.createElement('label')
      const input=document.createElement('input')
      const out=document.createElement('output')
      label.append(title,input,out)
      input.dataset.key=key
      input.setAttribute('aria-label',title)
      if (key==='colour') input.type='color'
      else if (key==='smoking') {
        input.type='checkbox'
        input.checked=s[key]
      } else Object.assign(input,{type:'range',min,max,step})
      input.value=s[key]
      function update() {
        out.value=input.type==='range' ? s[key]+unit : ''
        if (key==='smoking') {
          for (const extra of fields.querySelectorAll('[data-key="plume"],[data-key="lifetime"]'))
            extra.disabled=!s.smoking
        }
      }
      input.oninput=()=>{
        s[key]=input.type==='checkbox' ? input.checked : input.type==='range' ? input.valueAsNumber : input.value
        update()
        describe()
        time=Math.min(time,endTime(s))
        render()
      }
      input.onchange=()=>play()
      fields.append(label)
      update()
    }
    field('radius','Radius',5,id==='burrow' ? 22 : 100,1,' m')
    field('duration','Duration',.4,5,.1,' s')
    field('intensity','Intensity',10,160,5,'%')
    field('colour','Colour')
    field('debris','Debris',0,120)
    field('smoke','Blast smoke',0,100,5,'%')
    field('shockwave','Shockwave',0,100,5,'%')
    if (id==='airburst') field('altitude','Burst height',20,160,5,' m')
    else {
      if (id==='burrow') field('depth','Depth',15,100,5,' m')
      field('smoking','Crater smoke')
      field('plume','Plume size',3,50,1,' m')
      field('lifetime','Linger',1,12,.5,' s')
      find('[data-key="plume"]').disabled=find('[data-key="lifetime"]').disabled=!s.smoking
    }
    play()
  }
  for (const [id,name] of Object.entries(families)) {
    const b=document.createElement('button')
    b.textContent=name
    b.dataset.family=id
    b.onclick=()=>select(id)
    find('.el-list').append(b)
  }
  action('play').onclick=()=>play()
  action('pause').onclick=()=>running ? stop() : play(time>=endTime(s) ? 0 : time)
  action('reset').onclick=()=>{ saved.delete(s.family); select(s.family) }
  seek.oninput=()=>{ stop(); time=seek.valueAsNumber; render() }
  action('copy').onclick=async()=>{
    const config = { ...s }
    if (s.family!=='burrow') delete config.depth
    if (s.family!=='airburst') delete config.altitude
    if (!s.smoking) {
      delete config.plume
      delete config.lifetime
    }
    const data=JSON.stringify({format:'explosion-lab/1',...config})
    try {
      await navigator.clipboard.writeText(data)
      note.textContent='Settings copied for '+families[s.family]+'.'
    } catch {
      const box=find('textarea')
      box.value=data
      box.hidden=false
      box.select()
      note.textContent='Copy the selected settings below.'
    }
  }
  return visible=>{
    active=visible
    if (!visible) stop()
    else if (!s) select('explosive')
    else play()
  }
}
