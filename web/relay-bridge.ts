export const relayPage = "https://anaxonda.github.io/dala/relay.html"
export const relayPort = "dala:public-relay"
export const helperPort = "dala:public-relay-helper"

export interface PublicReply {
  contentType: string
  finalUrl: string
  source?: "live" | `wayback;${string}`
  html?: string
  image?: string
}
