import { ReadFailed } from '../../api/core'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  isCounted,
  sameValue,
  settingProblem,
  type EditField,
  type SettingData,
} from '../../../core/settingsEdit'
import type { SettingEffect } from '../../../services/settingsEdit'
import { useSaveSetting, useSettingEffect } from '../../api'
import { off } from '../../off'
import { effectWords, newName, savedWords, valueWords, type EffectWords } from '../../settingsText'
import { orStudioStopped } from '../../studioStopped'
import { problemLine } from '../../../core/failure'

/** How long a value rests before what it affects is counted, so a dragged slider asks once. */
const REST_MS = 200

/** What a control holds: a number's field as typed, a choice, words, or a phrase per language. */
type Draft = SettingData

/** The value a draft stands for: null for a number field that holds none. */
function parsed(field: EditField, draft: Draft): SettingData | null {
  if (field.control === 'slider' || field.control === 'number') {
    const text = String(draft).trim()
    const number = Number(text)
    return text === '' || !Number.isFinite(number) ? null : number
  }
  if (field.control !== 'phrases') return draft
  // An emptied phrase is taken out of the file.
  return Object.fromEntries(Object.entries(draft as Record<string, string>).filter(([, v]) => v))
}

/** `value` once it has stayed the same for a moment. */
function useRested<T>(value: T): T {
  const [rested, setRested] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setRested(value), REST_MS)
    return () => clearTimeout(timer)
  }, [value])
  return rested
}

/**
 * A setting opened under its row: its control, what saving the value in it affects, and Cancel and
 * Save. Nothing is written until Save; closing it drops what was typed.
 */
export function SettingEditor({
  field,
  file,
  partLabel,
  onClose,
  onSaved,
}: {
  field: EditField
  /** The project file as written, which some limits are read from. */
  file: unknown
  partLabel: string
  onClose: () => void
  /** The save is done; `line` says what it affected. */
  onSaved: (line: string) => void
}) {
  const [draft, setDraft] = useState<Draft>(() =>
    field.control === 'slider' || field.control === 'number' ? String(field.value) : field.value,
  )
  // The value as the panel opened: a save over one written by hand since is refused every time,
  // until the panel is opened again on it.
  const [was] = useState(field.value)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const control =
      form.current?.querySelector<HTMLElement>('[data-control][aria-pressed="true"]') ??
      form.current?.querySelector<HTMLElement>('[data-control]')
    control?.focus()
  }, [])

  const value = parsed(field, draft)
  const problem = settingProblem(file, field, value)
  const same = !problem && sameValue(value, field.value)
  const counted = !problem && !same && isCounted(field.key)
  const json = JSON.stringify(value)
  const rested = useRested(json)
  const effect = useSettingEffect(field.key, value, counted && rested === json)
  const counting = counted && (rested !== json || effect.isFetching || effect.isPending)
  const uncounted = !counted || counting ? null : effectFailure(effect.data, effect.error)

  const save = useSaveSetting()
  const failed = save.data && !save.data.ok ? (problemLine(save.data.problems[0]) ?? '') : null
  const unsaved = save.error
    ? orStudioStopped(save.error, save.error.message)
    : (failed as string | null)

  const why = save.isPending
    ? 'Saving.'
    : problem
      ? problem
      : same
        ? "That's the value it has now."
        : counting
          ? 'Working out what this affects.'
          : uncounted
            ? uncounted
            : null

  const change = (next: Draft) => {
    if (save.data || save.error) save.reset()
    setDraft(next)
  }
  const submit = () => {
    if (why !== null) return
    save.mutate(
      { key: field.key, value, was },
      { onSuccess: (result) => result.ok && onSaved(savedWords(result.effect)) },
    )
  }
  const keys = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Escape' && !save.isPending) onClose()
    // A slider and a number do not send their form by themselves in every browser.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      submit()
    }
  }

  let box: (EffectWords & { spinner?: true }) | null = null
  if (problem) box = null
  else if (same) box = { tone: 'calm', rest: "That's the value it has now." }
  else if (counting) box = { tone: 'calm', rest: 'Working out what this affects…', spinner: true }
  else if (!uncounted) {
    const affected: SettingEffect =
      counted && effect.data?.ok ? effect.data.effect : { kind: 'none' }
    box = effectWords(affected, field.key, partLabel)
  }

  const title = newName(field.name)
  return (
    <form
      ref={form}
      className="setting-editor"
      aria-label={title}
      noValidate
      onKeyDown={keys}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="setting-editor-top">
        <strong className="setting-editor-title">{title}</strong>
        <div className="setting-control">
          <Control field={field} label={title} draft={draft} bad={!!problem} onChange={change} />
          <span className="setting-meta">
            Now {valueWords(field.value)}
            {field.range && ` · ${field.range}`}
          </span>
          {field.fallback !== undefined && !sameValue(value, field.fallback) && (
            <button
              type="button"
              className="setting-change"
              onClick={() =>
                change(field.control === 'choice' ? field.fallback! : String(field.fallback))
              }
            >
              Use default ({valueWords(field.fallback)})
            </button>
          )}
          {problem && <span className="setting-problem">{problem}</span>}
        </div>
      </div>
      {unsaved !== null && (
        <div className="setting-fx bad" role="alert">
          <strong>Couldn&apos;t save the project file.</strong>
          <span>{unsaved}</span>
        </div>
      )}
      {uncounted !== null && (
        <div className="setting-fx bad" role="alert">
          <strong>Couldn&apos;t work out what this affects.</strong>
          <span>{uncounted}</span>
        </div>
      )}
      {box && (
        <div className={`setting-fx ${box.tone}`} role="status">
          {box.spinner && <span className="setting-spinner" aria-hidden="true" />}
          {box.strong && <strong>{box.strong}</strong>}
          {box.rest}
          {box.more && (
            <>
              {' '}
              <strong>{box.more.strong}</strong>
              {box.more.rest}
            </>
          )}
        </div>
      )}
      <div className="setting-actions">
        <button
          type="button"
          className="btn"
          {...off(save.isPending && 'Saving.')}
          onClick={() => {
            if (!save.isPending) onClose()
          }}
        >
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" {...off(why)}>
          {save.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}

/** Why what a value affects could not be counted, or null if it could. */
function effectFailure(
  answer: ReturnType<typeof useSettingEffect>['data'],
  error: Error | null,
): string | null {
  if (error) {
    const file = error instanceof ReadFailed ? error.file : undefined
    return orStudioStopped(error, file ? `${file}: ${error.message}` : error.message) as string
  }
  return answer && !answer.ok ? (problemLine(answer.problems[0]) ?? '') : null
}

/** The control of a setting: see `SettingControl`. */
function Control({
  field,
  label,
  draft,
  bad,
  onChange,
}: {
  field: EditField
  label: string
  draft: Draft
  bad: boolean
  onChange: (draft: Draft) => void
}) {
  const invalid = bad || undefined
  if (field.control === 'choice') {
    return (
      <div className="setting-seg" role="group" aria-label={label}>
        {field.choices!.map((choice) => (
          <button
            key={choice}
            type="button"
            data-control
            aria-pressed={choice === draft}
            onClick={() => onChange(choice)}
          >
            {choice}
          </button>
        ))}
      </div>
    )
  }
  if (field.control === 'phrases') {
    const phrases = draft as Record<string, string>
    return (
      <div className="setting-phrases">
        {field.languages!.map(({ code, placeholder }) => (
          <label key={code}>
            <span className="mono">{code}</span>
            <input
              type="text"
              data-control
              aria-label={`${label}, ${code}`}
              aria-invalid={invalid}
              placeholder={placeholder}
              value={phrases[code] ?? ''}
              onChange={(e) => onChange({ ...phrases, [code]: e.target.value })}
            />
          </label>
        ))}
      </div>
    )
  }
  if (field.control === 'text') {
    return (
      <input
        type="text"
        className="setting-words"
        data-control
        aria-label={label}
        aria-invalid={invalid}
        value={String(draft)}
        onChange={(e) => onChange(e.target.value)}
      />
    )
  }
  return (
    <div className="setting-number">
      {field.control === 'slider' && (
        <input
          type="range"
          aria-label={`${label}, slider`}
          min={field.min}
          max={field.max}
          step={field.step}
          value={Number(draft) || 0}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {/* Text, so that what is typed is kept and judged, not dropped by the browser. */}
      <input
        type="text"
        inputMode="decimal"
        data-control
        aria-label={label}
        aria-invalid={invalid}
        value={String(draft)}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}
