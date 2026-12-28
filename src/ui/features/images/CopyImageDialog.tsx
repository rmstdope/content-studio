import { useRef, useState } from 'react'
import {
  NOTHING_TO_COPY,
  NO_COPY_MATCH,
  PICTURE_GONE,
  copyFooter,
  copyWindowTitle,
  otherShapeLine,
  filterCopySources,
  type CopyGroup,
  type CopySource,
} from '../../../core/imageCopy'
import { START_FIT, type CopyFit } from '../../../core/imageFit'
import { standingMark } from '../../../core/pictureStanding'
import { useTakeMeasure } from '../../api/images'
import { CopyFitPane } from './CopyFitPane'
import { ImagePickerDialog } from './ImagePickerDialog'

/** Where another picture starts: only the way carries over from the last one. */
const startOf = (fit: CopyFit): CopyFit => ({ ...START_FIT, way: fit.way })

/**
 * The window that copies another image's picture into `title` as a take: `ImagePickerDialog` over
 * every image with a chosen take, by act, with how the picked picture will look beside it.
 * `onCopy` does the copying, with the fit shown, and closes it. It owns the pick's fit only.
 */
export function CopyImageDialog({
  title,
  size,
  groups,
  onCopy,
  onClose,
}: {
  /** The title of the image the copy goes into. */
  title: string
  /** That image's size. */
  size: { width: number; height: number }
  groups: readonly CopyGroup[]
  onCopy: (source: CopySource, fit: CopyFit) => void
  onClose: () => void
}) {
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [fit, setFit] = useState(START_FIT)
  // The pick as it is now, for a double click, whose handler may be older than its first click.
  const last = useRef<string | null>(null)
  // The picked image as the list has it now, so a take chosen on it meanwhile is measured anew.
  const picked = groups.flatMap((g) => g.images).find((i) => i.id === pickedId) ?? null
  const measure = useTakeMeasure(picked)
  const gone = picked !== null && measure.data === null

  function pick(source: CopySource | null) {
    if ((source?.id ?? null) === last.current) return
    last.current = source?.id ?? null
    setPickedId(last.current)
    setFit(startOf)
  }

  return (
    <ImagePickerDialog
      title={copyWindowTitle(title)}
      listLabel="Images to copy"
      groupsOf={(query) => filterCopySources(groups, query)}
      emptyText={NOTHING_TO_COPY}
      noMatch={NO_COPY_MATCH}
      subline={(image) =>
        image.cropped ? (
          <span className="faint small">{otherShapeLine(image.size)}</span>
        ) : image.scaled ? (
          <span className="faint small">{image.size}</span>
        ) : (
          <span className="faint small">
            Take {image.take} {standingMark(image)}
          </span>
        )
      }
      footer={(source) => copyFooter(source.title, source.take)}
      confirm="Copy as a take"
      blocked={gone ? PICTURE_GONE : null}
      onPick={pick}
      side={(source) => (
        <CopyFitPane source={source} size={size} measure={measure.data} fit={fit} onFit={setFit} />
      )}
      onUse={(source) => {
        if (source.id !== last.current) onCopy(source, startOf(fit))
        else if (!gone) onCopy(source, fit)
      }}
      onClose={onClose}
    />
  )
}
