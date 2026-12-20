import type {Change} from './model'
import assert from 'node:assert/strict'
import test from 'node:test'
import {classifyRows} from './semantics.ts'

function span(line: number, endLine = line) {
  return {line, endLine, start: line * 10, end: endLine * 10 + 5}
}

test('text replacements retain both sides and do not imply a move', () => {
  const [row] = classifyRows([{left: 5, right: 8, kind: 'update'}], [])
  assert.equal(row.leftKind, 'update')
  assert.equal(row.rightKind, 'update')
})

test('independent AST ranges override Git pairing', () => {
  const [row] = classifyRows([{left: 1, right: 1, kind: 'update'}], [
    {label: 'node', kind: 'delete', after: null, before: span(1)},
    {label: 'node', kind: 'insert', before: null, after: span(1)},
  ])
  assert.equal(row.leftKind, 'delete')
  assert.equal(row.rightKind, 'insert')
})

test('edits within a move keep their own color on both sides', () => {
  const changes: Change[] = [
    {label: 'node', kind: 'update', before: span(3), after: span(9)},
    {label: 'node', kind: 'move', before: span(2, 4), after: span(8, 10)},
  ]
  const rows = classifyRows([
    {left: 2, right: null, kind: 'delete'},
    {left: 3, right: null, kind: 'delete'},
    {left: null, right: 9, kind: 'insert'},
    {left: null, right: 10, kind: 'insert'},
  ], changes)
  assert.deepEqual(rows.map(row => row.left ? row.leftKind : row.rightKind), ['move', 'update', 'update', 'move'])
})

test('Git anchors in a moved block remain aligned and visible', () => {
  const [row] = classifyRows([{left: 4, right: 7, kind: 'equal'}], [
    {label: 'node', kind: 'move', before: span(4), after: span(7)},
  ])
  assert.equal(row.kind, 'equal')
  assert.equal(row.moved, true)
})
