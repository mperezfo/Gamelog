import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'

import { errorMessage, isNotFound } from '../api/client'
import { GameForm } from '../components/GameForm'
import { Loading } from '../components/Loading'
import { GameNotFound } from '../components/NotFound'
import { Notice } from '../components/Notice'
import { PageContainer } from '../components/PageContainer'
import { PageHeader } from '../components/PageHeader'
import { useConsoleSummary } from '../hooks/useConsoleSummary'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { GAME_PARAM } from '../hooks/useGameModal'
import { usePhone } from '../hooks/usePhone'
import { useGame } from '../queries/useGames'
import { Emoji } from '../components/Emoji'

/**
 * A game's own page: what a search result, a bookmark or a shared link lands
 * on. Editing here is the same `GameForm` the slide-over uses, just with
 * nothing behind it to return to but the games table.
 */
export function GameDetail() {
  // Named "id" in the route for history's sake, but it is really a slug now
  // (or, for an old bookmark, still a numeric id: the API accepts either).
  const params = useParams<{ id: string }>()
  const navigate = useNavigate()

  // Opened on a phone, it is the panel over the games, as large as a page
  // and the same as from anywhere else. Not for one that is only turned
  // upright here, which would lose what has been changed.
  const [asPanel] = useState(usePhone())
  const game = useGame(params.id)
  useDocumentTitle(game.data?.title)
  useConsoleSummary(game.data ? String(game.data.id) : null, 'Showing a game', {
    title: game.data?.title ?? '',
    status: game.data?.status ?? '',
  })

  if (game.isPending) {
    return (
      <PageContainer>
        <Loading />
      </PageContainer>
    )
  }

  // Deleted elsewhere, even with a copy of it left here.
  if (isNotFound(game.error)) return <GameNotFound />

  // Any other failed refresh still leaves the copy it had to show, which is
  // the whole point while offline.
  if (!game.data) {
    return (
      <PageContainer>
        <Notice tone="error">{errorMessage(game.error)}</Notice>
      </PageContainer>
    )
  }

  if (asPanel) return <Navigate to={`/games?${GAME_PARAM}=${game.data.slug}`} replace />

  return (
    <PageContainer>
      <PageHeader title={<Emoji value={game.data.title} />} back="/games" className="mb-6" />
      <GameForm
        game={game.data}
        onSaved={() => navigate('/games')}
        onDeleted={() => navigate('/games')}
        onCancel={() => navigate('/games')}
      />
    </PageContainer>
  )
}
