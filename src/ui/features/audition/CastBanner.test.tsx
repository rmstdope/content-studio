import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ProjectSummary } from '../../../core/summary'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../../test/dom'
import { CastBanner } from './AuditionView'

beforeAll(() => GlobalRegistrator.register())
afterAll(unregisterDom)

describe('the line after casting', () => {
  it('keeps its bold sentence apart from the one after it, so they read and copy as two', () => {
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(
      createElement(CastBanner, {
        result: { ok: true, changed: false, voice: { name: 'Old Tom' }, stale: [] } as never,
        summary: { parts: [] } as unknown as ProjectSummary,
        name: 'Mira',
      }),
    )
    expect(host.textContent).toContain('Mira keeps Old Tom Nothing changed in the cast.')
  })
})
