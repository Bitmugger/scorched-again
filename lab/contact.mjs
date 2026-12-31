// Build a sweep for terrain edges {id, a, b} and circular targets {id, x, y, radius}.
// Normals point from the obstacle towards the moving body.
export function createSweep(obstacles) {
  return (start, end) => {
    const dx = end.x - start.x, dy = end.y - start.y
    const length = Math.hypot(dx, dy)
    if (!length) return null
    const radius = start.radius ?? 0
    let first = null

    function consider(id, fraction, nx, ny) {
      if (fraction < 0 || fraction > 1 || (first && first.fraction <= fraction)) return
      const scale = Math.hypot(nx, ny)
      const normal = scale ? { x: nx / scale, y: ny / scale } : { x: -dx / length, y: -dy / length }
      first = { id, fraction, normal, tangent: { x: -normal.y, y: normal.x } }
    }

    // Intersect the centre path with the expanded target or rounded edge cap.
    function circle(id, centre, r) {
      const x = start.x - centre.x, y = start.y - centre.y
      const along = -(x * dx + y * dy) / length
      if (along <= 0) return
      const offset = (x * dy - y * dx) / length
      const square = r * r - offset * offset
      if (square < 0) return
      const t = Math.max(0, (along - Math.sqrt(square)) / length)
      consider(id, t, x + dx * t, y + dy * t)
    }

    for (const obstacle of obstacles) {
      const { a, b, id } = obstacle
      if (!a) {
        circle(id, obstacle, radius + obstacle.radius)
        continue
      }
      if (radius > 0) {
        circle(id, a, radius)
        circle(id, b, radius)
      }
      const width = Math.hypot(b.x - a.x, b.y - a.y)
      if (!width) continue
      const tx = (b.x - a.x) / width, ty = (b.y - a.y) / width
      const approach = dx * ty - dy * tx
      if (!approach) continue
      const side = Math.sign(approach)
      const nx = -ty * side, ny = tx * side
      const x = start.x - a.x, y = start.y - a.y
      const distance = x * nx + y * ny
      if (distance < 0) continue
      const t = Math.max(0, (distance - radius) / Math.abs(approach))
      const along = (x + t * dx) * tx + (y + t * dy) * ty
      if (along >= 0 && along <= width) consider(id, t, nx, ny)
    }
    return first
  }
}
