import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTheme} from '../ui/src/app/skin.js'

test('saved light or dark theme wins, otherwise the system preference is used', () => {
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme(null, false), 'light')
  assert.equal(resolveTheme('invalid', true), 'dark')
})
