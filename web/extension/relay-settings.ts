import {defaultRelayConfig, validateRelayConfig} from "../relay-config.ts"
import {relayPage} from "../relay-bridge.ts"

// Both sides of the extension port derive the expected address from storage.
// Only public configuration travels in the fragment, never in page messages.
export async function helperAddress(storage: { get(key:string): Promise<{dalaRelay?:unknown}> }) {
  const {dalaRelay} = await storage.get("dalaRelay")
  if (dalaRelay === undefined) return relayPage
  if (!dalaRelay || typeof dalaRelay !== "object" || !("enabled" in dalaRelay) || dalaRelay.enabled !== true) return
  const config = validateRelayConfig(dalaRelay)
  if (config.url === defaultRelayConfig.url && config.turnstileSiteKey === defaultRelayConfig.turnstileSiteKey) return relayPage
  return relayPage + "#" + new URLSearchParams(config)
}
