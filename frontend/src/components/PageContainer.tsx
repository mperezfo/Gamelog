import type { ReactNode, Ref } from 'react'

/** The padded, centred column the narrow pages sit in. */
export function PageContainer({ ref, children }: { ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div ref={ref} className="mx-auto w-full max-w-3xl px-(--page-pad) py-4 sm:py-10">
      {children}
    </div>
  )
}
