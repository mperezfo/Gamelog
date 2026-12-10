import { Children, useEffect, useRef, useState, type ReactNode } from 'react'

import { Button } from './Button'
import { MoreIcon, XIcon } from './icons'

interface RowActionsProps {
  /** What the row is, for the dots' label ("Actions for PC"). */
  name: string
  disabled?: boolean
  /** The buttons, each an icon. */
  children: ReactNode
}

/**
 * A list row's few actions (rename, delete and the like), kept out of the
 * way until wanted. On a wider screen they show while the row is pointed at
 * or focused: the row needs `group`. A phone has no hover: there three dots
 * stand in for them, and a tap brings them out beside the dots, which turn
 * into a cross to put them away, as a tap anywhere else or choosing one of
 * them does.
 *
 * Coming out, the room for them opens, then they fade in; going, the other
 * way round.
 */
export function RowActions({ name, disabled = false, children }: RowActionsProps) {
  const [revealed, setRevealed] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!revealed) return
    function handlePress(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setRevealed(false)
    }
    document.addEventListener('pointerdown', handlePress)
    return () => document.removeEventListener('pointerdown', handlePress)
  }, [revealed])

  return (
    <div ref={rootRef} className="flex shrink-0 items-center">
      {/* The room for them opens and closes as they come and go, so that
          nothing beside them jumps: a grid column growing from nothing to
          their width. */}
      <div
        className={[
          'grid transition-[grid-template-columns] duration-200 ease-out motion-reduce:transition-none sm:grid-cols-[1fr]',
          revealed ? 'grid-cols-[1fr]' : 'grid-cols-[0fr] delay-150',
        ].join(' ')}
      >
        <div
          // Choosing one puts them away too.
          onClickCapture={() => setRevealed(false)}
          className={[
            // Room for the buttons' focus rings.
            '-m-0.5 flex min-w-0 items-center justify-end gap-0.5 p-0.5',
            'sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100',
          ].join(' ')}
        >
          {Children.map(children, (child) => (
            // On a box around each button: the button's own
            // `transition-colors`, for its hover, would take the place of
            // this one. Hidden, they are out of reach of a tap and of Tab
            // too, once they have faded.
            <span
              className={[
                'flex transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none',
                revealed ? 'visible opacity-100 delay-150' : 'invisible opacity-0',
                'sm:visible sm:opacity-100 sm:delay-0',
              ].join(' ')}
            >
              {child}
            </span>
          ))}
        </div>
      </div>
      <Button
        variant="ghost"
        className="px-2 sm:hidden"
        aria-label={revealed ? 'Hide the actions' : `Actions for ${name}`}
        aria-expanded={revealed}
        onClick={() => setRevealed((shown) => !shown)}
        disabled={disabled}
      >
        {/* The dots turn into the cross, and back. */}
        <span className="relative flex size-4">
          <span
            className={`absolute inset-0 flex transition-[opacity,rotate] duration-200 ease-out motion-reduce:transition-none ${revealed ? 'rotate-90 opacity-0' : 'opacity-100'}`}
          >
            <MoreIcon />
          </span>
          <span
            className={`absolute inset-0 flex transition-[opacity,rotate] duration-200 ease-out motion-reduce:transition-none ${revealed ? 'opacity-100' : '-rotate-90 opacity-0'}`}
          >
            <XIcon />
          </span>
        </span>
      </Button>
    </div>
  )
}
