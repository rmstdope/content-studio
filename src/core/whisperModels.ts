/**
 * The MLX community's full-weight conversions of OpenAI's Whisper models: `whisper-<size>`, some
 * with `-mlx` after it. A quantized or distilled one is not the same model.
 */
const MLX_WHISPER =
  /^mlx-community\/whisper-((?:tiny|base|small|medium)(?:\.en)?|large(?:-v[123])?|large-v3-turbo)(?:-mlx)?$/

/**
 * The name openai-whisper knows the same weights by, for a project's Whisper model (named as the
 * Mac's mlx-whisper loads it); null when a Linux PC cannot run that model.
 */
export function pcWhisperName(model: string): string | null {
  return MLX_WHISPER.exec(model)?.[1] ?? null
}
