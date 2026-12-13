import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJsonSchema } from './projectSchema'

const CHECKED_IN = join(import.meta.dir, '../../schema/content-studio.schema.json')

describe('the project file’s JSON Schema', () => {
  it('is checked in as the studio makes it: run `bun run schema` after changing ProjectSchema', () => {
    expect(readFileSync(CHECKED_IN, 'utf8')).toBe(projectJsonSchema())
  })

  it('describes the file as it is written, its defaults optional', () => {
    const schema = JSON.parse(projectJsonSchema()) as {
      $id: string
      title: string
      required: string[]
      properties: Record<string, { const?: unknown }>
    }
    expect(schema.$id).toBe(
      'https://raw.githubusercontent.com/rmstdope/content-studio/main/schema/content-studio.schema.json',
    )
    expect(schema.title).toBe('content-studio.json')
    expect(schema.properties.version!.const).toBe(2)
    expect(schema.required).toEqual(['name', 'version', 'parts', 'narration'])
  })

  it('allows no key it does not name, so a leftover of version 1 is flagged', () => {
    type Node = { additionalProperties?: unknown; properties?: Record<string, Node> }
    const schema = JSON.parse(projectJsonSchema()) as Node
    expect(schema.additionalProperties).toBe(false)
    expect(schema.properties!.takeFade).toBeUndefined()
    const narration = schema.properties!.narration!
    expect(narration.additionalProperties).toBe(false)
    expect(narration.properties!.refreshDialog).toBeUndefined()
    expect(narration.properties!.paths).toBeUndefined()
    expect(narration.properties!.generate!.additionalProperties).toBe(false)
    expect(schema.properties!.refresh!.additionalProperties).toBe(false)
  })

  it('keeps the schema of a table keyed by any name, such as the words that sound the same per language', () => {
    type Node = { additionalProperties?: unknown; properties?: Record<string, Node> }
    const schema = JSON.parse(projectJsonSchema()) as Node
    const byLanguage = schema.properties!.narration!.properties!.generate!.properties!.soundAlike!
    expect(typeof byLanguage.additionalProperties).toBe('object')
  })

  it('gives every field and group a title and a description, which Settings shows', () => {
    type Node = {
      title?: string
      description?: string
      properties?: Record<string, Node>
    }
    const bare: string[] = []
    const walk = (node: Node, path: string) => {
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        const at = path ? `${path}.${key}` : key
        if (at !== '$schema' && !(child.title && child.description)) bare.push(at)
        walk(child, at)
      }
    }
    walk(JSON.parse(projectJsonSchema()) as Node, '')
    expect(bare).toEqual([])
  })

  it('declares the defaults the studio fills in itself, so Settings can show them', () => {
    type Node = { default?: unknown; properties?: Record<string, Node> }
    const schema = JSON.parse(projectJsonSchema()) as Node
    const of = (section: string, key: string) =>
      schema.properties![section]!.properties![key]!.default
    expect(of('music', 'model')).toBe('balanced')
    expect(of('images', 'model')).toBe('klein')
    expect(of('effects', 'model')).toBe('small-sfx')
    expect(schema.properties!.images!.properties!.takeSize!.properties!.longSide!.default).toBe(
      1024,
    )
  })
})
