// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AboutPage, externalLinkName } from './pages'

afterEach(() => cleanup())

describe('About & licences links (UI-SPEC §18.1, as the Home link in §15.1)', () => {
  it('names a link by its visible text, then says it is an external site opening in a new tab', () => {
    expect(externalLinkName('Museum of ZZT', 'https://museumofzzt.com/file/view/zzt/')).toBe('Museum of ZZT (external site, opens in a new tab)')
    expect(externalLinkName('pcface', 'HTTP://example.com/')).toBe('pcface (external site, opens in a new tab)')
    // Not a web address: still a new tab, but not called an external site.
    expect(externalLinkName('notes', 'NOTES.md')).toBe('notes (opens in a new tab)')
  })

  it('every notices link opens in a new tab with the visible text first in its name and an aria-hidden icon', () => {
    render(<AboutPage onNavigate={() => {}} />)
    const links = screen.getAllByRole('link')
    expect(links.length).toBeGreaterThanOrEqual(5)
    for (const a of links) {
      const text = a.textContent ?? ''
      expect(text.length, a.getAttribute('href') ?? '').toBeGreaterThan(0)
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')?.split(/\s+/).sort()).toEqual(['noopener', 'noreferrer'])
      // Label in name (WCAG 2.5.3).
      expect(a.getAttribute('aria-label')).toBe(`${text} (external site, opens in a new tab)`)
      const icons = a.querySelectorAll('svg')
      expect(icons.length).toBe(1)
      expect(icons[0].getAttribute('aria-hidden')).toBe('true')
      expect(icons[0].getAttribute('width')).toBe('1em')
      // The icon trails the text.
      expect(a.lastElementChild).toBe(icons[0])
    }
  })

  it('names the Museum of ZZT link for the original worlds', () => {
    render(<AboutPage onNavigate={() => {}} />)
    const link = screen.getByRole('link', { name: 'Museum of ZZT (external site, opens in a new tab)' })
    expect(link.getAttribute('href')).toBe('https://museumofzzt.com/file/view/zzt/')
  })
})
