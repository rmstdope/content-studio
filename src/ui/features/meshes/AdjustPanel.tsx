import { useEffect, useRef } from 'react'
import {
  parseHeight,
  type MeshColour,
  type MeshDetail,
  type MeshFacing,
  hasTexture,
  type MeshTexture,
} from '../../../core/meshSettings'
import { meshHeight, type MeshTakeMade } from '../../../core/meshTakes'
import { COLOUR_LABEL, DETAIL_LABEL, TEXTURE_LABEL, adjustEstimate } from '../../meshesText'
import { off } from '../../off'
import {
  ColourSetting,
  DetailSetting,
  FacingSetting,
  HeightSetting,
  TextureSetting,
} from './MeshSettingsFields'

/** What Adjust is set to for one take; it opens on how that take was made. */
export interface Adjustment {
  take: number
  height: string
  detail: MeshDetail
  texture: MeshTexture
  colour: MeshColour
  facing: MeshFacing
}

/** Adjust as it opens on a take. */
export const adjustmentOf = (take: number, made: MeshTakeMade): Adjustment => ({
  take,
  height: String(made.height),
  detail: made.detail,
  texture: made.texture,
  colour: made.colour,
  facing: 'towards',
})

/** The panel that makes one new take with a take's shape and other settings. */
export function AdjustPanel({
  adjustment,
  made,
  gameHeight,
  picture,
  why,
  busy,
  seconds,
  onChange,
  onCancel,
  onMake,
}: {
  adjustment: Adjustment
  /** How the take being adjusted was made. */
  made: MeshTakeMade
  gameHeight: number
  /** The number of the picture chosen now, if any. */
  picture: number | null
  /** Why no take can be made now, if none can. */
  why: React.ReactNode
  /** A change to the takes is being sent, a press of Make among them. */
  busy: boolean
  /** About how long the new take takes. */
  seconds: number
  onChange: (adjustment: Adjustment) => void
  onCancel: () => void
  onMake: (height: number) => void
}) {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    box.current?.focus()
    box.current?.select()
  }, [adjustment.take])
  const { detail, texture, colour, facing } = adjustment
  const height = parseHeight(adjustment.height)
  const changed =
    height !== made.height ||
    detail !== made.detail ||
    texture !== made.texture ||
    colour !== made.colour ||
    facing !== 'towards'
  const reason =
    why ||
    (height === null ? 'Give a height above 0.' : !changed ? 'Change a setting first.' : null)
  const was = (text: string) => <span className="mesh-was">was {text}</span>
  return (
    <>
      <h2 className="section-title">Adjusting take {adjustment.take}</h2>
      {made.picture !== picture && (
        <span className="muted">Made from picture {made.picture}. The new take will be too.</span>
      )}
      <HeightSetting
        inputRef={box}
        text={adjustment.height}
        usable={height !== null}
        game={height === gameHeight ? null : `The game says ${meshHeight(gameHeight)}.`}
        tag={
          height !== made.height ? (
            was(meshHeight(made.height))
          ) : made.height === gameHeight ? (
            <span className="muted">from the game</span>
          ) : null
        }
        onType={(text) => onChange({ ...adjustment, height: text })}
      />
      <FacingSetting
        value={facing}
        onChange={(next) => onChange({ ...adjustment, facing: next })}
      />
      <DetailSetting
        kind={made.kind}
        value={detail}
        tag={detail !== made.detail && was(DETAIL_LABEL[made.detail])}
        onChange={(next) => onChange({ ...adjustment, detail: next })}
      />
      {hasTexture(made.kind) && (
        <TextureSetting
          value={texture}
          tag={texture !== made.texture && was(TEXTURE_LABEL[made.texture])}
          onChange={(next) => onChange({ ...adjustment, texture: next })}
        />
      )}
      <ColourSetting
        kind={made.kind}
        value={colour}
        tag={colour !== made.colour && was(COLOUR_LABEL[made.colour])}
        onChange={(next) => onChange({ ...adjustment, colour: next })}
      />
      <div className="mesh-make">
        <button className="btn" type="button" onClick={onCancel}>
          Cancel <kbd>Esc</kbd>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          {...off(
            reason ? 'Make is off; the reason is below.' : false,
            busy && 'Wait for the current change to finish.',
          )}
          onClick={() => height !== null && onMake(height)}
        >
          Make 1 take
        </button>
      </div>
      <span className="muted">{reason || adjustEstimate(seconds)}</span>
    </>
  )
}
