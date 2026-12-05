/**
 * Tutorial finish (UI-SPEC §18.4): 16 CP437 particles (♦ ♥ ☺ ♣ in EGA
 * colours 9–15) burst from the Play button — 900 ms, ±120 px, gravity,
 * fading over the last 300 ms. Under reduced motion a static badge shows
 * instead (UI-SPEC §22).
 */

import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Glyph } from '../../primitives'
import { useReducedMotion, useTutorialUi } from './hooks'
import { resolveTarget } from './targets'
import styles from './Onboarding.module.css'

export const PARTICLE_COUNT = 16
export const BURST_MS = 900
const FADE_MS = 300
const BADGE_MS = 2400
const GLYPHS = [4, 3, 1, 5] // ♦ ♥ ☺ ♣

export interface Particle {
  readonly char: number
  /** Foreground colour 9..15 on black. */
  readonly attr: number
  readonly vx: number
  readonly vy: number
}

/** Deterministic for a given random source (tests pass their own). */
export function makeParticles(rand: () => number = Math.random): Particle[] {
  return Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
    char: GLYPHS[i % GLYPHS.length],
    attr: 9 + (i % 7),
    vx: Math.round((rand() * 2 - 1) * 120),
    vy: Math.round(-200 - rand() * 100),
  }))
}

/** Particle offset at time t (0..1): straight sideways, up and back down under gravity. */
export function particleAt(p: Particle, t: number): { x: number; y: number; opacity: number } {
  const g = 300
  const fadeFrom = 1 - FADE_MS / BURST_MS
  const opacity = t <= fadeFrom ? 1 : Math.max(0, 1 - (t - fadeFrom) / (1 - fadeFrom))
  return { x: Math.round(p.vx * t), y: Math.round(p.vy * t + g * t * t), opacity }
}

function ParticleGlyph({ p }: { p: Particle }): ReactElement {
  const ref = useRef<HTMLSpanElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function') return
    const frames = [0, 0.2, 0.4, 0.6, 0.67, 0.8, 1].map((t) => {
      const s = particleAt(p, t)
      return { transform: `translate(${s.x}px, ${s.y}px)`, opacity: s.opacity, offset: t }
    })
    const anim = el.animate(frames, { duration: BURST_MS, easing: 'linear', fill: 'forwards' })
    return () => anim.cancel()
  }, [p])
  return (
    <span ref={ref} className={styles.particle}>
      <Glyph char={p.char} attr={p.attr} scale={2} />
    </span>
  )
}

interface Burst {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly particles: readonly Particle[]
  readonly reduced: boolean
}

function origin(): { x: number; y: number } {
  const el = resolveTarget('play')
  if (el) {
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 3 }
}

export function Celebration(): ReactElement | null {
  const celebrate = useTutorialUi((s) => s.celebrate)
  const reduced = useReducedMotion()
  const seen = useRef(celebrate)
  const [burst, setBurst] = useState<Burst | null>(null)

  useEffect(() => {
    if (celebrate === seen.current) return
    seen.current = celebrate
    const o = origin()
    setBurst({ id: celebrate, x: o.x, y: o.y, particles: makeParticles(), reduced })
    const t = window.setTimeout(() => setBurst(null), reduced ? BADGE_MS : BURST_MS + 100)
    return () => window.clearTimeout(t)
  }, [celebrate, reduced])

  if (!burst) return null
  if (burst.reduced) {
    return (
      <div className={styles.badge} style={{ left: burst.x, top: burst.y + 24 }} role="status">
        <Glyph char={1} attr={0x0e} scale={2} />
        <span>World made!</span>
      </div>
    )
  }
  return (
    <div key={burst.id} className={styles.burst} style={{ left: burst.x, top: burst.y }} aria-hidden="true">
      {burst.particles.map((p, i) => (
        <ParticleGlyph key={i} p={p} />
      ))}
    </div>
  )
}
