import {
  EDIT_MODEL_IDS,
  editMenuEntry,
  editShortEntry,
  imageWarning,
  type EditModelId,
  type ImageDownload,
} from '../../../core/imageModels'
import { WORDS_ONLY_ENTRY } from '../../../core/imagePatchLike'
import { useFigures } from '../../api'
import { off } from '../../off'
import { MenuFace } from '../../components/MenuFace'

/**
 * The menu choosing which model makes new patch takes, built like an image's own takes menu: no
 * heading; closed it shows the model's short name and time, open each entry its full name and
 * time, with what is wrong with a model (not on this computer, download incomplete, last take
 * failed) after it. Under it, the same warning for the model it is on.
 */
export function EditModelMenu({
  value,
  onChange,
  downloads,
  failed,
  label,
  visible = false,
  why,
  wordsOnly = false,
  hidden = [],
}: {
  /** Models this computer can't run, which the menu leaves out. */
  hidden?: EditModelId[]
  /** The patch is to look like a picture, which Qwen Image Edit cannot take: its entry is greyed. */
  wordsOnly?: boolean
  value: EditModelId
  onChange: (model: EditModelId) => void
  downloads: Record<EditModelId, ImageDownload>
  /** The models whose last take failed. */
  failed: EditModelId[]
  /** The menu's name for screen readers. */
  label: string
  /** Shows the label above the menu; otherwise the menu is named for screen readers only. */
  visible?: boolean
  /** Why the menu is off; null or false when it is on. */
  why?: string | false | null
}) {
  const figures = useFigures()
  const stateOf = (id: EditModelId) => ({ download: downloads[id], failed: failed.includes(id) })
  const warning = imageWarning(stateOf(value))
  return (
    <div className="edit-model">
      {visible && (
        <span className="lbl" aria-hidden="true">
          {label}
        </span>
      )}
      <MenuFace text={editShortEntry(value, figures)}>
        <select
          className="takes-model"
          aria-label={label}
          value={value}
          {...off(why)}
          onChange={(event) => onChange(event.target.value as EditModelId)}
        >
          {EDIT_MODEL_IDS.filter((id) => !hidden.includes(id)).map((id) =>
            wordsOnly && id === 'qwen-edit' ? (
              <option key={id} value={id} disabled>
                {WORDS_ONLY_ENTRY}
              </option>
            ) : (
              <option key={id} value={id}>
                {editMenuEntry(id, stateOf(id), figures)}
              </option>
            ),
          )}
        </select>
      </MenuFace>
      {warning && <span className="faint small">{warning}</span>}
    </div>
  )
}
