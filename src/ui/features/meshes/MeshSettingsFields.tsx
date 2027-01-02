import type { Ref } from 'react'
import type { MeshEntry } from '../../../core/meshes'
import {
  MESH_COLOURS,
  MESH_DETAILS,
  MESH_TEXTURES,
  type MeshColour,
  type MeshDetail,
  type MeshFacing,
  type MeshTexture,
} from '../../../core/meshSettings'
import {
  COLOUR_LABEL,
  colourLine,
  DETAIL_LABEL,
  detailLine,
  FACING_LABEL,
  FACING_LINE,
  TEXTURE_LABEL,
  textureLine,
} from '../../meshesText'

/** One setting: its name, what is said beside it, its control and a line under it. */
function Setting({
  name,
  label,
  tag,
  line,
  children,
}: {
  name: string
  label: string
  /** Beside the name: where the value is from, or what it was. */
  tag?: React.ReactNode
  line?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="mesh-setting" data-setting={name}>
      <span className="mesh-setting-head">
        <strong>{label}</strong>
        {tag}
      </span>
      {children}
      {line && <span className="muted">{line}</span>}
    </div>
  )
}

/** How tall the mesh is made, as typed. */
export function HeightSetting({
  text,
  usable,
  game,
  tag,
  onType,
  onDone,
  inputRef,
}: {
  text: string
  usable: boolean
  /** The line saying the game's height, when the field says another. */
  game: string | null
  tag?: React.ReactNode
  onType: (text: string) => void
  /** The field was left, or Enter pressed in it. */
  onDone?: () => void
  inputRef?: Ref<HTMLInputElement>
}) {
  return (
    <Setting
      name="height"
      label="Height"
      tag={tag}
      line={
        usable ? (
          game
        ) : (
          <span className="adopt-error" role="alert">
            Give a height above 0.
          </span>
        )
      }
    >
      <span className="mesh-height">
        <input
          id="mesh-height"
          ref={inputRef}
          inputMode="decimal"
          aria-label="Height in metres"
          aria-invalid={!usable}
          value={text}
          onChange={(event) => onType(event.target.value)}
          onBlur={onDone}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onDone?.()
          }}
        />
        <span>m</span>
      </span>
    </Setting>
  )
}

/** A row of choices of which one is picked; the arrow keys move between them. */
export function Choices<T extends string | number>({
  label,
  options,
  value,
  names,
  onChange,
}: {
  label: string
  options: readonly T[]
  value: T
  names: Record<T, string>
  onChange: (value: T) => void
}) {
  return (
    <div
      className="mesh-close"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => {
        const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
        if (!by) return
        event.preventDefault()
        event.stopPropagation()
        const at = (options.indexOf(value) + by + options.length) % options.length
        onChange(options[at]!)
        event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[at]?.focus()
      }}
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          className="btn"
          aria-checked={option === value}
          tabIndex={option === value ? 0 : -1}
          onClick={() => onChange(option)}
        >
          {names[option]}
        </button>
      ))}
    </div>
  )
}

/** How finely the mesh is shaped. */
export function DetailSetting({
  kind,
  value,
  tag,
  onChange,
}: {
  /** The mesh's kind, which says what its triangles are and which level is usual. */
  kind: MeshEntry['kind']
  value: MeshDetail
  tag?: React.ReactNode
  onChange: (value: MeshDetail) => void
}) {
  return (
    <Setting name="detail" label="Detail" tag={tag} line={detailLine(kind, value)}>
      <Choices
        label="Detail"
        options={MESH_DETAILS}
        value={value}
        names={DETAIL_LABEL}
        onChange={onChange}
      />
    </Setting>
  )
}

/** The side of a humanoid's colour texture. */
export function TextureSetting({
  value,
  tag,
  onChange,
}: {
  value: MeshTexture
  tag?: React.ReactNode
  onChange: (value: MeshTexture) => void
}) {
  return (
    <Setting name="texture" label="Texture" tag={tag} line={textureLine(value)}>
      <Choices
        label="Texture"
        options={MESH_TEXTURES}
        value={value}
        names={TEXTURE_LABEL}
        onChange={onChange}
      />
    </Setting>
  )
}

/** Whose colours the mesh has. */
export function ColourSetting({
  kind,
  value,
  tag,
  onChange,
}: {
  /** The mesh's kind, which says what the picture is used for. */
  kind: MeshEntry['kind']
  value: MeshColour
  tag?: React.ReactNode
  onChange: (value: MeshColour) => void
}) {
  return (
    <Setting name="colour" label="Colour" tag={tag} line={colourLine(kind, value)}>
      <Choices
        label="Colour"
        options={MESH_COLOURS}
        value={value}
        names={COLOUR_LABEL}
        onChange={onChange}
      />
    </Setting>
  )
}

/** The arrows round the mesh, in reading order, with the arrow key that picks each. */
const ARROWS: { facing: MeshFacing; key: string; arrow: string }[] = [
  { facing: 'away', key: 'ArrowUp', arrow: '↑' },
  { facing: 'left', key: 'ArrowLeft', arrow: '←' },
  { facing: 'right', key: 'ArrowRight', arrow: '→' },
  { facing: 'towards', key: 'ArrowDown', arrow: '↓' },
]

/** Which way the front points, seen from above with the viewer below. */
export function FacingSetting({
  value,
  onChange,
}: {
  value: MeshFacing
  onChange: (value: MeshFacing) => void
}) {
  return (
    <Setting
      name="facing"
      label="Facing"
      tag={<span className="muted">where its front points</span>}
      line={FACING_LINE[value]}
    >
      <div
        className="mesh-facing"
        role="radiogroup"
        aria-label="Facing"
        onKeyDown={(event) => {
          const picked = ARROWS.find((arrow) => arrow.key === event.key)
          if (!picked) return
          event.preventDefault()
          event.stopPropagation()
          onChange(picked.facing)
          event.currentTarget
            .querySelector<HTMLElement>(`[data-facing="${picked.facing}"]`)
            ?.focus()
        }}
      >
        {ARROWS.map(({ facing, arrow }) => (
          <button
            key={facing}
            type="button"
            role="radio"
            className="btn"
            data-facing={facing}
            aria-label={FACING_LABEL[facing]}
            aria-checked={facing === value}
            tabIndex={facing === value ? 0 : -1}
            onClick={() => onChange(facing)}
          >
            {arrow}
          </button>
        ))}
        <span className="mesh-facing-mesh" aria-hidden="true" />
      </div>
      <span className="muted mesh-facing-you">you, looking at the Front view</span>
    </Setting>
  )
}
