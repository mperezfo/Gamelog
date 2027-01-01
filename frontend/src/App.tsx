import { useEffect, type ReactNode } from 'react'

import { QueryCache, QueryClient, useQueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes, useLocation } from 'react-router-dom'

import { errorMessage, isNotFound, isUnauthorised, UnreachableError } from './api/client'
import { AppShell } from './components/AppShell'
import { ErrorBoundary, RouteError } from './components/ErrorBoundary'
import { ContextMenuGuard } from './components/ContextMenuGuard'
import { NotFound } from './components/NotFound'
import { CrashProbe } from './components/SimulateCrash'
import { SimulationRoot } from './components/SimulationRoot'
import { Tooltips } from './components/Tooltips'
import { useReconnect } from './queries/useOffline'
import { useOfflineSync } from './queries/useOfflineSync'
import { queryKeys, survivesSignOut, trustedFromDevice } from './queries/queryKeys'
import { useSession } from './queries/useSession'
import { useSetupStatus } from './queries/useSetup'
import { isOffline } from './lib/connectivity'
import { debug } from './lib/console'
import { installConsoleHelpers } from './lib/consoleHelpers'
import { keepSmallCovers } from './lib/coverMemory'
import { isInstalled } from './lib/display'
import { ago } from './lib/format'
import { clearNotice } from './lib/notice'
import { clearOfflineCache, persistOptions } from './lib/offlineCache'
import { clearImageCache } from './lib/serviceWorker'
import { AcceptInvite } from './pages/AcceptInvite'
import { Account } from './pages/Account'
import { Admin } from './pages/Admin'
import { Dashboard } from './pages/Dashboard'
import { GameDetail } from './pages/GameDetail'
import { GamesPage } from './pages/GamesPage'
import { LookupPage } from './pages/LookupPage'
import { Login } from './pages/Login'
import { Setup } from './pages/Setup'
import { Stats } from './pages/Stats'
import { ThemeProvider } from './theme/ThemeProvider'

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // The session ended elsewhere: asked about again, it is gone, and the
    // login screen shows (see useSession). Not after a failed save, whose
    // form would go with it.
    onError: (error) => {
      if (isUnauthorised(error)) void queryClient.invalidateQueries({ queryKey: queryKeys.session, exact: true })
    },
  }),
  defaultOptions: {
    // Asked even when the device says it has no network: it can be wrong, and
    // what counts is whether the server answers (see lib/connectivity.ts).
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      // Data only changes when the user edits it, so there is no need to
      // revalidate on window focus. The installed app stays open for days,
      // with no way to reload it, and may have been left behind by an edit
      // on another device.
      refetchOnWindowFocus: isInstalled(),
      staleTime: 30_000,
      // Three times, after 1, 3 and 5 seconds: if the server cannot be reached
      // by then, the app goes offline (see lib/connectivity.ts). While offline,
      // requests are not retried: the app shows what it has and checks the
      // server regularly (see useHealth). There is also no use in asking again
      // for what does not exist, or after the session has ended.
      retry: (failureCount, error) =>
        !(error instanceof UnreachableError && isOffline()) &&
        !isNotFound(error) &&
        !isUnauthorised(error) &&
        failureCount < 3,
      retryDelay: (failureCount) => (failureCount === 0 ? 1_000 : 2_000),
    },
  },
})

installConsoleHelpers(queryClient)

/** A data router, for the one thing only it does: holding back the
 * browser's own Back while a form has unsaved changes (see
 * UnsavedChangesProvider). Every address goes to Gate, whose own `<Routes>`
 * still decide what is on screen. */
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <>
        <Gate />
        {import.meta.env.DEV && <CrashProbe part="app" />}
      </>
    ),
    errorElement: <RouteError />,
  },
])

/** Says in the console what the copy on the device brought back, and how
 * old it is: nothing when there was none. A debug line, since it happens on
 * every page load. */
function logRestoredCopy() {
  // Only those with data: a screen already asking the server for its own
  // has a query too, with no data yet.
  const queries = queryClient
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.dataUpdatedAt > 0)
  if (queries.length === 0) return
  const games = queryClient.getQueryData<unknown[]>(queryKeys.library)
  const saved = Math.max(...queries.map((query) => query.state.dataUpdatedAt))
  debug('Loaded the data saved on this device', {
    ...(games ? { games: games.length } : {}),
    saved: ago(saved),
  })
}

export default function App() {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      // The copy restored from the device only stands in until the server
      // answers. Even the session and setup queries, which never go stale on
      // their own, are asked again. All but IGDB's release dates, which are
      // kept for a day on purpose (see useIgdbReleaseDates).
      onSuccess={() => {
        logRestoredCopy()
        void queryClient.invalidateQueries({ predicate: (query) => !trustedFromDevice(query) })
      }}
    >
      <ThemeProvider>
        <RouterProvider router={router} />
        <Tooltips />
        <ContextMenuGuard />
      </ThemeProvider>
    </PersistQueryClientProvider>
  )
}

/**
 * Decides which of the four screens the application is showing.
 *
 * What to show follows entirely from whether the deployment is set up and who
 * is signed in; once past that, the routes below decide which view of the
 * signed-in account's own screens is on.
 */
function Gate() {
  const setup = useSetupStatus()
  const session = useSession()
  const queryClient = useQueryClient()
  const { pathname } = useLocation()
  useReconnect()

  // Nobody signed in, after signing out or because the server ended the
  // session (it expired, or the password was changed elsewhere): what the
  // account read goes, from memory and from the copy on the device, and so
  // does the notice showing: whoever signs in next finds none of it. In an
  // effect, once the screens that read it are gone: removed while they were
  // still there, a query would be asked again at once and fail.
  useEffect(() => {
    if (session.data !== null) return
    queryClient.removeQueries({ predicate: (query) => !survivesSignOut(query) })
    clearNotice()
    void clearOfflineCache()
    void clearImageCache()
    void keepSmallCovers([])
  }, [session.data, queryClient])

  // An invite link needs neither the setup nor a session: it is how an
  // account gets its first one.
  if (pathname === '/invite') {
    return <AcceptInvite />
  }

  // Restoring the copy on the device takes a moment on every page load,
  // too short to be worth a word: the canvas stays empty unless it drags on.
  if (setup.isPending || session.isPending) {
    return (
      <Centred>
        <span className="appear-late block">Loading…</span>
      </Centred>
    )
  }

  // If even the setup check failed, the API is not answering at all: nothing
  // below would work, and saying so beats a login form that cannot log in.
  // Unless there is a copy of it from an earlier visit, which is all the
  // offline mode needs.
  if (setup.isError && !setup.data) {
    return (
      <Centred>
        <span className="text-ink">Gamelog cannot reach the server.</span>
        <span className="mt-1 block">{errorMessage(setup.error)}</span>
        {import.meta.env.DEV && (
          <span className="mt-3 block">
            The backend may not be running.{' '}
            <code className="rounded-[3px] bg-sunken px-1 py-0.5 text-ink-muted">./dev backend</code> starts it.
          </span>
        )}
      </Centred>
    )
  }

  if (setup.data?.pending) {
    return (
      <OnlyAt path="/setup">
        <Setup adminUsername={setup.data.admin_username} />
      </OnlyAt>
    )
  }

  if (!session.data) {
    return (
      <OnlyAt path="/login">
        <Login />
      </OnlyAt>
    )
  }

  const screens = (
    <AppShell user={session.data}>
      <ErrorBoundary>
        {import.meta.env.DEV && <CrashProbe part="page" />}
        {session.data.is_admin ? (
          <OnlyAt path="/">
            <Admin admin={session.data} />
          </OnlyAt>
        ) : (
          <UserRoutes />
        )}
      </ErrorBoundary>
    </AppShell>
  )
  return import.meta.env.DEV ? <SimulationRoot>{screens}</SimulationRoot> : screens
}

/** A screen with an address of its own, which any other address goes to
 * while it is the one to show. The address replaces the one opened, so that
 * Back does not lead to it again. */
function OnlyAt({ path, children }: { path: string; children: ReactNode }) {
  const { pathname } = useLocation()
  return pathname === path ? children : <Navigate to={path} replace />
}

/** On to the guide's address, and to the section of it that was asked for. */
function GuideMoved() {
  return <Navigate to={{ pathname: '/account/guide', hash: useLocation().hash }} replace />
}

/** The routes a regular account can reach: its library, its stats, and its own account. */
function UserRoutes() {
  useOfflineSync()

  return (
    <Routes>
      <Route path="/" element={<Dashboard />} />
      <Route path="/stats" element={<Stats />} />
      <Route path="/games" element={<GamesPage />} />
      <Route path="/games/:id" element={<GameDetail />} />
      {/* Keyed by kind: the same component on another route would
          otherwise keep its state, such as an open form, from one list to
          the next. */}
      <Route path="/genres" element={<LookupPage key="genres" kind="genres" title="Genres" />} />
      <Route path="/developers" element={<LookupPage key="developers" kind="developers" title="Developers" />} />
      <Route path="/publishers" element={<LookupPage key="publishers" kind="publishers" title="Publishers" />} />
      <Route path="/platforms" element={<LookupPage key="platforms" kind="platforms" title="Platforms" />} />
      <Route path="/account" element={<Account />} />
      <Route path="/account/:group" element={<Account />} />
      {/* Where the guide used to be, for a link kept from then. */}
      <Route path="/guide" element={<GuideMoved />} />
      {/* Where signing in, or setting the app up, leaves the address. */}
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/setup" element={<Navigate to="/" replace />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}

/** The whole viewport, with one quiet paragraph in the middle of it. */
function Centred({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <p className="max-w-85 text-[13px] leading-relaxed text-ink-muted">{children}</p>
    </div>
  )
}
