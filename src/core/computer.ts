/** The computer the studio runs on, as far as what it can make here differs. */
export type ComputerKind = 'mac' | 'linux' | 'other'

/** A Mac with Apple silicon, a Linux PC, or anything else. */
export function computerKind(platform: string, arch: string): ComputerKind {
  if (platform === 'darwin' && arch === 'arm64') return 'mac'
  return platform === 'linux' ? 'linux' : 'other'
}

/** The command that installs a tool the studio needs: Ubuntu's on a Linux PC, else brew's. */
export function installCommand(tool: 'ffmpeg' | 'uv' | 'git', computer: ComputerKind): string {
  if (computer !== 'linux') return `brew install ${tool}`
  return tool === 'uv'
    ? 'curl -LsSf https://astral.sh/uv/install.sh | sh'
    : `sudo apt install ${tool}`
}

/** Beside a model in a menu, on a Linux PC without git. */
export const NEEDS_GIT = 'needs git'

/** Why making is off while git is what is missing. */
export const GIT_MISSING_WHY = 'git was not found. Setup says what is missing.'

/** Why a model of a Linux PC cannot run without git, as its maker says it. */
export const GIT_NOT_FOUND = 'git was not found.'

/** One NVIDIA card: its name without the maker's, and its memory. */
export interface NvidiaCard {
  name: string
  memoryMiB: number
}

/** The cards in `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits`. */
export function parseCards(output: string): NvidiaCard[] {
  return output.split('\n').flatMap((line) => {
    const found = /^\s*(.+?),\s*(\d+)\s*$/.exec(line)
    if (!found) return []
    return [{ name: found[1]!.replace(/^NVIDIA\s+/, ''), memoryMiB: Number(found[2]) }]
  })
}

/** The cards in a sentence: how many, what they are and how much memory each has. */
export function cardsSentence(cards: readonly NvidiaCard[]): string {
  const told = cards.map((c) => `${c.name}, ${Math.round(c.memoryMiB / 1024)} GB`)
  const alike = told.length > 1 && told.every((one) => one === told[0])
  return alike ? `${told.length} × ${told[0]} each.` : `${told.join(' and ')}.`
}
