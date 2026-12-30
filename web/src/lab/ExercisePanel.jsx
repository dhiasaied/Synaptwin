import gsap from 'gsap'
import { useEffect, useRef } from 'react'
import { useAccount } from '../lib/useAccount.js'
import { useLab } from '../lib/useLab.js'
import { Icon } from './Icon.jsx'

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

function List({ course, results, start, online }) {
  const next = course.find((e) => !results[e.id])?.id
  return (
    <>
      <h2 id="exercise-title">Exercises</h2>
      <p className="fine">{Object.keys(results).length} of {course.length} done. They build on each other, but you can start anywhere.</p>
      <ol className="exercise-list">
        {course.map((e) => {
          const result = results[e.id]
          return (
            <li key={e.id} data-done={!!result} data-next={e.id === next}>
              <button type="button" disabled={!online} onClick={() => start(e.id)}>
                <span className="bead">{result && <Icon name="check" size={13} />}</span>
                <span>
                  <strong>{e.title}</strong>
                  <small>{result ? `Best ${clock(result.best_seconds)}` : `${e.skill}, about ${e.minutes} min`}</small>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </>
  )
}

function Active({ exercise, live, course, start, leave }) {
  const bar = useRef()
  const list = useRef()
  useEffect(() => {
    gsap.to(bar.current, { scaleX: live.complete ? 1 : live.progress, duration: 0.25, ease: 'power1.out', overwrite: true })
  }, [live.progress, live.complete])
  useEffect(() => {
    if (!live.step) return
    const bead = list.current?.children[live.step - 1]?.querySelector('.bead')
    if (bead) gsap.fromTo(bead, { scale: 2.1 }, { scale: 1, duration: 0.7, ease: 'elastic.out(1, 0.45)' })
  }, [live.step])
  const following = course[course.findIndex((e) => e.id === exercise.id) + 1]
  const step = exercise.steps[live.step]
  return (
    <>
      <h2 id="exercise-title">{exercise.title}</h2>
      <p className="lesson">{exercise.lesson}</p>
      <ol className="steps" ref={list}>
        {exercise.steps.map((s, i) => (
          <li key={s.text} data-state={i < live.step ? 'done' : i === live.step ? 'now' : 'later'} aria-current={i === live.step ? 'step' : undefined}>
            <span className="bead">{i < live.step && <Icon name="check" size={13} />}</span>
            <div>
              <p>{s.text}</p>
              {i === live.step && (
                <details key={s.text}>
                  <summary>Hint</summary>
                  <p>{s.hint}</p>
                </details>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="feedback">
        <div className="bar"><span ref={bar} /></div>
        <p>{live.complete ? 'Exercise complete. Well done.' : live.message || 'Ready.'}</p>
        <p className="fine">{clock(live.elapsed)} elapsed, {live.contacts} {live.contacts === 1 ? 'contact' : 'contacts'}</p>
      </div>
      <p className="sr-only" role="status">{live.complete ? 'Exercise complete.' : `Step ${live.step + 1}: ${step.text}`}</p>
      <div className="exercise-actions">
        {live.complete && following && <button type="button" className="button" onClick={() => start(following.id)}>Next: {following.title}</button>}
        {live.complete && !following && <p>You finished the whole course.</p>}
        <button type="button" className="chip" onClick={leave}>{live.complete ? 'All exercises' : 'Leave exercise'}</button>
      </div>
    </>
  )
}

export function ExercisePanel({ course, problem }) {
  const live = useLab((s) => s.exercise)
  const online = useLab((s) => s.status === 'online' && !!s.state)
  const send = useLab((s) => s.send)
  const finished = useLab((s) => (s.celebration?.kind === 'complete' ? s.celebration.at : 0))
  const results = useAccount((s) => s.user?.results) ?? {}
  const refresh = useAccount((s) => s.check)
  useEffect(() => void (finished && refresh()), [finished, refresh])

  const start = (id) => send('exercise_start', { exercise: id })
  const exercise = live && course?.find((e) => e.id === live.id)
  return (
    <section className="panel exercises" aria-labelledby="exercise-title">
      {!course ? <p>{problem || 'Loading exercises…'}</p>
        : exercise ? <Active {...{ exercise, live, course, start }} leave={() => send('exercise_stop')} />
        : <List {...{ course, results, start, online }} />}
    </section>
  )
}
