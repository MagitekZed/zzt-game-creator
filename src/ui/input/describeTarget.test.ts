// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { describeTarget, resolveScope } from './scope'

afterEach(() => {
  document.body.innerHTML = ''
})

function mount(html: string): void {
  document.body.innerHTML = html
}

function scopeOf(id: string): string {
  const info = describeTarget(document.getElementById(id))
  return resolveScope({ modalOpen: false, playtestActive: false, domScopes: info.domScopes, editable: info.editable })
}

describe('describeTarget: ARIA widgets (review fix)', () => {
  it('menus imply popover scope, listbox/tree/grid imply list scope (no board letters there)', () => {
    mount(
      '<div role="menu"><div role="menuitem" tabindex="-1" id="mi">Open</div></div>' +
        '<ul role="listbox"><li role="option" tabindex="-1" id="opt">a</li></ul>' +
        '<div role="tree"><div role="treeitem" tabindex="-1" id="ti">t</div></div>',
    )
    expect(scopeOf('mi')).toBe('popover')
    expect(scopeOf('opt')).toBe('list')
    expect(scopeOf('ti')).toBe('list')
    expect(describeTarget(document.getElementById('mi'))).toMatchObject({ control: true, composite: true })
  })

  it('tabs, radio groups and toolbars keep board scope but are marked composite (arrows stay with the widget)', () => {
    mount(
      '<div role="tablist"><button role="tab" id="tab">Tile</button></div>' +
        '<div role="radiogroup"><button role="radio" id="radio">A</button></div>' +
        '<div role="toolbar"><button id="tool">Pencil</button></div>' +
        '<button id="plain">Save</button>',
    )
    for (const id of ['tab', 'radio', 'tool']) {
      expect(scopeOf(id)).toBe('board')
      expect(describeTarget(document.getElementById(id))).toMatchObject({ control: true, composite: true })
    }
    expect(describeTarget(document.getElementById('plain'))).toMatchObject({ control: true, composite: false })
  })

  it('an explicit data-scope on the same element wins over the implied role scope', () => {
    mount('<div role="grid" data-scope="board" tabindex="0" id="board"></div>')
    expect(scopeOf('board')).toBe('board')
  })
})
