import type { Page } from '@playwright/test'

/**
 * DOM/CSS layout checks (no screenshots). Returns a list of human-readable problems:
 * - horizontal overflow of the page,
 * - visible elements that stick out of the viewport horizontally. Exempt: elements inside an intended
 *   horizontal scroller (`data-layout-scroll-x`, e.g. the board on 375 px) or inside a clipping box
 *   (overflow-x hidden/clip, whose clipping is reported by the rule below); the container itself is checked.
 *   Absolute/fixed boxes that escape the container (see `inHorizontalContainer`) are not exempt,
 * - unintended horizontal scrolling: a box that scrolls sideways (scrollWidth > clientWidth with overflow-x
 *   auto/scroll) without `data-layout-scroll-x`. Note that `overflow-y: auto` alone computes overflow-x to
 *   auto as well, so a vertical scroll area with a too-wide child is caught here,
 * - text clipped inside its own box (overflow hidden with scrollWidth > clientWidth); a form field with a long
 *   value is exempt, because the owner can scroll inside it with the cursor, and so is inline text that ends in
 *   a visible ellipsis (not a flex/grid box or a block-level child: there the ellipsis does not render),
 * - overlapping siblings (two visible, non-positioned children of one parent that intersect; inline
 *   elements are compared per line box via getClientRects, so wrapped text does not count). Shapes inside an
 *   SVG are drawn over each other on purpose; there only text over text counts,
 * - interactive elements smaller than 24×24 px (WCAG 2.2 target size, minimum; links in running text exempt).
 *   An absolute `::after` that stretches the click area over the whole row counts as part of the target.
 *
 * Elements can opt out with `data-layout-ignore` (e.g. intentional overlays); an intended sideways
 * scroller gets `data-layout-scroll-x`.
 */
export async function findLayoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = []
    const tolerance = 1
    const doc = document.documentElement
    const viewportWidth = doc.clientWidth

    const describe = (el: Element): string => {
      const id = el.id ? `#${el.id}` : ''
      const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''
      const text = el.textContent.trim().slice(0, 30)
      return `<${el.tagName.toLowerCase()}${id}${cls}> "${text}"`
    }
    const isVisible = (el: Element): boolean => {
      const style = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
    }
    // Screen-reader-only text (`.visually-hidden`) is clipped to 1px on purpose.
    const ignored = (el: Element): boolean => el.closest('[data-layout-ignore], .visually-hidden') !== null
    // `#app` clips as a safety net on phones; what sticks out of it is still a mistake.
    const clipsX = (node: Element): boolean => node.id !== 'app' && ['hidden', 'clip'].includes(getComputedStyle(node).overflowX)
    /**
     * Whether an ancestor (below body) legitimately takes over the horizontal check: an opted-in scroller, or a
     * clipping box. Computed style cannot tell an intended sideways scroller from a vertical scroll area
     * (overflow-y: auto turns overflow-x into auto too), hence the explicit `data-layout-scroll-x`.
     * Positioned boxes escape such containers: a fixed box is never clipped by an ancestor, an absolute box only
     * by its containing block (nearest positioned ancestor) and the boxes above it. So a container between an
     * absolute box and its containing block does not count, and above a fixed box nothing does.
     * Known gap: an ancestor with `transform`, `filter`, `perspective`, `contain: paint` or `will-change: transform`
     * also becomes the containing block (and clips), which `position`/`offsetParent` do not show. Such a box
     * (e.g. a fixed dropdown in a transformed drawer) may be reported as outside the viewport: give the overlay
     * `data-layout-ignore` rather than widening this rule.
     */
    const inHorizontalContainer = (el: Element): boolean => {
      let skipUntil: Element | null = null
      for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
        if (node !== el) {
          if (node === skipUntil) skipUntil = null
          if (skipUntil === null && (node.hasAttribute('data-layout-scroll-x') || clipsX(node))) return true
        }
        const position = getComputedStyle(node).position
        if (position === 'fixed') return false
        if (position === 'absolute' && skipUntil === null) {
          const containingBlock: Element | null = node instanceof HTMLElement ? node.offsetParent : null
          if (containingBlock === null || containingBlock === document.body) return false
          skipUntil = containingBlock
        }
      }
      return false
    }
    /**
     * Whether `text-overflow: ellipsis` really marks the cut. It only works in a block container and only
     * shortens inline content: in a flex/grid box, or for a too-wide block-level child, content is cut silently.
     */
    const showsEllipsis = (el: Element, style: CSSStyleDeclaration): boolean =>
      style.textOverflow === 'ellipsis' &&
      ['block', 'inline-block', 'list-item', 'flow-root', 'table-cell'].includes(style.display) &&
      Array.from(el.children).every((child) => {
        const childStyle = getComputedStyle(child)
        return ['none', 'contents'].includes(childStyle.display) || childStyle.display.startsWith('inline') || ['absolute', 'fixed'].includes(childStyle.position)
      })
    const intersects = (a: DOMRect, b: DOMRect): boolean =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > tolerance && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tolerance
    /** Line boxes for inline elements (a wrapped span has one rect per line), else the border box. */
    const boxes = (el: Element): DOMRect[] => {
      const rects = getComputedStyle(el).display === 'inline' ? Array.from(el.getClientRects()) : []
      return rects.length > 0 ? rects : [el.getBoundingClientRect()]
    }

    if (doc.scrollWidth > viewportWidth + tolerance) {
      problems.push(`page overflows horizontally: ${String(doc.scrollWidth)}px > ${String(viewportWidth)}px`)
    }

    const elements = Array.from(document.body.querySelectorAll('*')).filter((el) => isVisible(el) && !ignored(el))

    for (const el of elements) {
      const rect = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      if ((rect.left < -tolerance || rect.right > viewportWidth + tolerance) && !inHorizontalContainer(el)) {
        problems.push(`outside viewport: ${describe(el)} (${String(Math.round(rect.left))}..${String(Math.round(rect.right))})`)
      }
      const scrollsX = ['auto', 'scroll'].includes(style.overflowX) && el.scrollWidth > el.clientWidth + tolerance
      if (scrollsX && !el.hasAttribute('data-layout-scroll-x')) {
        problems.push(`unintended horizontal scroll: ${describe(el)} (${String(el.scrollWidth)}px in ${String(el.clientWidth)}px)`)
      }
      if (clipsX(el) && !el.matches('input, textarea, select') && el.scrollWidth > el.clientWidth + tolerance && !showsEllipsis(el, style)) {
        problems.push(`clipped content: ${describe(el)}`)
      }
      // WCAG 2.5.8 exempts links inside running text (inline exception).
      const inlineTextLink = el.matches('a[href]') && style.display === 'inline' && el.closest('p, li, td, dd') !== null
      const after = getComputedStyle(el, '::after')
      const stretched = after.content !== 'none' && after.position === 'absolute'
      const targetWidth = Math.max(rect.width, stretched ? parseFloat(after.width) || 0 : 0)
      const targetHeight = Math.max(rect.height, stretched ? parseFloat(after.height) || 0 : 0)
      if (!inlineTextLink && el.matches('a[href], button, input, select, textarea') && (targetWidth < 24 || targetHeight < 24)) {
        problems.push(`target smaller than 24px: ${describe(el)} (${String(Math.round(rect.width))}×${String(Math.round(rect.height))})`)
      }
    }

    const isDrawing = (el: Element): boolean => el instanceof SVGElement && el.ownerSVGElement !== null && el.tagName !== 'text'
    const inFlow = (el: Element): boolean => !isDrawing(el) && ['static', 'relative', 'sticky'].includes(getComputedStyle(el).position)
    for (const parent of elements.concat(document.body)) {
      const children = Array.from(parent.children).filter((c) => isVisible(c) && !ignored(c) && inFlow(c))
      for (let i = 0; i < children.length; i++) {
        for (let j = i + 1; j < children.length; j++) {
          const a = children[i]
          const b = children[j]
          if (!a || !b) continue
          const boxesB = boxes(b)
          if (boxes(a).some((ra) => boxesB.some((rb) => intersects(ra, rb)))) {
            problems.push(`overlap: ${describe(children[i] as Element)} and ${describe(children[j] as Element)}`)
          }
        }
      }
    }
    return problems
  })
}
