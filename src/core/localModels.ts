import table from '../../worker/models.json'
import type { HubNeeds } from './hubDownload'

/** A model the person downloads and a worker of the studio loads. */
export type LocalModelName = 'meter' | 'matcher' | 'checker' | 'checkerCuda' | 'effects'

/**
 * Each local model's Hugging Face repository and what of it must be on this computer. The table is
 * worker/models.json, beside the workers that load from it (worker/local_models.py), so what counts
 * as downloaded and what is loaded are said in one place.
 */
export const LOCAL_MODELS: Record<LocalModelName, { repo: string; needs: HubNeeds }> = table
