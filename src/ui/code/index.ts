/**
 * WP6 Code: public components (UI-SPEC §11, §24.3).
 *
 * - CodePanel: the ZZT-OOP editor panel (RightDock replacement while
 *   `code.panelOpen`).
 * - ZztOopEditor: the CodeMirror surface for one program.
 * - LabelOutline, TextWindowPreview, MusicPlayer, RenameDialog,
 *   TemplatePicker: the panel's parts, usable on their own.
 * - ReferencesView: the BottomDrawer › References tab.
 */

export { CodePanel } from './CodePanel'
export { ZztOopEditor } from './ZztOopEditor'
export type { ZztOopEditorProps, ZztOopEditorHooks } from './ZztOopEditor'
export { LabelOutline } from './LabelOutline'
export type { LabelOutlineProps } from './LabelOutline'
export { TextWindowPreview } from './TextWindowPreview'
export type { TextWindowPreviewProps } from './TextWindowPreview'
export { MusicPlayer } from './MusicPlayer'
export type { MusicPlayerProps } from './MusicPlayer'
export { ReferencesView } from './ReferencesView'
export { RenameDialog } from './RenameDialog'
export type { RenameDialogProps } from './RenameDialog'
export { TemplatePicker } from './TemplatePicker'
export type { TemplatePickerProps } from './TemplatePicker'
export { getActiveCodeEditor } from './editorBridge'
export type { CodeEditorApi } from './editorBridge'
