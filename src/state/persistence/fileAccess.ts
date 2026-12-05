/**
 * File System Access API (Chromium) with download / <input type=file>
 * fallbacks (UI-SPEC §15.3, §15.4, §25.12). Feature-detected; permission
 * requests happen inside the user's gesture (the caller's click or key).
 */

/** The parts of the File System Access API this app uses (not all in lib.dom). */
export interface FsFileHandle {
  readonly kind: 'file'
  readonly name: string
  getFile(): Promise<File>
  createWritable?(): Promise<{ write(data: BufferSource | Blob): Promise<void>; close(): Promise<void> }>
  queryPermission?(d: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(d: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  isSameEntry?(other: FsFileHandle): Promise<boolean>
}

interface PickerType {
  readonly description: string
  readonly accept: Readonly<Record<string, readonly string[]>>
}

interface PickerWindow {
  showOpenFilePicker?(opts: { types?: readonly PickerType[]; multiple?: boolean; excludeAcceptAllOption?: boolean; id?: string }): Promise<FsFileHandle[]>
  showSaveFilePicker?(opts: { suggestedName?: string; types?: readonly PickerType[]; id?: string }): Promise<FsFileHandle>
}

const OPEN_TYPES: readonly PickerType[] = [
  { description: 'ZZT worlds, boards and saved games', accept: { 'application/octet-stream': ['.zzt', '.brd', '.sav'] } },
]
const WORLD_TYPES: readonly PickerType[] = [{ description: 'ZZT world', accept: { 'application/octet-stream': ['.zzt'] } }]
const BOARD_TYPES: readonly PickerType[] = [{ description: 'ZZT board', accept: { 'application/octet-stream': ['.brd'] } }]

function pickerWindow(): PickerWindow | null {
  return typeof window === 'undefined' ? null : (window as unknown as PickerWindow)
}

/** True when the browser can open and write files in place (Chrome, Edge). */
export function supportsFileSystemAccess(): boolean {
  const w = pickerWindow()
  return !!w && typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function'
}

/** The user closed a picker without choosing. */
export function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError'
}

export type PickedFile = { readonly file: File; readonly handle: FsFileHandle | null }

/** Lets the user choose a file to open: the FS Access picker when available, else a hidden <input type=file>. Resolves null when cancelled. */
export async function pickFileToOpen(accept: 'any' | 'brd' = 'any'): Promise<PickedFile | null> {
  const w = pickerWindow()
  if (w && typeof w.showOpenFilePicker === 'function') {
    try {
      const [handle] = await w.showOpenFilePicker({ types: accept === 'brd' ? BOARD_TYPES : OPEN_TYPES, multiple: false, id: 'zgc-open' })
      if (!handle) return null
      return { file: await handle.getFile(), handle }
    } catch (e) {
      if (isAbortError(e)) return null
      // SecurityError (no gesture) or similar: fall back to the input.
    }
  }
  const file = await pickWithInput(accept === 'brd' ? '.brd' : '.zzt,.brd,.sav')
  return file ? { file, handle: null } : null
}

/** <input type=file> fallback. Resolves null on cancel (where the browser reports it). */
export function pickWithInput(accept: string): Promise<File | null> {
  if (typeof document === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.display = 'none'
    let settled = false
    const finish = (f: File | null): void => {
      if (settled) return
      settled = true
      input.remove()
      resolve(f)
    }
    input.addEventListener('change', () => finish(input.files?.[0] ?? null))
    input.addEventListener('cancel', () => finish(null))
    document.body.appendChild(input)
    input.click()
  })
}

/** Lets the user choose where to save. Resolves null when cancelled; throws when the picker is unavailable. */
export async function pickSaveLocation(suggestedName: string, kind: 'world' | 'board' = 'world'): Promise<FsFileHandle | null> {
  const w = pickerWindow()
  if (!w || typeof w.showSaveFilePicker !== 'function') throw new Error('This browser cannot choose a save location')
  try {
    return await w.showSaveFilePicker({ suggestedName, types: kind === 'board' ? BOARD_TYPES : WORLD_TYPES, id: 'zgc-save' })
  } catch (e) {
    if (isAbortError(e)) return null
    throw e
  }
}

/** Current permission of a stored handle ('granted' when the API has no permission model). */
export async function queryPermission(handle: FsFileHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<PermissionState> {
  if (typeof handle.queryPermission !== 'function') return 'granted'
  try {
    return await handle.queryPermission({ mode })
  } catch {
    return 'prompt'
  }
}

/** Asks for permission if needed (call inside a user gesture). */
export async function ensurePermission(handle: FsFileHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<boolean> {
  if ((await queryPermission(handle, mode)) === 'granted') return true
  if (typeof handle.requestPermission !== 'function') return false
  try {
    return (await handle.requestPermission({ mode })) === 'granted'
  } catch {
    return false
  }
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return copy.buffer
}

/** Writes the bytes to the file behind the handle (replacing it). */
export async function writeToHandle(handle: FsFileHandle, bytes: Uint8Array): Promise<void> {
  if (typeof handle.createWritable !== 'function') throw new Error('This file cannot be written from the browser')
  const w = await handle.createWritable()
  try {
    await w.write(toBuffer(bytes))
  } finally {
    await w.close()
  }
}

/** Downloads bytes as a file (every browser). */
export function downloadBytes(bytes: Uint8Array, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return
  const url = URL.createObjectURL(new Blob([toBuffer(bytes)], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Reads a File / Blob into bytes. */
export async function readFileBytes(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer())
}
