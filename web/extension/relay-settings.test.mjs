import {test} from 'node:test'
import assert from 'node:assert/strict'
import {helperAddress} from './relay-settings.ts'
import {relayPage} from '../relay-bridge.ts'
import {defaultRelayConfig} from '../relay-config.ts'

test('only enabled, validated settings can select a helper tab',async()=>{
  const address = dalaRelay => helperAddress({get: async key => {
    assert.equal(key,'dalaRelay')
    return {dalaRelay}
  }})
  assert.equal(await address(undefined),relayPage)
  assert.equal(await address({...defaultRelayConfig,enabled:true}),relayPage)
  assert.equal(await address({...defaultRelayConfig,enabled:false}),undefined)
  assert.equal(await address(null),undefined)
  await assert.rejects(address({...defaultRelayConfig,enabled:true,url:'http://example.org'}))
  const config = {url:'https://relay.example.org',turnstileSiteKey:'0x4AAAAAAAAAAAAAAAAAAAAA'}
  assert.equal(await address({...config,enabled:true}),relayPage+'#'+new URLSearchParams(config))
})
