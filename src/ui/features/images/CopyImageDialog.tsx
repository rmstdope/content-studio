import {
  NOTHING_TO_COPY,
  NO_COPY_MATCH,
  copyFooter,
  copyWindowTitle,
  croppedLine,
  scaledLine,
  filterCopySources,
  type CopyGroup,
  type CopySource,
} from '../../../core/imageCopy'
import { ImagePickerDialog } from './ImagePickerDialog'
import { standingMark } from '../../../core/pictureStanding'

/**
 * The window that copies another image's picture into `title` as a take: `ImagePickerDialog` over
 * every image with a chosen take, by act. `onCopy` does the copying and closes it.
 */
export function CopyImageDialog({
  title,
  groups,
  onCopy,
  onClose,
}: {
  /** The title of the image the copy goes into. */
  title: string
  groups: readonly CopyGroup[]
  onCopy: (source: CopySource) => void
  onClose: () => void
}) {
  return (
    <ImagePickerDialog
      title={copyWindowTitle(title)}
      listLabel="Images to copy"
      groupsOf={(query) => filterCopySources(groups, query)}
      emptyText={NOTHING_TO_COPY}
      noMatch={NO_COPY_MATCH}
      subline={(image) =>
        image.cropped ? (
          <span className="small copy-cropped">{croppedLine(image.size)}</span>
        ) : image.scaled ? (
          <span className="faint small">{scaledLine(image.size)}</span>
        ) : (
          <span className="faint small">
            Take {image.take} {standingMark(image)}
          </span>
        )
      }
      footer={(source) => copyFooter(source.title, source.take)}
      confirm="Copy as a take"
      onUse={onCopy}
      onClose={onClose}
    />
  )
}
