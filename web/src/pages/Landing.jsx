import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import '../styles/landing.css'
import { Brand } from '../components/Brand.jsx'
import { api } from '../lib/api.js'
import { fire } from '../lib/impulses.js'
import { useAccount } from '../lib/useAccount.js'
import { SceneBoundary } from '../scene/SceneBoundary.jsx'

gsap.registerPlugin(ScrollTrigger)
const LandingScene = lazy(() => import('../scene/LandingScene.jsx'))
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const JOINTS = [
  ['base_yaw', 'Base', 'turns the whole arm left and right'],
  ['shoulder', 'Shoulder', 'leans the arm out over the floor'],
  ['elbow', 'Elbow', 'folds the forearm'],
  ['wrist', 'Wrist', 'aims the tool'],
  ['gripper', 'Gripper', 'opens and closes on objects'],
]

/** Maps scrolling to a fractional section index in `stage.p`, and reveals text as it arrives. */
function useScrollStory(root, stage) {
  useLayoutEffect(() => {
    const quiet = calm()
    stage.calm = quiet
    const lenis = quiet ? null : new Lenis({ lerp: 0.11, anchors: true })
    const raf = (time) => lenis?.raf(time * 1000)
    lenis?.on('scroll', ScrollTrigger.update)
    gsap.ticker.add(raf)
    gsap.ticker.lagSmoothing(0)
    if (import.meta.env.DEV) window.__lenis = lenis

    const context = gsap.context(() => {
      const sections = gsap.utils.toArray('[data-shot]')
      const passed = sections.map((_, i) => (i === 0 ? 1 : 0))
      const glide = gsap.quickTo(stage, 'p', { duration: quiet ? 0.01 : 0.7, ease: 'power2.out' })
      sections.slice(1).forEach((section, i) => {
        const set = (self) => {
          passed[i + 1] = self.progress
          glide(passed.reduce((a, b) => a + b, -1))
        }
        ScrollTrigger.create({ trigger: section, start: 'top 85%', end: 'top 20%', onUpdate: set, onRefresh: set })
      })
      if (quiet) return
      sections.slice(1).forEach((section) => {
        gsap.from(section.querySelectorAll('[data-rise]'), {
          y: 36, autoAlpha: 0, duration: 0.8, ease: 'power3.out', stagger: 0.07,
          scrollTrigger: { trigger: section, start: 'top 60%' },
        })
      })
      gsap.from('.hero [data-rise]', { y: 28, autoAlpha: 0, duration: 0.9, ease: 'power3.out', stagger: 0.09, delay: 0.15 })
    }, root)

    return () => {
      context.revert()
      gsap.ticker.remove(raf)
      lenis?.destroy()
    }
  }, [root, stage])
}

function JointList({ stage }) {
  const [active, setActive] = useState(null)
  const timer = useRef()
  const choose = (name) => {
    clearInterval(timer.current)
    setActive(name)
    stage.focus = name
    if (!name) return
    fire(name)
    timer.current = setInterval(() => fire(name), 700)
  }
  useEffect(() => () => {
    clearInterval(timer.current)
    stage.focus = null
  }, [stage])
  return (
    <ul className="joints" onPointerLeave={() => choose(null)}>
      {JOINTS.map(([name, label, text]) => (
        <li key={name} data-rise>
          <button
            type="button" aria-pressed={active === name}
            onPointerEnter={(e) => e.pointerType === 'mouse' && choose(name)}
            onFocus={(e) => e.target.matches(':focus-visible') && choose(name)}
            onBlur={() => choose(null)}
            onClick={() => choose(active === name && stage.focus !== name ? null : name)}
          >
            <strong>{label}</strong> <span>{text}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

const LIMIT = 0.6
function LimitDemo({ stage }) {
  const [asked, setAsked] = useState(2.4)
  const [answer, setAnswer] = useState(null)
  const send = () => {
    const applied = Math.min(asked, LIMIT)
    const clamped = asked > LIMIT
    setAnswer({ asked, applied, clamped })
    fire('wheels', clamped ? 'clamped' : 'accepted')
    gsap.killTweensOf(stage, 'wheel')
    gsap.timeline()
      .to(stage, { wheel: applied, duration: 0.5, ease: 'power1.out', delay: 0.5 })
      .to(stage, { wheel: 0, duration: 0.6, ease: 'power1.in' }, '+=1.4')
  }
  return (
    <div className="limit-demo" data-rise>
      <label htmlFor="ask">
        Ask for a speed <output>{asked.toFixed(1)} m/s</output>
      </label>
      <input id="ask" type="range" min="0.1" max="3" step="0.1" value={asked} onChange={(e) => setAsked(Number(e.target.value))} />
      <button className="button" type="button" onClick={send}>Send command</button>
      <p className="limit-answer" role="status">
        {!answer ? 'Try to drive faster than the robot allows.'
          : answer.clamped ? `You asked for ${answer.asked.toFixed(1)} m/s. The robot gets ${answer.applied.toFixed(1)} m/s, and you are told why.`
          : `${answer.applied.toFixed(1)} m/s is within the limit, so it passes unchanged.`}
      </p>
      <p className="fine">This demo runs in the page. In the lab, the same rule runs on the server.</p>
    </div>
  )
}

function Course() {
  const [items, setItems] = useState(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    api.exercises().then(setItems, (e) => setProblem(e.message))
  }, [])
  useEffect(() => void (items && ScrollTrigger.refresh()), [items])
  if (problem) return <p className="course-problem">The exercise list could not be loaded. {problem}</p>
  return (
    <ol className="course">
      {(items ?? Array.from({ length: 8 })).map((e, i) => (
        <li key={e?.id ?? i} aria-busy={!e}>
          {e && (
            <>
              <span className="course-skill">{e.skill}</span>
              <h3>{e.title}</h3>
              <p>{e.steps[0].text}</p>
              <span className="course-time">{e.steps.length} steps, about {e.minutes} min</span>
            </>
          )}
        </li>
      ))}
    </ol>
  )
}

export function Landing() {
  const root = useRef()
  const [stage] = useState(() => ({ p: 0, link: 1, focus: null, wheel: 0, calm: false }))
  const [ready, setReady] = useState(false)
  const onReady = useCallback(() => setReady(true), [])
  const user = useAccount((s) => s.user)
  useScrollStory(root, stage)
  const door = user ? '/lab' : '/signup'

  return (
    <div className="landing" ref={root}>
      <div className="stage" data-ready={ready} aria-hidden="true">
        <SceneBoundary>
          <Suspense fallback={null}>
            <LandingScene stage={stage} onReady={onReady} />
          </Suspense>
        </SceneBoundary>
      </div>

      <header className="site-head">
        <Brand />
        <nav aria-label="Main">
          <a className="nav-link" href="#how">How it works</a>
          <a className="nav-link" href="#course">Exercises</a>
          <Link className="button small" to={user ? '/lab' : '/signin'}>{user ? 'Open the lab' : 'Sign in'}</Link>
        </nav>
      </header>

      <main>
        <section className="hero" data-shot>
          <div className="words">
            <h1 data-rise>Learn on the twin. Master the robot.</h1>
            <p className="lead" data-rise>
              A robotics lab in your browser. Drive a simulated robot, read its sensors and work through guided exercises, with no hardware to buy.
            </p>
            <div className="actions" data-rise>
              <Link className="button big" to={door}>Open the lab</Link>
              <a className="text-link" href="#how">See how it works</a>
            </div>
          </div>
        </section>

        <section id="how" data-shot>
          <div className="words">
            <h2 data-rise>Every joint answers to you</h2>
            <p data-rise>Each command travels to one part of the robot, and you see that part respond. Choose a joint to send it an impulse.</p>
            <JointList stage={stage} />
          </div>
        </section>

        <section data-shot>
          <div className="words">
            <h2 data-rise>One model, two bodies</h2>
            <p data-rise>
              SYN-1 is described by a single URDF file, the standard robot description in ROS. Your browser draws it, and the simulator reads its joints,
              lengths and limits from the same file.
            </p>
            <p data-rise>So what you learn on the twin is written in the language real robots use.</p>
          </div>
        </section>

        <section data-shot>
          <div className="words">
            <h2 data-rise>See what the robot senses</h2>
            <p data-rise>
              A lidar sweeps 136 rays across the room, ten times a second. Read distances, position, speed and joint angles live, and learn to trust the
              numbers when the view misleads you.
            </p>
            <p className="fine" data-rise>The scan shown here is computed from the lab map.</p>
          </div>
        </section>

        <section data-shot>
          <div className="words">
            <h2 data-rise>Mistakes are safe here</h2>
            <p data-rise>
              Your browser never talks to ROS directly. A gateway checks who you are, inspects every command and keeps it inside the robot's limits. Each
              learner gets a private simulation.
            </p>
            <LimitDemo stage={stage} />
          </div>
        </section>

        <section className="course-section" id="course" data-shot>
          <div className="course-inner">
            <h2 data-rise>Eight exercises, from first move to full task</h2>
            <p data-rise>Clear steps, a hint when you want one, and feedback measured from the robot itself.</p>
            <Course />
          </div>
        </section>

        <section className="finale" data-shot>
          <div className="words">
            <h2 data-rise>The robot is ready when you are</h2>
            <p data-rise>Create an account with an email and a password. Your progress is saved after every exercise.</p>
            <div className="actions" data-rise>
              <Link className="button big" to={door}>Open the lab</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-foot">
        <Brand />
        <p>Built for Brain Train, to make robotics practice possible without a robot on the desk. Every robot and sensor value on this site is simulated.</p>
      </footer>
    </div>
  )
}
