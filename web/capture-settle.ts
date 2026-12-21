const maxWait = 5500
const maxStops = 12
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

export async function settlePage(onStop = () => {}) {
  const start = performance.now()
  const deadline = start + maxWait
  let activity = start
  const noteActivity = () => { activity = performance.now() }
  const mutations = new MutationObserver(noteActivity)
  const resources = window.PerformanceObserver?.supportedEntryTypes?.includes('resource')
    ? new PerformanceObserver(noteActivity) : undefined

  async function waitForQuiet(until: number, quietFor: number) {
    while (performance.now() < until) {
      const now = performance.now()
      if (document.readyState !== 'loading' && now - activity >= quietFor) return
      await delay(Math.min(50, until - now))
    }
  }

  const {scrollX, scrollY} = window
  const scroller = document.scrollingElement
  let scrolled = false
  try {
    mutations.observe(document, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['src', 'srcset', 'poster', 'data-src', 'data-srcset'],
    })
    resources?.observe({entryTypes: ['resource']})
    await waitForQuiet(start + 600, 250)
    // Sample the initial page height. New content at the end cannot extend the pass.
    onStop()
    const bottom = (scroller?.scrollHeight ?? 0) - window.innerHeight
    if (bottom > 0 && window.innerHeight > 0) {
      const stops = Math.min(maxStops, Math.ceil(bottom / (window.innerHeight * 0.8)) + 1)
      for (let stop = 0; stop < stops && performance.now() < deadline - 450; stop++) {
        scrolled = true
        window.scrollTo({left: scrollX, top: bottom * stop / (stops - 1), behavior: 'instant'})
        // A newly opened receiver can slow the publisher's rendering. Give
        // intersection observers a frame at each stop, bounded if suspended.
        await Promise.all([
          delay(75),
          Promise.race([
            new Promise<void>(resolve => requestAnimationFrame(() => resolve())),
            delay(Math.min(1100, Math.max(0, deadline - performance.now() - 450))),
          ]),
        ])
        onStop()
      }
    }
    noteActivity()
    await waitForQuiet(deadline, 450)
    onStop()
  } finally {
    mutations.disconnect()
    resources?.disconnect()
    if (scrolled) window.scrollTo({left: scrollX, top: scrollY, behavior: 'instant'})
  }
}
