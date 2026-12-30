import { Environment, Lightformer } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'

/** Softbox reflections and one shadow-casting key light. No image files are downloaded. */
export function Studio({ extent = 2, shadowSize = 2048, target = [0, 0, 0], intensity = 2.6 }) {
  const light = useRef()
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    const { target: aim } = light.current
    aim.position.set(...target)
    scene.add(aim)
    return () => void scene.remove(aim)
  }, [scene, target])
  return (
    <>
      <Environment resolution={256} environmentIntensity={0.75}>
        <color attach="background" args={['#c3d0d0']} />
        <Lightformer form="rect" intensity={3.2} position={[0, 5, 1]} rotation-x={Math.PI / 2} scale={[5, 3, 1]} />
        <Lightformer form="rect" intensity={2.4} position={[-5, 2, 2]} rotation-y={Math.PI / 2} scale={[4, 2.5, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[5, 1.5, -1]} rotation-y={-Math.PI / 2} scale={[1, 4, 1]} />
        <Lightformer form="rect" color="#0b2b2b" intensity={1} position={[0, 0.5, -6]} scale={[10, 1.4, 1]} />
      </Environment>
      <directionalLight
        ref={light}
        castShadow
        intensity={intensity}
        color="#fff6e8"
        position={[target[0] - extent * 0.9, extent * 2.2, target[2] + extent * 1.1]}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.012}
        shadow-radius={5}
      >
        <orthographicCamera attach="shadow-camera" args={[-extent, extent, extent, -extent, 0.1, extent * 6]} />
      </directionalLight>
    </>
  )
}
