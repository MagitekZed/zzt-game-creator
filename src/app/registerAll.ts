/**
 * Registers every command of every work package (BUILD-PLAN §2.3). Written
 * once by WP0a; it never changes. WP0a's own commands go first, so a WP that
 * deliberately re-registers an id replaces the core one (with a warning).
 */

import type { CommandRegistry } from '../state/commands'
import { registerCoreCommands } from './coreCommands'
import { registerCommands as registerShellCommands } from '../ui/shell/commands'
import { registerCommands as registerBoardCommands } from '../ui/board/commands'
import { registerCommands as registerToolCommands } from '../ui/tools/commands'
import { registerCommands as registerPaletteCommands } from '../ui/palette/commands'
import { registerCommands as registerInspectorCommands } from '../ui/inspector/commands'
import { registerCommands as registerCodeCommands } from '../ui/code/commands'
import { registerCommands as registerBoardsCommands } from '../ui/boards/commands'
import { registerCommands as registerFilesCommands } from '../ui/files/commands'
import { registerCommands as registerValidationCommands } from '../ui/validation/commands'
import { registerCommands as registerPlaytestCommands } from '../ui/playtest/commands'
import { registerCommands as registerHelpCommands } from '../ui/help/commands'

export function registerAll(registry: CommandRegistry): void {
  registerCoreCommands(registry)
  registerShellCommands(registry)
  registerBoardCommands(registry)
  registerToolCommands(registry)
  registerPaletteCommands(registry)
  registerInspectorCommands(registry)
  registerCodeCommands(registry)
  registerBoardsCommands(registry)
  registerFilesCommands(registry)
  registerValidationCommands(registry)
  registerPlaytestCommands(registry)
  registerHelpCommands(registry)
}
