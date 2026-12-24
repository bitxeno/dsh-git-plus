/**
 * Width-driven responsive switch, measured on an element instead of the
 * viewport. The panel is a nested surface: a media query would only ever see
 * the viewport, so a phone in a split view, an OS display scale, or a host
 * right sidebar would all disagree with what the panel actually has. Measuring
 * the element keeps the breakpoint honest for a narrow desktop window too.
 */
import { useEffect, useState } from 'react'

/**
 * Observe an element's width in CSS px; 0 until it has been measured (not yet
 * laid out, or display:none). One ResizeObserver per element, shared by the
 * boolean and numeric consumers below.
 */
export function useElementWidth(el: HTMLElement | null): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (el === null || typeof ResizeObserver === 'undefined') return
    const measure = (): void => { setWidth(el.clientWidth) }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => { ro.disconnect() }
  }, [el])
  return width
}

/**
 * Observe an element's width; true once it is measured and below `min`.
 * A width of 0 (not yet laid out, or display:none) never counts as narrow, so
 * the first paint before measurement always takes the wide branch.
 */
export function useNarrow(el: HTMLElement | null, min: number): boolean {
  const width = useElementWidth(el)
  return width > 0 && width < min
}
