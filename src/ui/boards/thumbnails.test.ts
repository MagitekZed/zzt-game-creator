import { describe, expect, it } from 'vitest'
import { createBoard } from '../../core/create'
import { PALETTE_RGB } from '../../core/elements'
import { ThumbnailService, canUseCanvas, thumbnailImage } from './thumbnails'

describe('thumbnails', () => {
  it('renders one pixel per tile with the border in yellow and Empty black', () => {
    const img = thumbnailImage(createBoard('x'))
    expect([img.width, img.height]).toEqual([60, 25])
    const px = (x: number, y: number) => Array.from(img.data.slice((y * 60 + x) * 4, (y * 60 + x) * 4 + 3))
    const hex = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase()
    expect(hex(px(0, 0))).toBe(PALETTE_RGB[14].toUpperCase())
    expect(hex(px(10, 5))).toBe(PALETTE_RGB[0].toUpperCase())
  })

  it('degrades to null without canvas support (node / jsdom)', () => {
    expect(canUseCanvas()).toBe(false)
    const svc = new ThumbnailService()
    expect(svc.get(createBoard('x'), 2)).toBeNull()
    expect(svc.renders).toBe(0)
  })
})
