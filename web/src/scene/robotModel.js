import { useMemo } from 'react'
import { suspend } from './suspend.js'
import { Color, Float32BufferAttribute, LoadingManager, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SRGBColorSpace } from 'three'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import URDFLoader from 'urdf-loader'
import { armFromUrdf } from '../lib/kinematics.js'

const BASE = '/robot'
const URDF = `${BASE}/synaptwin_description/urdf/syn1.urdf`

// Surface quality by URDF material name. The colours themselves come from the URDF.
const FINISH = {
  shell: { roughness: 0.32, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25 },
  graphite: { roughness: 0.42, metalness: 0.35 },
  signal: { roughness: 0.38, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.3 },
  rubber: { roughness: 0.88, metalness: 0 },
}

function finish(urdfMaterial) {
  const { r, g, b } = urdfMaterial.color
  const look = FINISH[urdfMaterial.name] ?? {}
  const Kind = look.clearcoat ? MeshPhysicalMaterial : MeshStandardMaterial
  return new Kind({ name: urdfMaterial.name, color: new Color().setRGB(r, g, b, SRGBColorSpace), ...look })
}

async function text(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url}`)
  return response.text()
}

async function loadRobot() {
  const [xml, worldText] = await Promise.all([text(URDF), text(`${BASE}/world.json`)])
  const manager = new LoadingManager()
  const ready = new Promise((resolve, reject) => {
    manager.onLoad = resolve
    manager.onError = (url) => reject(new Error(`Could not load ${url}`))
  })
  const stl = new STLLoader(manager)
  const loader = new URDFLoader(manager)
  loader.packages = { synaptwin_description: `${BASE}/synaptwin_description` }
  loader.loadMeshCb = (path, _manager, material, done) => {
    stl.load(path, (geometry) => {
      geometry.deleteAttribute('normal')
      const smooth = toCreasedNormals(geometry, 0.6)
      if (!smooth.getAttribute('uv')) smooth.setAttribute('uv', new Float32BufferAttribute(new Float32Array(smooth.attributes.position.count * 2), 2))
      done(new Mesh(smooth, material))
    })
  }
  const robot = loader.parse(xml)
  await ready
  const materials = {}
  robot.traverse((o) => {
    if (!o.isMesh) return
    o.castShadow = o.receiveShadow = true
    o.material = materials[o.material.name] ??= finish(o.material)
  })
  return { robot, arm: armFromUrdf(xml), world: JSON.parse(worldText) }
}

/** The URDF robot, its arm geometry and the lab map. Suspends while loading. */
export const useRobotFiles = () => suspend('robot', loadRobot)

/** A private copy of the robot, optionally in a single material. */
export function useRobotCopy(material) {
  const { robot } = useRobotFiles()
  return useMemo(() => {
    const copy = robot.clone()
    if (material) {
      copy.traverse((o) => {
        if (!o.isMesh) return
        o.material = material
        o.castShadow = o.receiveShadow = false
      })
    }
    return copy
  }, [robot, material])
}

/** Applies joint values in the format the gateway uses. */
export function poseRobot(robot, joints) {
  for (const name of ['base_yaw', 'shoulder', 'elbow', 'wrist']) robot.setJointValue(name, joints[name])
  robot.setJointValue('finger_left_joint', joints.gripper)
  robot.setJointValue('finger_right_joint', joints.gripper)
}

export const HOME = { base_yaw: 0, shoulder: -0.45, elbow: 2.2, wrist: 0.9, gripper: 0.035 }
