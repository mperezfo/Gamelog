import { Component, type ReactNode } from 'react'
import { useLocation, useRouteError } from 'react-router-dom'

import { CrashScreen } from './CrashScreen'

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * The one thing standing between a bug in a deeply nested component and a
 * blank page: without this, an uncaught render error unmounts the whole
 * React tree and leaves nothing on screen until a manual reload. Around the
 * pages only, so that the sidebar stays usable beside it.
 */
class Boundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  render() {
    if (this.state.error) return <CrashScreen error={this.state.error} />
    return this.props.children
  }
}

/** Boundary, started over on every other page: going elsewhere from the
 * sidebar leaves behind a page that failed. */
export function ErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <Boundary key={pathname}>{children}</Boundary>
}

/** What the router shows when something outside the pages fails, such as
 * the sidebar or a game's panel: the whole screen. */
export function RouteError() {
  return <CrashScreen error={useRouteError()} fill />
}
