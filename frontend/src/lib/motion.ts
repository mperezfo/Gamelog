/** The lengths and the curve of the app's motion for what is animated from
 * code, the same as in index.css, which says what each is for. */
export const FADE_MS = 100
export const LAYER_MS = 150
export const MOVE_MS = 200
export const EASE_MOVE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

export const wantsLessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Something that moves from now on, for `ms` milliseconds: says how far along
 * the curve it is each time, from 0 to 1. */
export function startMove(ms: number): () => number {
  if (wantsLessMotion()) return () => 1
  // An animation of nothing, which goes along the curve as a transition does.
  const clock = new Animation(new KeyframeEffect(null, null, { duration: ms, easing: EASE_MOVE, fill: 'forwards' }))
  clock.play()
  return () => clock.effect!.getComputedTiming().progress ?? 0
}
