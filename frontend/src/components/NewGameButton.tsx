import { COMMANDS } from '../commands/catalogue'
import { useCommand, useKeyHint } from '../commands/registry'
import { useGameModal } from '../hooks/useGameModal'
import { useOffline } from '../queries/useOffline'
import { Button } from './Button'
import { PlusIcon } from './icons'

/** Opens the panel for a new game, and so does N. One per page: the button
 * is what binds the key. Off while offline, when the game could not be
 * saved. `short` leaves it in "New" on a phone, for a toolbar with little
 * room. */
export function NewGameButton({ className, short = false }: { className?: string; short?: boolean }) {
  const modal = useGameModal()
  const offline = useOffline()
  useCommand(COMMANDS.newGame, { run: modal.openNew, enabled: !offline })
  const key = useKeyHint(COMMANDS.newGame)

  return (
    <Button
      variant="primary"
      className={className}
      onClick={modal.openNew}
      disabled={offline}
      data-tooltip="Create a game"
      {...key}
    >
      <PlusIcon className="-ml-0.75 size-4" />
      <span>
        New<span className={short ? 'max-sm:sr-only' : undefined}> game</span>
      </span>
    </Button>
  )
}
