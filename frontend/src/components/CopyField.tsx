import { useState } from 'react'

import { copyText } from '../lib/clipboard'
import { Button } from './Button'
import { CheckIcon, CopyIcon } from './icons'

/** Something to copy: a field that selects all of it, and a button. */
export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <div className="flex items-center gap-2">
      <input
        readOnly
        value={value}
        aria-label={label}
        onFocus={(event) => event.currentTarget.select()}
        // As tall as the button beside it.
        className="h-8 min-w-0 flex-1 rounded-control bg-field px-2.5 font-mono text-xs text-ink shadow-field outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      />
      <Button
        data-copy
        onClick={() => {
          void copyText(value).then(() => setCopied(true))
        }}
        aria-label={`Copy ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
        data-tooltip={copied ? 'Copied' : 'Copy'}
        className="px-2"
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  )
}
