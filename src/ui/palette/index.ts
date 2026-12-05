/**
 * WP4 Brush & palette: public components (UI-SPEC §24.3).
 *
 * INITIAL STUB by WP0a: placeholders with the final export names so the app
 * renders end-to-end. WP4 owns this file and replaces each placeholder
 * with the real component, keeping the export name.
 */

import { makePlaceholder } from '../../app/Placeholder'

export const LeftDock = makePlaceholder('LeftDock')
export const ElementPalette = makePlaceholder('ElementPalette', { scope: 'list' })
export const BrushPanel = makePlaceholder('BrushPanel')
export const CP437Picker = makePlaceholder('CP437Picker', { hidden: true })
