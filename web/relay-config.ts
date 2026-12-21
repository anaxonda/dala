export const defaultRelayConfig = Object.freeze({
  url: "https://dala-page-relay.edibilia.workers.dev",
  turnstileSiteKey: "0x4AAAAAAG6ASs5Z4FZo_YJb",
})

export const relayConfig = defaultRelayConfig

export function validateRelayConfig(config: unknown): {url: string, turnstileSiteKey: string} {
  const address = config && typeof config === 'object' && 'url' in config && typeof config.url === 'string'
    ? config.url.trim() : ''
  let url: URL
  try {
    if (!/^https:\/\/[^/@]+(?:\/|$)/i.test(address) || /[?#\\\s]/.test(address)) throw new Error()
    url = new URL(address)
  } catch {
    throw new Error('Enter an HTTPS Worker address without credentials, a query, or a fragment.')
  }
  const siteKey = config && typeof config === 'object' && 'turnstileSiteKey' in config &&
    typeof config.turnstileSiteKey === 'string' ? config.turnstileSiteKey.trim() : ''
  if (!/^\dx[A-Za-z0-9_-]{20,126}$/.test(siteKey)) {
    throw new Error('Enter the public Turnstile site key from the widget settings.')
  }
  return {url: url.pathname === '/' ? url.origin : url.href, turnstileSiteKey: siteKey}
}
