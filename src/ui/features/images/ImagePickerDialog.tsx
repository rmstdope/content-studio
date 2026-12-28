import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { CopyGroup, CopySource } from '../../../core/imageCopy'
import { Overlay } from '../../components/Overlay'
import { containerKeys, keepFocusOnBackdrop } from '../../components/containerKeys'
import { off } from '../../off'

/**
 * A window that picks one image of the game: a search line over a grid of pictures in groups.
 * Picking a cell enables the confirm button; double click or Enter on a picked cell uses it too.
 * Esc, Cancel, ✕ and the backdrop close it with nothing changed. It owns only the search and the
 * pick. `side` puts a right half beside the pictures.
 */
export function ImagePickerDialog({
  title,
  listLabel,
  groupsOf,
  initial = null,
  emptyText,
  noMatch,
  subline,
  footer,
  confirm,
  blocked = null,
  onPick,
  side,
  onUse,
  onClose,
}: {
  title: string
  /** The grid's name for screen readers. */
  listLabel: string
  /** The groups shown for a search; with none, every image there is. */
  groupsOf: (query: string) => CopyGroup[]
  /** The image already picked when the window opens. */
  initial?: string | null
  /** Said when there is no image at all, and when the search matches none. */
  emptyText: string
  noMatch: (query: string) => string
  /** The line under a cell's title. */
  subline: (image: CopySource) => ReactNode
  /** The foot's left side once an image is picked. */
  footer: (image: CopySource) => string
  confirm: string
  /** Why the confirm button is off although an image is picked; null when it is not. */
  blocked?: string | null
  /** Told of every pick, and of a pick that is gone (null). */
  onPick?: (image: CopySource | null) => void
  /** A right half beside the pictures, shown for the pick; with one the window is wider. */
  side?: (picked: CopySource | null) => ReactNode
  onUse: (image: CopySource) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(initial)
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const shown = groupsOf(query)
  const everything = groupsOf('').flatMap((g) => g.images)
  const source = everything.find((i) => i.id === picked) ?? null
  const empty = everything.length === 0
  // Tab enters the grid once, at the pick or else the first image shown; the arrows move inside it.
  const visible = shown.flatMap((g) => g.images)
  const tabStop = (visible.some((i) => i.id === picked) ? picked : visible[0]?.id) ?? null

  useEffect(() => search.current?.focus(), [])
  // A pick that left the list (the list was refreshed underneath) is forgotten.
  useEffect(() => {
    if (picked && !source) pick(null)
  })

  function pick(image: CopySource | null) {
    setPicked(image?.id ?? null)
    onPick?.(image)
  }

  const cells = () => [...(root.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]

  function onKeyDown(event: KeyboardEvent) {
    // The page's own keys are not heard while the window is open.
    event.nativeEvent.stopPropagation()
    const target = event.target as HTMLElement
    const onCell = target.getAttribute('role') === 'option'
    if (event.key === 'Enter' && onCell) {
      event.preventDefault()
      const cell = everything.find((i) => i.id === target.dataset.image)
      if (cell && cell.id === picked) onUse(cell)
      else if (cell) pick(cell)
      return
    }
    const arrows = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']
    if (!arrows.includes(event.key)) return
    const stops = cells()
    if (target === search.current) {
      if (event.key !== 'ArrowDown') return
      event.preventDefault()
      stops[0]?.focus()
      return
    }
    if (!onCell) return
    event.preventDefault()
    const at = stops.indexOf(target)
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight'
    if (!forward && at === 0 && event.key === 'ArrowUp') {
      search.current?.focus()
      return
    }
    stops[Math.max(0, Math.min(stops.length - 1, at + (forward ? 1 : -1)))]?.focus()
  }

  const pictures = (
    <>
      <input
        ref={search}
        className="filter"
        placeholder="Find an image…"
        aria-label="Find an image…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="modal-list copy-body" role="listbox" aria-label={listLabel}>
        {empty ? (
          <div className="faint small modal-note">{emptyText}</div>
        ) : shown.length === 0 ? (
          <div className="faint small modal-note">{noMatch(query)}</div>
        ) : (
          shown.map((group) => (
            <div className="group" key={group.id}>
              <div className="label">{group.title}</div>
              <div className="copy-grid">
                {group.images.map((image) => (
                  <button
                    tabIndex={tabStop === image.id ? 0 : -1}
                    key={image.id}
                    type="button"
                    role="option"
                    className={`copy-cell${picked === image.id ? ' sel' : ''}`}
                    data-image={image.id}
                    aria-selected={picked === image.id}
                    title={image.title}
                    onClick={() => pick(image)}
                    onDoubleClick={() => onUse(image)}
                  >
                    <img
                      src={`/api/images/${encodeURIComponent(image.id)}/takes/${image.take}`}
                      alt=""
                    />
                    <span className="copy-title">{image.title}</span>
                    {subline(image)}
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </>
  )

  return (
    <Overlay>
      <div className="modal-back" onMouseDown={keepFocusOnBackdrop(onClose)}>
        <div
          className={`modal copy-modal${side ? ' with-side' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="image-picker-title"
          {...containerKeys({ onEscape: onClose, modal: true, onKeyDown })}
          ref={root}
        >
          <div className="copy-head">
            <h3 id="image-picker-title">{title}</h3>
            <button type="button" className="btn btn-ghost" aria-label="✕" onClick={onClose}>
              ✕
            </button>
          </div>
          {side ? (
            <div className={`copy-cols${source ? '' : ' nothing-picked'}`}>
              <div className="copy-left">{pictures}</div>
              {side(source)}
            </div>
          ) : (
            pictures
          )}
          <div className="modal-actions copy-foot">
            <span className="muted small grow">{source ? footer(source) : ''}</span>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              {...off(source ? blocked : 'Pick an image first.')}
              onClick={() => source && !blocked && onUse(source)}
            >
              {confirm}
            </button>
          </div>
        </div>
      </div>
    </Overlay>
  )
}
