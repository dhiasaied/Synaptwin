import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Color, MathUtils, ShaderMaterial, Vector3 } from 'three'
import { fire } from '../lib/impulses.js'
import { clamp, inverseAnyPitch } from '../lib/kinematics.js'
import { COLORS } from '../lib/palette.js'
import { castRay, SCAN } from '../lib/world.js'
import { Cube, LabRoom } from './LabRoom.jsx'
import { LidarFan } from './LidarFan.jsx'
import { NeuralLink } from './NeuralLink.jsx'
import { HOME, poseRobot, useRobotCopy, useRobotFiles } from './robotModel.js'
import { Studio } from './Studio.jsx'

// One shot per page section. `room`, `twin` and `link` run from 0 to 1.
// `tall` adapts a shot to narrow screens: sideways look, distance factor, upward shift.
const SHOTS = [
  { pos: [0.1, 0.9, 2.3], look: [-0.16, 0.5, 0], room: 0, twin: 0, link: 1, tall: [-0.14, 1.95, 0.19] },
  { pos: [-0.55, 0.78, 1.45], look: [-0.12, 0.5, 0], room: 0, twin: 0, link: 1, tall: [0, 2.5, 0.29] },
  { pos: [0.4, 0.95, 2.95], look: [0.36, 0.44, 0], room: 0, twin: 1, link: 1, tall: [0.05, 1.95, 0.19] },
  { pos: [0.6, 7.6, 9.4], look: [-1.65, 0, 1.9], room: 1, twin: 0, link: 0, tall: [0, 1.6, 0.2] },
  { pos: [0.95, 0.62, 1.7], look: [0, 0.32, 0], room: 0, twin: 0, link: 1, tall: [-0.05, 2.2, 0.27] },
  { pos: [0.95, 0.62, 1.9], look: [0, 0.36, 0], room: 0, twin: 0, link: 1, tall: [-0.05, 2.2, 0.27] },
  { pos: [-1.5, 0.62, 1.55], look: [-0.1, 0.42, 0], room: 0, twin: 0, link: 1, tall: [-0.05, 1.9, 0.2] },
]
const FACING = MathUtils.degToRad(215) // towards the learner's neuron, front left
const SOMA = [-0.74, 0.97, 0.1]
const CHANNELS = ['wheels', 'base_yaw', 'shoulder', 'elbow', 'wrist', 'gripper', 'lidar']
const ease = (t) => t * t * (3 - 2 * t)
const from = new Vector3()
const look = new Vector3()
const temp = new Vector3()

/** Blends the shots at a fractional section index. */
function shotAt(p) {
  const i = clamp(Math.floor(p), 0, SHOTS.length - 2)
  return [SHOTS[i], SHOTS[i + 1], ease(clamp(p - i, 0, 1))]
}

function twinMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { color: { value: new Color(COLORS.twin) }, opacity: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN, vV; varying float vH;
      void main() {
        vec4 v = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal; vV = -v.xyz;
        vH = (modelMatrix * vec4(position, 1.0)).y;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color; uniform float opacity;
      varying vec3 vN, vV; varying float vH;
      void main() {
        float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.7);
        float line = smoothstep(0.35, 0.5, abs(fract(vH * 60.0) - 0.5));
        gl_FragColor = vec4(color, opacity * (0.1 + 0.75 * edge + 0.16 * line));
        #include <colorspace_fragment>
      }`,
  })
}

function Performer({ stage }) {
  const { arm, world } = useRobotFiles()
  const robot = useRobotCopy()
  const ghostMaterial = useMemo(twinMaterial, [])
  const ghost = useRobotCopy(ghostMaterial)
  const ghostGroup = useRef()
  const room = useRef()
  const fan = useRef()
  const beam = useRef()
  const rig = useRef({ q: { ...HOME }, aim: { x: 0, y: 0 }, spin: 0, idle: 0, scan: 0 })
  const scan = useMemo(
    () => Array.from({ length: SCAN.rays }, (_, i) => castRay(world, world.spawn.x + 0.14, world.spawn.y, world.spawn.yaw + SCAN.start + i * SCAN.step, 0.2)),
    [world],
  )

  const axons = useMemo(() => {
    const joint = (name, offset, side) => ({ channel: name, anchor: robot.joints[name] ?? robot.links[name], offset, side })
    return [
      joint('base_yaw', [0, 0.06, 0.03], [-0.25, 0.2, 0.5]),
      joint('shoulder', [0, 0.056, 0], [-0.3, 0.3, 0.45]),
      joint('elbow', [0, 0.05, 0], [-0.2, 0.55, 0.25]),
      joint('wrist', [0, 0.05, 0], [-0.4, 0.4, 0.2]),
      { channel: 'gripper', anchor: robot.links.wrist_link, offset: [0, 0.05, 0.06], side: [-0.5, 0.15, 0.25] },
      { channel: 'wheels', anchor: robot.links.base_link, offset: [0.05, 0.215, 0.08], side: [-0.35, 0.12, 0.7] },
      { channel: 'lidar', anchor: robot.links.lidar_link, offset: [0, 0, 0.022], side: [-0.3, 0.6, 0.1] },
    ]
  }, [robot])

  useFrame(({ clock, pointer }, delta) => {
    const dt = Math.min(delta, 0.05)
    const r = rig.current
    const t = clock.elapsedTime
    const [a, b, k] = shotAt(stage.p)
    const mix = (key) => MathUtils.lerp(a[key], b[key], k)
    stage.link = mix('link')

    // The tool follows the visitor's pointer through inverse kinematics.
    const calm = stage.calm ? 0 : 1
    r.aim.x = MathUtils.damp(r.aim.x, pointer.x, 3, dt)
    r.aim.y = MathUtils.damp(r.aim.y, pointer.y, 3, dt)
    const goal = inverseAnyPitch(arm, {
      reach: 0.36 - r.aim.x * 0.14 + 0.012 * Math.sin(t * 0.9) * calm,
      height: 0.52 + r.aim.y * 0.2 + 0.015 * Math.sin(t * 1.3) * calm,
      pitch: 1.75 - r.aim.y * 0.5,
    })
    const wanted = { ...HOME, ...(goal ?? r.q), base_yaw: clamp(r.aim.x * 0.5, -0.6, 0.6), gripper: 0.02 + 0.012 * Math.sin(t * 1.1) * calm }
    if (stage.focus) {
      const swing = stage.focus === 'gripper' ? 0.017 : 0.38
      wanted[stage.focus] = (stage.focus === 'gripper' ? 0.018 : wanted[stage.focus]) + swing * Math.sin(t * 2.6)
    }
    for (const n in r.q) r.q[n] = MathUtils.damp(r.q[n], wanted[n], 7, dt)
    poseRobot(robot, r.q)
    r.spin += (stage.wheel / 0.08) * dt
    robot.setJointValue('wheel_left_joint', r.spin)
    robot.setJointValue('wheel_right_joint', r.spin)

    // The nerves are never fully silent.
    r.idle += dt
    if (calm && r.idle > 0.9) {
      r.idle = 0
      const channel = CHANNELS[Math.floor(t * 7.3) % CHANNELS.length]
      fire(channel, channel === 'lidar' ? 'sense' : 'accepted')
    }

    const twin = mix('twin')
    ghostGroup.current.visible = twin > 0.01
    ghostGroup.current.position.set(-0.78 * twin, 0.42 * twin, 0)
    ghostMaterial.uniforms.opacity.value = twin
    if (twin > 0.01) poseRobot(ghost, r.q)

    const open = mix('room')
    const spread = Math.max(0.001, ease(clamp(open * 1.6, 0, 1)))
    room.current.visible = beam.current.visible = open > 0.01
    room.current.scale.set(spread, spread, Math.max(0.001, ease(clamp(open * 1.8 - 0.8, 0, 1))))
    r.scan = open > 0.85 ? r.scan + dt * 0.55 : 0
    fan.current.update(scan, stage.calm ? (open > 0.85 ? 1 : 0) : Math.min(1, r.scan % 1.8))
  })

  return (
    <>
      <group rotation-y={FACING}>
        <group rotation-x={-Math.PI / 2}>
          <primitive object={robot} />
          <group ref={ghostGroup}>
            <primitive object={ghost} />
          </group>
          <group ref={beam} position={[0.14, 0, 0.2]}>
            <LidarFan ref={fan} dot={0.03} opacity={0.16} />
          </group>
          <group ref={room}>
            <group position={[-world.spawn.x, -world.spawn.y, 0.001]}>
              <LabRoom world={world} />
              <Cube size={world.cube.size} position={[world.cube.x, world.cube.y, world.cube.z]} />
            </group>
          </group>
          <mesh receiveShadow position-z={-0.002}>
            <planeGeometry args={[14, 14]} />
            <shadowMaterial color={COLORS.pine} opacity={0.26} />
          </mesh>
        </group>
      </group>
      <NeuralLink position={SOMA} axons={axons} stage={stage} radius={0.0095} somaSize={0.088} speed={1.1} />
    </>
  )
}

function CameraRig({ stage }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  useFrame(({ pointer }) => {
    const [a, b, k] = shotAt(stage.p)
    from.fromArray(a.pos).lerp(temp.fromArray(b.pos), k)
    look.fromArray(a.look).lerp(temp.fromArray(b.look), k)
    const wide = size.width >= 900
    const [side, distance, lift] = a.tall.map((v, i) => MathUtils.lerp(v, b.tall[i], k))
    if (!wide) look.x += side
    const back = wide ? clamp(1.75 / (size.width / size.height), 1, 1.5) : distance
    from.sub(look).multiplyScalar(back).add(look)
    if (!stage.calm) from.x += pointer.x * 0.06
    camera.position.copy(from)
    camera.lookAt(look)
    const { width: w, height: h } = size
    camera.setViewOffset(w, h, wide ? -w * 0.2 : 0, wide ? 0 : h * lift, w, h)
  })
  return null
}

export default function LandingScene({ stage, onReady }) {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.75]}
      camera={{ fov: 32, near: 0.05, far: 40, position: SHOTS[0].pos }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      // Pointer position comes from the whole page, because text lies above the canvas.
      eventSource={document.getElementById('root')}
      eventPrefix="client"
    >
      <Studio extent={3.4} />
      <CameraRig stage={stage} />
      <Suspense fallback={null}>
        <Performer stage={stage} />
        <Ready onReady={onReady} />
      </Suspense>
    </Canvas>
  )
}

function Ready({ onReady }) {
  useEffect(() => void onReady?.(), [onReady])
  return null
}
