import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { Vector3 } from 'three'
import { onImpulse } from '../lib/impulses.js'
import { COLORS } from '../lib/palette.js'
import { axonGeometry, axonMaterial, MAX_PULSES } from './axonMaterial.js'
import { Soma } from './Soma.jsx'

const TONE = { accepted: COLORS.impulse, clamped: COLORS.impulse, rejected: COLORS.alert, sense: COLORS.twin }
const geometry = axonGeometry()
const point = new Vector3()
const push = new Vector3()

/**
 * The learner's neuron and its axons.
 * axons: [{ channel, anchor: Object3D, offset: [x,y,z] in the anchor frame, lift, side }]
 * `stage.link` (0 to 1) grows the axons; every gateway answer travels along its own axon.
 */
export function NeuralLink({ position, axons, radius = 0.01, speed = 1.3, somaSize = 0.16, stage, beads = 12, fade }) {
  const fibres = useMemo(
    () => axons.map((axon) => ({ ...axon, material: axonMaterial({ radius, beads, fade }), pulses: [] })),
    [axons, radius, beads, fade],
  )
  useEffect(() => () => fibres.forEach((f) => f.material.dispose()), [fibres])
  const soma = useRef()
  const charge = useRef(0)

  useEffect(
    () =>
      onImpulse((channel, tone) => {
        for (const fibre of fibres) {
          if (fibre.channel !== channel) continue
          const backwards = tone === 'sense'
          // Holding a button sends ten commands a second: let impulses keep a readable distance.
          const newest = fibre.pulses.at(-1)
          if (newest && newest.tone === tone && Math.abs(newest.t - (backwards ? 1.05 : -0.05)) < 0.22) continue
          if (fibre.pulses.length >= MAX_PULSES) fibre.pulses.shift()
          fibre.pulses.push({ t: backwards ? 1.05 : -0.05, dir: backwards ? -1 : 1, tone })
        }
        if (tone !== 'sense') charge.current = 1
      }),
    [fibres],
  )

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const grow = stage ? stage.link : 1
    charge.current = Math.max(0, charge.current - dt * 2.2)
    if (soma.current) soma.current.charge = charge.current
    for (const { material, anchor, offset, side = [0, 0.4, 0], bow = 0.35, pulses } of fibres) {
      const { p0, p1, p2, p3, pulse } = material.uniforms
      p0.value.fromArray(position)
      anchor.localToWorld(p3.value.fromArray(offset))
      const distance = p0.value.distanceTo(p3.value)
      // Leave the cell towards the target, arrive from the given side: a hanging, organic bow.
      point.copy(p3.value).sub(p0.value)
      p1.value.copy(p0.value).addScaledVector(point, 0.3).add(push.set(0, distance * bow * 0.45, 0))
      p2.value.copy(p3.value).add(push.fromArray(side).multiplyScalar(distance * 0.55))
      material.uniforms.grow.value = grow
      for (const p of pulses) p.t += (p.dir * dt * speed) / Math.max(0.8, distance)
      while (pulses.length && (pulses[0].t > 1.1 || pulses[0].t < -0.1)) pulses.shift()
      for (let i = 0; i < MAX_PULSES; i++) {
        pulse.value[i] = pulses[i]?.t ?? -9
        if (pulses[i]) material.uniforms[`tone${i}`].value.set(TONE[pulses[i].tone])
      }
    }
  })

  return (
    <group>
      <Soma ref={soma} position={position} size={somaSize} />
      {fibres.map((f, i) => (
        <mesh key={i} geometry={geometry} material={f.material} frustumCulled={false} />
      ))}
    </group>
  )
}
