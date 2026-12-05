/**
 * WP11 Help & onboarding: public components (UI-SPEC §24.3, BUILD-PLAN §6).
 *
 * Mount (floating layer of the AppShell): `HelpDrawer` (positions itself
 * absolutely at the right edge of its positioned container and renders
 * nothing while `view.layout.helpOpen` is false, so it can be mounted
 * unconditionally inside the editor body), `TutorialEngine` (headless +
 * tip cards), `CoachCard`, `SpotlightRing`, `Celebration`.
 * Dialog kind 'welcome' → `WelcomeSheet` ({ dialog, onClose }).
 *
 * Other packages may use `GlossaryTerm` in running text, `ElementFactsCard`
 * and `HlpRenderer`, and open Help with `view.openHelp(topic)`; topic
 * strings are documented in ./topics.ts (e.g. 'element:41', 'oop:command:send',
 * 'B-SIZE-1', 'glossary:stat', 'keys').
 */

export { HelpDrawer } from './HelpDrawer'
export { HlpRenderer } from './HlpRenderer'
export type { HlpRendererProps } from './HlpRenderer'
export { HlpCanvasView } from './HlpCanvasView'
export { ElementFactsCard } from './ElementFactsCard'
export type { ElementFactsCardProps } from './ElementFactsCard'
export { GlossaryTerm } from './GlossaryTerm'
export type { GlossaryTermProps } from './GlossaryTerm'
export { WelcomeSheet } from './onboarding/WelcomeSheet'
export type { WelcomeSheetProps } from './onboarding/WelcomeSheet'
export { TutorialEngine } from './onboarding/TutorialEngine'
export { CoachCard } from './onboarding/CoachCard'
export { SpotlightRing } from './onboarding/SpotlightRing'
export { Celebration } from './onboarding/Celebration'
export { TipCard, dismissTip } from './onboarding/TipCard'
export { TIPS } from './onboarding/tips'
export type { TipId } from './onboarding/tips'
export { PAGES, parseTopic, routeTopic } from './topics'
export type { HelpRoute, PageId } from './topics'
// Help search (the command palette's '?' mode lists these topics; run = view.openHelp(hit.topic)).
export { searchHelp, staticSearchIndex } from './search'
export type { SearchEntry, SearchHit } from './search'
