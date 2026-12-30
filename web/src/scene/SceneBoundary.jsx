import { Component } from 'react'

const webgl = (() => {
  try {
    return typeof document !== 'undefined' && !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
})()

/** Keeps the page usable when 3D cannot start or a robot file is missing. */
export class SceneBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (webgl && !this.state.error) return this.props.children
    return (
      <div className="scene-problem" role="status">
        <p>{webgl ? 'The 3D view could not start.' : 'This browser has no WebGL 2, so the 3D view is off.'}</p>
        <p>{webgl ? 'Reload the page to try again.' : 'Turn on hardware acceleration, or open this page in another browser.'}</p>
      </div>
    )
  }
}
