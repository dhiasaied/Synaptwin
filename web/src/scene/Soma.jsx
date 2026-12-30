import { useFrame } from '@react-three/fiber'
import { useImperativeHandle, useMemo, useRef } from 'react'
import { CatmullRomCurve3, Color, IcosahedronGeometry, MathUtils, TubeGeometry, Vector3 } from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { COLORS } from '../lib/palette.js'

// Fixed directions, so the cell looks the same on every visit.
const ARMS = [
  [0.1, 1, 0.2], [-0.9, 0.6, 0.1], [-0.6, -0.2, 0.8], [0.3, 0.6, -0.95], [-0.5, 0.35, -0.8],
  [0.7, 0.85, 0.3], [-0.95, -0.35, -0.3], [-0.2, -0.9, -0.4], [-0.35, 0.75, 0.75],
].map((d) => new Vector3(...d).normalize())

/** A tube that gets thinner towards its end. */
function twig(points, thick, thin) {
  const curve = new CatmullRomCurve3(points)
  const [rings, sides] = [22, 9]
  const tube = new TubeGeometry(curve, rings, 1, sides)
  const p = tube.attributes.position
  const v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / (sides + 1)) / rings
    const c = curve.getPointAt(t)
    v.fromBufferAttribute(p, i).sub(c).multiplyScalar(MathUtils.lerp(thick, thin, Math.sqrt(t))).add(c)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  return tube.toNonIndexed().deleteAttribute('uv')
}

/** Cell body with branching dendrites. */
function somaGeometry() {
  const body = mergeVertices(new IcosahedronGeometry(1, 14).deleteAttribute('normal').deleteAttribute('uv'))
  const p = body.attributes.position
  const v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    const pull = ARMS.reduce((sum, arm) => sum + 0.24 * Math.max(0, v.dot(arm)) ** 14, 0)
    v.multiplyScalar(0.56 + pull)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  body.computeVertexNormals()
  const parts = [body.toNonIndexed()]
  ARMS.forEach((arm, k) => {
    const side = new Vector3(Math.sin(k * 2.1), Math.cos(k * 3.3), Math.sin(k * 5.7)).cross(arm).normalize()
    const at = (along, across) => arm.clone().multiplyScalar(along).addScaledVector(side, across)
    const reach = 1.55 + 0.35 * Math.sin(k * 2.4)
    parts.push(twig([at(0.45, 0), at(0.95, 0.06), at(1.25, -0.04), at(reach, 0.14)], 0.19, 0.022))
    parts.push(twig([at(0.95, 0.06), at(1.2, 0.2), at(reach * 0.95, 0.5)], 0.075, 0.016))
    if (k % 2) parts.push(twig([at(1.2, -0.03), at(1.4, -0.2), at(reach * 1.02, -0.42)], 0.06, 0.014))
  })
  return mergeGeometries(parts)
}

const rest = new Color(COLORS.pine)
const active = new Color(COLORS.impulse)

export function Soma({ position, size = 0.16, ref }) {
  const geometry = useMemo(somaGeometry, [])
  const material = useRef()
  const mesh = useRef()
  const state = useRef({ charge: 0 })
  useImperativeHandle(ref, () => state.current, [])
  useFrame(({ clock }) => {
    const { charge } = state.current
    material.current.color.lerpColors(rest, active, charge)
    material.current.emissive.copy(active).multiplyScalar(charge * 0.25)
    const breathe = 1 + 0.02 * Math.sin(clock.elapsedTime * 1.4) + 0.07 * charge
    mesh.current.scale.setScalar(size * breathe)
    mesh.current.rotation.y = MathUtils.degToRad(8) * Math.sin(clock.elapsedTime * 0.3)
  })
  return (
    <mesh ref={mesh} geometry={geometry} position={position}>
      <meshPhysicalMaterial ref={material} roughness={0.36} clearcoat={0.5} clearcoatRoughness={0.3} />
    </mesh>
  )
}
