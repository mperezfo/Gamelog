import { LOGO_PATH } from '../lib/logoPath'

interface LogoProps {
  className?: string
}

/**
 * The app mark, inline so it can take `currentColor` and match the ink
 * color of whatever text sits next to it, in both themes.
 */
export function Logo({ className = 'size-4' }: LogoProps) {
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden="true" className={className}>
      <g transform="translate(0.000000,1024.000000) scale(0.100000,-0.100000)" fill="currentColor" stroke="none">
        <path d={LOGO_PATH} />
      </g>
    </svg>
  )
}
