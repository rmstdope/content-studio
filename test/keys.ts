/** Where the one live test that pays ElevenLabs finds the developer's key, when opted in to. */
export const LIVE_ELEVENLABS_KEY = 'CONTENT_STUDIO_LIVE_ELEVENLABS_KEY'

/** Takes the developer's API keys out of `environment`, where the studio would find them. */
export function withholdKeys(environment: Record<string, string | undefined>): void {
  const eleven = environment.ELEVENLABS_API_KEY
  if (environment.CONTENT_STUDIO_LIVE_ELEVENLABS === '1' && eleven !== undefined) {
    environment[LIVE_ELEVENLABS_KEY] = eleven
  }
  delete environment.FISH_AUDIO_API_KEY
  delete environment.ELEVENLABS_API_KEY
}
