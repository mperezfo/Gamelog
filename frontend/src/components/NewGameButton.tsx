import { COMMANDS } from '../commands/catalogue'
import { useCommand, useKeyHint } from '../commands/registry'
import { useGameModal } from '../hooks/useGameModal'
import { useOffline } from '../queries/useOffline'
import { Button } from './Button'
import { PlusIcon } from './icons'

/** Opens the panel for a new game, and so does N, unless a panel is open
 * already. One per page: the button is what binds the key. Off while
 * offline, when the game could not be saved. */
export function NewGameButton({ className }: { className?: string }) {
  const modal = useGameModal()
  const offline = useOffline()
  useCommand(COMMANDS.newGame, { run: modal.openNew, enabled: !offline && !modal.game && !modal.creating })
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
      <PlusIcon className="size-4" />
      New game
    </Button>
  )
}
