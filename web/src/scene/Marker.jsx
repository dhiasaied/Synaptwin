import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { COLORS } from '../lib/palette.js'

/** Shows where the current exercise step wants the learner to go. ROS axes, z up. */
export function Marker({ marker, world }) {
  const ring = useRef()
  const pin = useRef()
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (ring.current) {
      const wave = (t * 0.7) % 1
      ring.current.scale.setScalar(1 + wave * 0.35)
      ring.current.material.opacity = 1 - wave
    }
    if (pin.current) pin.current.position.z = 0.05 * Math.sin(t * 2.4)
  })
  if (marker.kind === 'tool') {
    return (
      <group position={[marker.x, 0, marker.z]}>
        <mesh>
          <sphereGeometry args={[0.025, 24, 16]} />
          <meshBasicMaterial color={COLORS.twin} transparent opacity={0.45} depthWrite={false} />
        </mesh>
        <mesh ref={ring} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.045, 0.003, 8, 48]} />
          <meshBasicMaterial color={COLORS.twin} transparent />
        </mesh>
      </group>
    )
  }
  const spot =
    marker.kind === 'cube' ? { x: 0, y: 0, z: 0.1, r: 0.06 }
    : marker.kind === 'pad' ? { ...world.pads.find((p) => p.id === marker.id), z: 0.35 }
    : (({ x, y, h }) => ({ x, y, z: h + 0.22, r: 0.17 }))(world.stands.find((s) => s.id === marker.id))
  const floor = marker.kind === 'pad' ? 0.006 : marker.kind === 'cube' ? -0.02 : spot.z - 0.215
  const size = marker.kind === 'cube' ? 0.032 : 0.07
  return (
    <group position={[spot.x, spot.y, 0]}>
      <mesh ref={ring} position-z={floor}>
        <ringGeometry args={[spot.r, spot.r + 0.02, 64]} />
        <meshBasicMaterial color={COLORS.impulse} transparent side={2} depthWrite={false} />
      </mesh>
      <group position-z={spot.z}>
        <mesh ref={pin} rotation-x={-Math.PI / 2}>
          <coneGeometry args={[size, size * 1.7, 4]} />
          <meshStandardMaterial color={COLORS.impulse} roughness={0.4} />
        </mesh>
      </group>
    </group>
  )
}
