import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import '../styles/lab.css'
import { Brand } from '../components/Brand.jsx'
import { ArmPanel } from '../lab/ArmPanel.jsx'
import { DrivePad } from '../lab/DrivePad.jsx'
import { ExercisePanel } from '../lab/ExercisePanel.jsx'
import { SensorPanel } from '../lab/SensorPanel.jsx'
import { Connection, LastAnswer, PowerBar } from '../lab/StageBar.jsx'
import { api } from '../lib/api.js'
import { useAccount } from '../lib/useAccount.js'
import { useLab } from '../lib/useLab.js'
import LabScene from '../scene/LabScene.jsx'
import { SceneBoundary } from '../scene/SceneBoundary.jsx'

const TABS = [['exercise', 'Exercise'], ['drive', 'Drive'], ['arm', 'Arm'], ['sensors', 'Sensors']]
const CAMERAS = [['orbit', 'Room'], ['follow', 'Follow'], ['top', 'Top']]

function TimeLeft() {
  const hello = useLab((s) => s.hello)
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 10_000)
    return () => clearInterval(timer)
  }, [])
  if (!hello) return null
  const minutes = Math.max(0, Math.ceil((hello.remaining - (Date.now() - hello.at) / 1000) / 60))
  return <span className="time-left">{minutes} min left</span>
}

export default function Lab() {
  const navigate = useNavigate()
  const { user, check, signOut } = useAccount()
  const { open, close } = useLab()
  const live = useLab((s) => s.exercise)
  const [course, setCourse] = useState(null)
  const [problem, setProblem] = useState('')
  const [tab, setTab] = useState('exercise')
  const [view, setView] = useState({ camera: 'orbit', lidar: true, link: true })

  useEffect(() => {
    open()
    api.exercises().then(setCourse, (e) => setProblem(e.message))
    return close
  }, [open, close])

  const step = live && !live.complete ? course?.find((e) => e.id === live.id)?.steps[live.step] : null
  const toggle = (key) => setView((v) => ({ ...v, [key]: !v[key] }))

  return (
    <div className="lab" data-tab={tab}>
      <header className="lab-head">
        <Brand />
        <TimeLeft />
        <span className="who">{user.name}</span>
        <button type="button" className="chip" onClick={() => signOut().then(() => navigate('/'))}>Sign out</button>
      </header>

      <main>
        <h1 className="sr-only">Robotics lab</h1>
        <div className="viewport">
          <SceneBoundary>
            <LabScene view={view} marker={step?.marker} />
          </SceneBoundary>
          <div className="view-tools">
            <div className="switch" role="group" aria-label="Camera">
              {CAMERAS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={view.camera === id} onClick={() => setView((v) => ({ ...v, camera: id }))}>{label}</button>
              ))}
            </div>
            <button type="button" className="chip" aria-pressed={view.lidar} onClick={() => toggle('lidar')}>Lidar</button>
            <button type="button" className="chip" aria-pressed={view.link} onClick={() => toggle('link')}>Nerves</button>
          </div>
          <Connection onSignIn={check} />
        </div>
        <div className="stage-bar">
          <PowerBar />
          <LastAnswer />
        </div>

        <ExercisePanel course={course} problem={problem} />
        <div className="side">
          <DrivePad />
          <ArmPanel />
        </div>
        <SensorPanel />
      </main>

      <nav className="tabs" aria-label="Lab panels">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>
    </div>
  )
}
