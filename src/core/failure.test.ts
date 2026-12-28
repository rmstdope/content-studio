import { describe, expect, it } from 'bun:test'
import { errorText, isUnreadMessage, unreadMessage } from './failure'

const denied = (code: string, path?: string) =>
  Object.assign(new Error(`${code}: permission denied, open '${path}'`), { code, path })

describe('unreadMessage', () => {
  it.each(['EACCES', 'EPERM'])('says %s as permission denied', (code) => {
    expect(unreadMessage(code)).toBe('permission denied')
    expect(isUnreadMessage(unreadMessage(code))).toBe(true)
  })

  it('says any other reason as what could not be read', () => {
    expect(unreadMessage('EISDIR')).toBe('could not be read (EISDIR)')
    expect(isUnreadMessage(unreadMessage('EISDIR'))).toBe(true)
  })

  it('is not what is said of a file that is wrong', () => {
    expect(isUnreadMessage('not valid JSON')).toBe(false)
  })
})

describe('errorText', () => {
  it.each(['EACCES', 'EPERM'])('says %s as permission denied, at its file', (code) => {
    expect(errorText(denied(code, '/p/a.json'))).toBe('/p/a.json: permission denied')
  })

  it('says permission denied alone where no file is named', () => {
    const error = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
    expect(errorText(error)).toBe('permission denied')
  })

  it('leaves any other error its own words', () => {
    expect(errorText(new Error('Fish Audio did not answer'))).toBe('Fish Audio did not answer')
    expect(errorText('plain')).toBe('plain')
  })
})
