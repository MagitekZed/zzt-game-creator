import { describe, expect, it } from 'vitest'
import { lintCode } from '../../core/oop/lint'
import { CODE_TEMPLATES, STARTER_TEXT } from './templates'
import { textToCode } from './codeText'

describe('templates lint clean (§11.10)', () => {
  for (const tpl of [{ id: 'starter', text: STARTER_TEXT }, ...CODE_TEMPLATES]) {
    it(tpl.id, () => {
      const { code, unmappable } = textToCode(tpl.text)
      expect(unmappable).toEqual([])
      expect(lintCode(code, {}).map((d) => `${d.rule} ${d.message}`)).toEqual([])
      expect(lintCode(code, { programKind: 'object' }).map((d) => `${d.rule} ${d.message}`)).toEqual([])
    })
  }
})
