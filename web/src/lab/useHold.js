import { useCallback, useEffect, useRef } from 'react'

/** Pointer and keyboard handlers for a button that repeats while it is held. */
export function useHold(onStart, onEnd) {
  const held = useRef(false)
  const start = useCallback(() => {
    if (held.current) return
    held.current = true
    onStart()
  }, [onStart])
  const end = useCallback(() => {
    if (!held.current) return
    held.current = false
    onEnd?.()
  }, [onEnd])
  useEffect(() => {
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('blur', end)
      end()
    }
  }, [end])
  return {
    onPointerDown: (e) => {
      if (e.button) return
      e.currentTarget.setPointerCapture?.(e.pointerId)
      start()
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onKeyDown: (e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), start()),
    onKeyUp: end,
    onBlur: end,
    onContextMenu: (e) => e.preventDefault(),
  }
}
