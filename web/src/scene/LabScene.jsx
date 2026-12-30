import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import gsap from 'gsap'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { MathUtils, Vector3 } from 'three'
import { fire } from '../lib/impulses.js'
import { COLORS } from '../lib/palette.js'
import { playback } from '../lib/useLab.js'
import { Cube, LabRoom } from './LabRoom.jsx'
import { LidarFan } from './LidarFan.jsx'
import { Marker } from './Marker.jsx'
import { NeuralLink } from './NeuralLink.jsx'
import { HOME, poseRobot, useRobotCopy, useRobotFiles } from './robotModel.js'
import { Studio } from './Studio.jsx'

const CENTRE = [0, 0, 0]
const SOMA = [-3.35, 1.5, 0.4]
const FADE = [1.25, 2.1]
const TYRE = 0.08
const HALF_TRACK = 0.19

/** The robot exactly as the gateway reports it. Nothing here predicts or simulates. */
function LiveRobot({ body, view, marker }) {
  const { world } = useRobotFiles()
  const robot = useRobotCopy()
  const cube = useRef()
  const fan = useRef()
  const memory = useRef({ last: null, left: 0, right: 0, sense: 0 })
  const link = useRef({ link: 0 })

  const axons = useMemo(
    () => [
      { channel: 'wheels', anchor: robot.links.base_link, offset: [-0.12, 0.17, 0.12], side: [-0.12, 0.2, -0.1], bow: 0.2 },
      { channel: 'arm', anchor: robot.joints.elbow, offset: [0, 0, 0.03], side: [-0.1, 0.35, 0], bow: 0.28 },
      { channel: 'gripper', anchor: robot.links.wrist_link, offset: [0, 0, 0.03], side: [-0.05, 0.42, 0.1], bow: 0.34 },
      { channel: 'lidar', anchor: robot.links.lidar_link, offset: [0, 0, 0.02], side: [0.02, 0.25, 0.12], bow: 0.12 },
    ],
    [robot],
  )

  useEffect(() => {
    const tween = gsap.to(link.current, { link: view.link ? 1 : 0, duration: 1.4, ease: 'power2.inOut' })
    return () => tween.kill()
  }, [view.link])

  useFrame((_, delta) => {
    const s = playback.sample(performance.now() / 1000)
    if (!s) {
      body.current.position.set(world.spawn.x, world.spawn.y, 0)
      poseRobot(robot, HOME)
      return
    }
    const { x, y, yaw } = s.pose
    body.current.position.set(x, y, 0)
    body.current.rotation.z = yaw
    poseRobot(robot, s.joints)

    // Wheel angles are drawn from the reported motion: the gateway does not send them.
    const m = memory.current
    if (m.last) {
      const forward = (x - m.last.x) * Math.cos(yaw) + (y - m.last.y) * Math.sin(yaw)
      const turn = MathUtils.euclideanModulo(yaw - m.last.yaw + Math.PI, 2 * Math.PI) - Math.PI
      if (Math.abs(forward) < 0.2) {
        m.left += (forward - turn * HALF_TRACK) / TYRE
        m.right += (forward + turn * HALF_TRACK) / TYRE
      }
    }
    m.last = { x, y, yaw }
    robot.setJointValue('wheel_left_joint', m.left)
    robot.setJointValue('wheel_right_joint', m.right)

    cube.current.position.fromArray(s.cube.position)
    cube.current.rotation.z = s.cube.yaw
    if (view.lidar) fan.current?.update(s.lidar.ranges)
    m.sense += delta
    if (m.sense > 1.6 && s.powered) {
      m.sense = 0
      fire('lidar', 'sense')
    }
  })

  return (
    <>
      <group rotation-x={-Math.PI / 2}>
        <LabRoom world={world} />
        <group ref={body}>
          <primitive object={robot} />
          {view.lidar && (
            <group position={[0.14, 0, 0.2]}>
              <LidarFan ref={fan} opacity={0.1} dot={0.016} />
            </group>
          )}
          {marker?.kind === 'tool' && <Marker marker={marker} world={world} />}
        </group>
        <group ref={cube}>
          <Cube size={world.cube.size} />
          {marker?.kind === 'cube' && <Marker marker={marker} world={world} />}
        </group>
        {(marker?.kind === 'pad' || marker?.kind === 'stand') && <Marker marker={marker} world={world} />}
        <mesh receiveShadow position-z={-0.004}>
          <planeGeometry args={[16, 16]} />
          <shadowMaterial color={COLORS.pine} opacity={0.2} />
        </mesh>
      </group>
      <NeuralLink position={SOMA} axons={axons} stage={link.current} radius={0.011} somaSize={0.2} speed={4.2} beads={22} fade={FADE} />
    </>
  )
}

const VIEWS = {
  follow: { back: 1.75, up: 1.15 },
  orbit: { position: [-0.4, 4.3, 5.4], target: [0, 0.1, 0.25] },
  top: { position: [0, 8.5, 0.02], target: [0, 0, 0] },
}
const goal = new Vector3()
const aim = new Vector3()

function CameraRig({ mode, body }) {
  const camera = useThree((s) => s.camera)
  const aspect = useThree((s) => s.size.width / s.size.height)
  const controls = useRef()
  const blend = useRef(0) // how strongly the follow camera holds on

  useEffect(() => {
    blend.current = 0
    if (mode === 'follow') {
      const tween = gsap.to(blend, { current: 1, duration: 1.4, ease: 'power2.inOut' })
      return () => tween.kill()
    }
    const { position, target } = VIEWS[mode]
    // Whole room in view, whatever the shape of the canvas.
    const far = Math.max(1, 1.42 / aspect)
    const timeline = gsap
      .timeline({ defaults: { duration: 1.2, ease: 'power3.inOut' }, onUpdate: () => controls.current?.update() })
      .to(camera.position, { x: position[0] * far, y: position[1] * far, z: position[2] * far }, 0)
      .to(controls.current.target, { x: target[0], y: target[1], z: target[2] }, 0)
    return () => timeline.kill()
  }, [mode, camera, aspect])

  useFrame((_, delta) => {
    if (mode !== 'follow' || !body.current) return
    const { position: p, rotation: r } = body.current
    const heading = r.z
    const { back, up } = VIEWS.follow
    const wide = Math.max(1, 1.15 / aspect)
    // Behind and slightly to the right, so the arm never hides the way ahead.
    const angle = heading + Math.PI - 0.5
    goal.set(p.x + back * wide * Math.cos(angle), up * wide, -(p.y + back * wide * Math.sin(angle)))
    aim.set(p.x + 0.25 * Math.cos(heading), 0.3, -(p.y + 0.25 * Math.sin(heading)))
    const k = 1 - Math.exp(-delta * 4.5 * blend.current)
    camera.position.lerp(goal, k)
    controls.current.target.lerp(aim, k)
    camera.lookAt(controls.current.target)
  })

  return (
    <OrbitControls
      ref={controls} enabled={mode !== 'follow'} enableDamping dampingFactor={0.08}
      minDistance={0.7} maxDistance={12} maxPolarAngle={1.5} target={CENTRE}
    />
  )
}

export default function LabScene({ view, marker }) {
  const body = useRef()
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.75]}
      camera={{ fov: 38, near: 0.05, far: 60, position: [-5, 4, 5.5] }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => gl.domElement.setAttribute('aria-hidden', 'true')}
    >
      <Studio extent={4.1} target={CENTRE} />
      <Suspense fallback={null}>
        <LiveRobot body={body} view={view} marker={marker} />
      </Suspense>
      <CameraRig mode={view.camera} body={body} />
    </Canvas>
  )
}
