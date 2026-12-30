// Copies the robot and the lab map from the ROS workspace, so the browser and Gazebo load the same files.
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = fileURLToPath(new URL('../../ros2_ws/src/', import.meta.url))
const out = fileURLToPath(new URL('../public/robot/', import.meta.url))
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
for (const dir of ['urdf', 'meshes']) cpSync(`${src}synaptwin_description/${dir}`, `${out}synaptwin_description/${dir}`, { recursive: true })
cpSync(`${src}synaptwin_sim/config/world.json`, `${out}world.json`)
console.log('robot files copied to public/robot')
