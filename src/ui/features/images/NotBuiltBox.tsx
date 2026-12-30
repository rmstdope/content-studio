/**
 * The red box on the tab of a part not built for this computer yet: what can't be made, and that
 * what is already made can still be looked at and chosen. No way to Setup: nothing there helps.
 * Nothing for any other maker answer.
 */
export function NotBuiltBox({
  maker,
}: {
  maker: { ok: true } | { ok: false; message: string; fix?: string; notYet?: true }
}) {
  if (maker.ok || !maker.notYet) return null
  return (
    <div className="errbox" role="alert">
      <div className="errbox-text">
        <strong>{maker.message}</strong>
        <span className="muted small">{maker.fix}</span>
      </div>
    </div>
  )
}
