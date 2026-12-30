import { RoundedBox } from '@react-three/drei'
import { useMemo } from 'react'
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'
import { COLORS } from '../lib/palette.js'

// Everything here uses ROS axes (x forward, y left, z up); the parent group turns them into Three.js axes.

function useFloorTexture() {
  return useMemo(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 })
    const g = canvas.getContext('2d')
    g.fillStyle = '#eef3f2'
    g.fillRect(0, 0, 512, 512)
    // One tile is one metre: strong metre lines, light quarter marks.
    g.strokeStyle = '#d3dddc'
    g.lineWidth = 2
    for (const at of [128, 256, 384]) {
      g.beginPath()
      g.moveTo(at, 0); g.lineTo(at, 512); g.moveTo(0, at); g.lineTo(512, at)
      g.stroke()
    }
    g.strokeStyle = '#a9bbb9'
    g.lineWidth = 6
    g.strokeRect(0, 0, 512, 512)
    const texture = new CanvasTexture(canvas)
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 8
    return texture
  }, [])
}

function Floor({ room }) {
  const map = useFloorTexture()
  const texture = useMemo(() => {
    const t = map.clone()
    t.repeat.set(room.width, room.depth)
    t.offset.set((room.width / 2) % 1, (room.depth / 2) % 1) // a metre line crosses the origin
    return t
  }, [map, room])
  return (
    <mesh receiveShadow>
      <planeGeometry args={[room.width, room.depth]} />
      <meshStandardMaterial map={texture} roughness={0.7} />
    </mesh>
  )
}

function Walls({ room }) {
  const { width: w, depth: d, wall_height: h, wall_thickness: t } = room
  const sides = [
    [w / 2 + t / 2, 0, t, d + 2 * t], [-w / 2 - t / 2, 0, t, d + 2 * t],
    [0, d / 2 + t / 2, w, t], [0, -d / 2 - t / 2, w, t],
  ]
  return sides.map(([x, y, sx, sy], i) => (
    <group key={i} position={[x, y, 0]}>
      <mesh position-z={h / 2} castShadow receiveShadow>
        <boxGeometry args={[sx, sy, h]} />
        <meshStandardMaterial color="#c9d6d5" roughness={0.6} />
      </mesh>
      <mesh position-z={h + 0.008}>
        <boxGeometry args={[sx + 0.012, sy + 0.012, 0.016]} />
        <meshStandardMaterial color={COLORS.pine} roughness={0.5} />
      </mesh>
    </group>
  ))
}

function Crate({ x, y, sx, sy, h }) {
  return (
    <group position={[x, y, h / 2]}>
      <RoundedBox args={[sx, sy, h]} radius={0.018} smoothness={3} castShadow receiveShadow>
        <meshStandardMaterial color={COLORS.paper} roughness={0.55} />
      </RoundedBox>
      {[-0.3, 0.3].map((k) => (
        <mesh key={k} position-z={k * h}>
          <boxGeometry args={[sx + 0.006, sy + 0.006, 0.035]} />
          <meshStandardMaterial color={COLORS.moss} roughness={0.6} />
        </mesh>
      ))}
    </group>
  )
}

function Column({ x, y, r, h }) {
  return (
    <group position={[x, y, h / 2]} rotation-x={Math.PI / 2}>
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[r, r, h, 56]} />
        <meshStandardMaterial color={COLORS.paper} roughness={0.55} />
      </mesh>
      <mesh position-y={h * 0.32}>
        <cylinderGeometry args={[r + 0.004, r + 0.004, 0.05, 56]} />
        <meshStandardMaterial color={COLORS.moss} roughness={0.6} />
      </mesh>
    </group>
  )
}

function Stand({ x, y, sx, sy, h }) {
  return (
    <group position={[x, y, 0]}>
      <RoundedBox args={[sx, sy, h]} radius={0.012} smoothness={3} position-z={h / 2} castShadow receiveShadow>
        <meshStandardMaterial color={COLORS.pine} roughness={0.5} />
      </RoundedBox>
      <mesh position-z={h + 0.0015} receiveShadow>
        <boxGeometry args={[sx - 0.03, sy - 0.03, 0.003]} />
        <meshStandardMaterial color="#c9d6d5" roughness={0.6} />
      </mesh>
    </group>
  )
}

function Pad({ x, y, r }) {
  return (
    <group position={[x, y, 0.003]}>
      <mesh receiveShadow>
        <circleGeometry args={[r, 64]} />
        <meshStandardMaterial color={COLORS.twin} roughness={0.6} />
      </mesh>
      <mesh position-z={0.001}>
        <ringGeometry args={[r * 0.62, r * 0.68, 64]} />
        <meshBasicMaterial color={COLORS.paper} />
      </mesh>
      {/* Points west: the heading the docking exercise asks for. */}
      <mesh position={[-r * 0.1, 0, 0.001]} rotation-z={Math.PI}>
        <circleGeometry args={[r * 0.34, 3]} />
        <meshBasicMaterial color={COLORS.paper} />
      </mesh>
    </group>
  )
}

export function LabRoom({ world, floor = true }) {
  return (
    <group>
      {floor && <Floor room={world.room} />}
      <Walls room={world.room} />
      {world.obstacles.map((o) => (o.shape === 'cylinder' ? <Column key={o.id} {...o} /> : <Crate key={o.id} {...o} />))}
      {world.stands.map((s) => <Stand key={s.id} {...s} />)}
      {world.pads.map((p) => <Pad key={p.id} {...p} />)}
    </group>
  )
}

export function Cube({ size, ...props }) {
  return (
    <group {...props}>
      <RoundedBox args={[size, size, size]} radius={0.005} smoothness={3} castShadow receiveShadow>
        <meshStandardMaterial color={COLORS.twin} roughness={0.4} />
      </RoundedBox>
    </group>
  )
}
