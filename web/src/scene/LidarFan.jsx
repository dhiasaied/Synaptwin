import { useImperativeHandle, useMemo } from 'react'
import { BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry } from 'three'
import { COLORS } from '../lib/palette.js'
import { SCAN } from '../lib/world.js'

const NEAR = 0.45
const far = new Color(COLORS.twin)
const near = new Color(COLORS.alert)
const matrix = new Matrix4()

/** Lidar hits and the swept area. Lives in the lidar frame; call ref.update(ranges, reveal). */
export function LidarFan({ ref, opacity = 0.13, dot = 0.014, max = 8 }) {
  const { fan, dots } = useMemo(() => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array((SCAN.rays + 1) * 3), 3).setUsage(DynamicDrawUsage))
    const index = []
    for (let i = 1; i < SCAN.rays; i++) index.push(0, i, i + 1)
    geometry.setIndex(index)
    const points = new InstancedMesh(new SphereGeometry(dot, 8, 6), new MeshBasicMaterial(), SCAN.rays)
    points.frustumCulled = false
    points.instanceMatrix.setUsage(DynamicDrawUsage)
    for (let i = 0; i < SCAN.rays; i++) points.setColorAt(i, far)
    return { fan: geometry, dots: points }
  }, [dot])

  useImperativeHandle(ref, () => ({
    update(ranges, reveal = 1) {
      const position = fan.attributes.position
      for (let i = 0; i < SCAN.rays; i++) {
        const shown = i / SCAN.rays < reveal
        const r = shown ? ranges[i] : 0
        const a = SCAN.start + i * SCAN.step
        const x = r * Math.cos(a)
        const y = r * Math.sin(a)
        position.setXYZ(i + 1, x, y, 0)
        const hit = shown && r < max - 0.01 ? 1 : 0
        dots.setMatrixAt(i, matrix.makeScale(hit, hit, hit).setPosition(x, y, 0))
        dots.setColorAt(i, r < NEAR ? near : far)
      }
      position.needsUpdate = true
      dots.instanceMatrix.needsUpdate = true
      dots.instanceColor.needsUpdate = true
    },
  }), [fan, dots, max])

  return (
    <group>
      <mesh geometry={fan} frustumCulled={false}>
        <meshBasicMaterial color={COLORS.twin} transparent opacity={opacity} depthWrite={false} side={2} />
      </mesh>
      <primitive object={dots} />
    </group>
  )
}
