// Horizontal rays through the lab map. The landing page uses it to draw an illustrative scan;
// in the lab itself every range comes from the gateway.
export const SCAN = { rays: 136, start: (-135 * Math.PI) / 180, step: (270 * Math.PI) / 180 / 135 }

export function castRay(world, x, y, angle, height) {
  const c = Math.cos(angle) || 1e-9
  const s = Math.sin(angle) || 1e-9
  const { width, depth } = world.room
  let best = Math.min(((Math.sign(c) * width) / 2 - x) / c, ((Math.sign(s) * depth) / 2 - y) / s)
  for (const o of [...world.obstacles, ...world.stands]) {
    if (o.h < height) continue
    const ox = o.x - x
    const oy = o.y - y
    if (o.shape === 'cylinder') {
      const along = ox * c + oy * s
      const gap = o.r ** 2 - (ox * ox + oy * oy - along * along)
      if (along > 0 && gap > 0) best = Math.min(best, along - Math.sqrt(gap))
    } else {
      const tx = [(ox - o.sx / 2) / c, (ox + o.sx / 2) / c]
      const ty = [(oy - o.sy / 2) / s, (oy + o.sy / 2) / s]
      const near = Math.max(Math.min(...tx), Math.min(...ty))
      const far = Math.min(Math.max(...tx), Math.max(...ty))
      if (near > 0 && near < far) best = Math.min(best, near)
    }
  }
  return best
}
