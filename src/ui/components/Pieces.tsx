import type { Piece } from '../../core/whatChanged'

/** Pieces of a sentence, the words that differ highlighted. */
export function Pieces({ pieces }: { pieces: Piece[] }) {
  return pieces.map((piece, i) =>
    piece.mark ? (
      <mark className="changed-mark" key={i}>
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  )
}
