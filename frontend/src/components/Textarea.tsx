import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type Ref,
  type TextareaHTMLAttributes,
} from 'react'

import type { ContextMenuState } from '../hooks/useContextMenu'
import { hasLinks, splitLinks, type TextPart } from '../lib/links'
import { openInNewTab } from '../lib/newTab'
import { Emoji } from './Emoji'
import { LinkMenu } from './LinkMenu'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string
  /** Shows the web addresses written in it as links while it is not being
   * edited (see LinksView). */
  links?: boolean
}

/** A link of the links view, as the field under it finds it. */
interface FoundLink {
  index: number
  href: string
  text: string
}

/**
 * A labelled multi-line input, styled to match Field.
 *
 * It grows with what is typed in it, from `rows` lines up to its maximum
 * height, past which it scrolls, rather than showing the browser's resize
 * handle: that looks different in every browser and is hard to grab on a
 * phone.
 *
 * With `links`, the web addresses in it are links while it is not being
 * edited. The text is then drawn by a view laid over the field (see
 * LinksView), which lets every press through to the field: a click places
 * the caret, a right-click opens the browser's menu for a field, and a
 * selection is the field's own, as in any field. Only over a link does the
 * field do otherwise: the pointer becomes a hand, a click or a tap opens
 * the link in a new tab without starting to edit, and a right-click or a
 * long press opens the app's menu for a link (see LinkMenu).
 */
export function Textarea({
  label,
  links = false,
  className = '',
  spellCheck,
  onFocus,
  onBlur,
  ...props
}: TextareaProps) {
  const id = useId()
  const ref = useRef<HTMLTextAreaElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(false)
  const value = typeof props.value === 'string' ? props.value : ''
  const reading = links && !focused && hasLinks(value)
  const parts = reading ? splitLinks(value) : []

  const [hovered, setHovered] = useState<number | null>(null)
  // The link a press went down on, which its click then opens.
  const pressedRef = useRef<FoundLink | null>(null)
  const pointerTypeRef = useRef('mouse')
  const [menuLink, setMenuLink] = useState<FoundLink | null>(null)
  const [menu, setMenu] = useState<Pick<ContextMenuState, 'open' | 'source' | 'point'>>({
    open: false,
    source: 'mouse',
    point: { x: 0, y: 0 },
  })

  // Measured from `auto`, which falls back to `rows`, so that it shrinks
  // again as text is deleted. Before paint, so it never shows a frame at
  // the old height. A change of width rewraps the text, so that is
  // measured again too.
  useLayoutEffect(() => {
    const textarea = ref.current
    if (!textarea) return
    function fit() {
      if (!textarea) return
      // Collapsing it for a moment can shorten whatever scrolls around it,
      // which would pull a form scrolled to its end back up.
      const scrolled: [Element, number][] = []
      for (let element = textarea.parentElement; element; element = element.parentElement) {
        if (element.scrollTop > 0) scrolled.push([element, element.scrollTop])
      }
      textarea.style.height = 'auto'
      const border = textarea.offsetHeight - textarea.clientHeight
      textarea.style.height = `${textarea.scrollHeight + border}px`
      for (const [element, top] of scrolled) element.scrollTop = top
    }
    fit()
    let width = textarea.offsetWidth
    const observer = new ResizeObserver(() => {
      if (textarea.offsetWidth === width) return
      width = textarea.offsetWidth
      fit()
    })
    observer.observe(textarea)
    return () => observer.disconnect()
  }, [props.value])

  // The view scrolled as far as the field, which is what scrolls.
  useLayoutEffect(() => {
    if (reading && viewRef.current && ref.current) viewRef.current.scrollTop = ref.current.scrollTop
  }, [reading])

  /** The link of the view under a point, if any. */
  function linkAt(x: number, y: number): FoundLink | null {
    if (!reading || !viewRef.current) return null
    for (const anchor of viewRef.current.querySelectorAll<HTMLElement>('[data-link]')) {
      for (const rect of anchor.getClientRects()) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          const index = Number(anchor.dataset.link)
          return { index, href: parts[index].href!, text: parts[index].text }
        }
      }
    }
    return null
  }

  function handlePointerMove(event: PointerEvent<HTMLTextAreaElement>) {
    if (!reading) return
    setHovered(linkAt(event.clientX, event.clientY)?.index ?? null)
  }

  // A press on a link, of any button, neither focuses the field nor places
  // its caret: on a phone that would bring the keyboard up for nothing, and
  // the field would no longer show the link its menu is for. Nor does a
  // middle press start the browser's autoscroll.
  function handleMouseDown(event: MouseEvent<HTMLTextAreaElement>) {
    const link = linkAt(event.clientX, event.clientY)
    pressedRef.current = event.button === 2 ? null : link
    if (link) event.preventDefault()
  }

  function openPressed(event: MouseEvent<HTMLTextAreaElement>) {
    const link = pressedRef.current
    pressedRef.current = null
    if (!link || linkAt(event.clientX, event.clientY)?.index !== link.index) return
    if (event.button === 1) openInNewTab(link.href, event)
    else window.open(link.href, '_blank', 'noopener')
  }

  function handleContextMenu(event: MouseEvent<HTMLTextAreaElement>) {
    const link = linkAt(event.clientX, event.clientY)
    if (!link) return
    event.preventDefault()
    setMenuLink(link)
    setMenu({
      open: true,
      source: pointerTypeRef.current === 'mouse' ? 'mouse' : 'touch',
      point: { x: event.clientX, y: event.clientY },
    })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-muted">
        {label}
      </label>
      <div className="relative flex">
        <textarea
          ref={ref}
          id={id}
          className={[
            'peer max-h-64 w-full resize-none rounded-control bg-field shadow-field px-2.5 py-2',
            'text-sm placeholder:text-ink-faint pointer-coarse:text-base',
            // While the view shows the text, the field under it keeps its
            // place, its box and its height, and takes every press.
            reading ? 'text-transparent' : 'text-ink',
            reading && hovered !== null ? 'cursor-pointer' : '',
            'outline-none transition-colors duration-75',
            'focus-visible:ring-2 focus-visible:ring-accent/40',
            'disabled:opacity-50',
            className,
          ].join(' ')}
          // Nor does it mark misspellings, drawn even under text that is
          // not shown.
          spellCheck={reading ? false : spellCheck}
          onFocus={(event) => {
            setFocused(true)
            setHovered(null)
            onFocus?.(event)
          }}
          onBlur={(event) => {
            setFocused(false)
            onBlur?.(event)
          }}
          onScroll={(event) => {
            if (viewRef.current) viewRef.current.scrollTop = event.currentTarget.scrollTop
          }}
          onPointerDown={(event) => {
            pointerTypeRef.current = event.pointerType
          }}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHovered(null)}
          onMouseDown={handleMouseDown}
          onClick={openPressed}
          onAuxClick={(event) => {
            if (event.button === 1) openPressed(event)
          }}
          onContextMenu={handleContextMenu}
          {...props}
        />
        {reading && <LinksView ref={viewRef} parts={parts} hovered={hovered} />}
      </div>
      {menuLink && (
        <LinkMenu
          to={menuLink.href}
          label={menuLink.text}
          // What it is about is the view, which takes no focus: closing the
          // menu with Escape leaves the field as it was rather than
          // focusing it, which would start editing.
          menu={{ ...menu, anchorRef: viewRef, close: () => setMenu((current) => ({ ...current, open: false })) }}
        />
      )}
    </div>
  )
}

/**
 * The text of a field with `links`, as it reads while not being edited,
 * laid exactly over the field: the same padding, text and wrapping,
 * scrolled as far, with each web address in it drawn as a link. Only a
 * picture: every press goes through it to the field (see Textarea). Its
 * scrollbar is there, but not shown, so that its text wraps where the
 * field's does.
 *
 * A disabled field takes no presses, so there the links take their own.
 */
function LinksView({ ref, parts, hovered }: { ref: Ref<HTMLDivElement>; parts: TextPart[]; hovered: number | null }) {
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={[
        'pointer-events-none absolute inset-0 overflow-y-auto px-2.5 py-2 text-sm break-words whitespace-pre-wrap text-ink [scrollbar-color:transparent_transparent]',
        'peer-disabled:opacity-50 peer-disabled:[&_a]:pointer-events-auto',
      ].join(' ')}
    >
      {parts.map((part, index) =>
        part.href ? (
          <a
            key={index}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={-1}
            data-link={index}
            className={`text-accent underline underline-offset-2 ${hovered === index ? 'decoration-accent' : 'decoration-accent/40'}`}
          >
            <Emoji value={part.text} />
          </a>
        ) : (
          <Emoji key={index} value={part.text} />
        ),
      )}
    </div>
  )
}
