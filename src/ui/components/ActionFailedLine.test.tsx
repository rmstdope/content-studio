import { describe, expect, it } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ActionFailed } from '../studioStopped'
import { ActionFailedLine, type ActionRun } from './ActionFailedLine'

const line = (...of: ActionRun[]) => renderToStaticMarkup(createElement(ActionFailedLine, { of }))
const failed = { submittedAt: 1, error: new ActionFailed('content-studio/a: permission denied') }

describe('the line for a failed action', () => {
  it('says the folder and why', () => {
    expect(line(failed, { submittedAt: 0, error: null })).toContain('content-studio/a')
  })

  it('goes once a later action has run', () => {
    expect(line(failed, { submittedAt: 2, error: null })).toBe('')
  })
})
