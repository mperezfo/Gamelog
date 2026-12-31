import { useLocation, useNavigate } from 'react-router-dom'

import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { Button } from './Button'
import { MessageScreen } from './MessageScreen'
import { PhoneHeader } from './PageHeader'

/** What shows at an address with no page: a mistyped one, or an old link. */
export function NotFound() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  useDocumentTitle('Page not found')

  return (
    <>
      <PhoneHeader title="Gamelog" />
      <MessageScreen
        title="Page not found"
        text={
          <>
            There is no page at <span className="text-ink">{pathname}</span>. The address may be mistyped or out of date.
          </>
        }
        actions={
          <Button variant="primary" onClick={() => navigate('/')}>
            Go to the dashboard
          </Button>
        }
      />
    </>
  )
}

/** The same, for the address of a game that is not in the library. */
export function GameNotFound() {
  const navigate = useNavigate()
  useDocumentTitle('Game not found')

  return (
    <>
      <PhoneHeader title="Gamelog" />
      <MessageScreen
        title="Game not found"
        text="It may have been deleted or renamed."
        actions={
          <Button variant="primary" onClick={() => navigate('/games')}>
            Go to the Games page
          </Button>
        }
      />
    </>
  )
}
