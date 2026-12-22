// Reading pages for a shell that is one of the extension's own pages (the
// "Reading queue & books" page): open tabs first, then a direct request with
// the reader's settings, then a background tab, then the relay page.
import { extensionNetwork } from "./extension-network.ts"
import { extensionOptions } from "./extension-options.ts"
import { interactive } from "./relay.ts"

interface Input {
  /** a Wayback Machine copy was used, with its timestamp */
  onSource?: (source: {url: string, timestamp?: string}) => void
}

export function extensionFetcher({onSource}: Input = {}) {
  const api = (globalThis as any).browser?.storage ? (globalThis as any).browser : (globalThis as any).chrome
  return interactive(async (address, init) => {
    const {savedOptions, browserOpenBlocked} = await api.storage.local.get(["savedOptions", "browserOpenBlocked"])
    let failed: Error | undefined
    const response = await extensionNetwork(address, {
      signal: init?.signal ?? new AbortController().signal,
      image: false, primary: true,
      includeCookies: extensionOptions(savedOptions).includeCookies,
      openBlocked: browserOpenBlocked !== false,
      onRelayError: error => { failed = error },
    })
    if (failed && !response.ok) throw failed
    const source = response.headers.get("X-Relay-Source")
    if (source) onSource?.({url: address, timestamp: /^wayback;(\d{14})$/.exec(source)?.[1]})
    return response
  }, {addHint: "Open the page, then choose Add page in the extension."} as any)
}
