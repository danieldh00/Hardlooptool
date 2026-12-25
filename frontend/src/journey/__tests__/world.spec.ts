import { describe, expect, it, vi } from 'vitest'

import { createWorld } from '../world'

describe('createWorld', () => {
  it('gives nothing when the device cannot run the shaders, so the screen can say so', () => {
    const gl = { createProgram: () => ({}), createShader: () => null }
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl as unknown as WebGLRenderingContext)
    expect(createWorld(canvas, true)).toBeNull()
  })
})
