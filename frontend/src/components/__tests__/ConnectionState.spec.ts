import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import ConnectionState from '../ConnectionState.vue'

describe('ConnectionState', () => {
  it('tells when it last worked and what went wrong', () => {
    const at = new Date(2026, 11, 28, 9, 5).getTime()
    expect(mount(ConnectionState, { props: { lastSync: at, lastError: null } }).text()).toMatch(/^Laatst opgehaald: .*28.*09:05\.$/)
    const failed = mount(ConnectionState, { props: { lastSync: null, lastError: { at, message: 'De sleutel is verlopen.' } } })
    expect(failed.text()).toContain('De sleutel is verlopen.')
    expect(failed.text()).not.toContain('Laatst opgehaald')
  })
})
