import { MIN_ZOOM, type useCrop } from '../hooks/useCrop'
import { Button } from './Button'

interface CropControlsProps {
  crop: ReturnType<typeof useCrop>
  maxZoom: number
  onCancel: () => void
  onDone: () => void
  className?: string
}

/** The strip under a crop: its zoom, and the ways out of it. */
export function CropControls({ crop, maxZoom, onCancel, onDone, className = '' }: CropControlsProps) {
  return (
    <div className={`relative flex h-12 shrink-0 items-center gap-2 bg-surface px-3 ${className}`}>
      <input
        type="range"
        aria-label="Zoom"
        min={MIN_ZOOM}
        max={maxZoom}
        step={0.05}
        value={crop.zoom}
        onChange={(event) => crop.zoomTo(Number(event.target.value))}
        className={[
          'h-4 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent',
          'focus-visible:outline-none',
          // Track
          '[&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-control [&::-webkit-slider-runnable-track]:bg-line',
          '[&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-control [&::-moz-range-track]:bg-line',
          // Thumb
          '[&::-webkit-slider-thumb]:mt-[-6px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:transition-colors [&::-webkit-slider-thumb]:duration-75',
          '[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-accent [&::-moz-range-thumb]:transition-colors [&::-moz-range-thumb]:duration-75',
          'hover:[&::-webkit-slider-thumb]:bg-accent-strong hover:[&::-moz-range-thumb]:bg-accent-strong',
          'focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-accent/40',
          'focus-visible:[&::-moz-range-thumb]:ring-2 focus-visible:[&::-moz-range-thumb]:ring-accent/40',
        ].join(' ')}
      />
      <Button
        variant="ghost"
        // In its place all along, but only seen when there is something
        // to go back from.
        className={`px-2 transition-[color,background-color,opacity,visibility] ${crop.moved ? '' : 'invisible opacity-0'}`}
        onClick={crop.reset}
      >
        Reset
      </Button>
      <Button onClick={onCancel}>Cancel</Button>
      <Button variant="primary" onClick={onDone}>
        Done
      </Button>
    </div>
  )
}
