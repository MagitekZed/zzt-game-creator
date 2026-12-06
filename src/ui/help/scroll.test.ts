// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { scrollWithin } from './scroll'

const box = (y: number) => ({ x: 0, y, width: 100, height: 20, left: 0, top: y, right: 100, bottom: y + 20, toJSON: () => ({}) }) as DOMRect

describe('Help anchors scroll only the help content (bb-14)', () => {
  it('moves the content scroller to the entry, below its scroll margin, without scrollIntoView', () => {
    const root = document.createElement('div')
    const target = document.createElement('div')
    target.style.setProperty('scroll-margin-top', '40px')
    root.appendChild(target)
    document.body.appendChild(root)
    let top = 100
    Object.defineProperty(root, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) })
    root.getBoundingClientRect = () => box(60)
    target.getBoundingClientRect = () => box(560)
    let intoView = 0
    target.scrollIntoView = () => {
      intoView++
    }
    scrollWithin(root, target)
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0
    expect(top).toBe(100 + 500 - margin)
    expect(intoView).toBe(0)
    root.remove()
  })

  it('the AppShell clips instead of being a scroll container', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/ui/shell/AppShell.module.css'), 'utf8')
    const shell = /\.shell\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(shell).toMatch(/overflow:\s*clip/)
  })
})
