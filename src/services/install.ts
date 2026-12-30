import { computerKind, installCommand } from '../core/computer'

/** The command that installs ffmpeg on this computer, for the messages that ask for it. */
export function installFfmpeg(): string {
  return installCommand('ffmpeg', computerKind(process.platform, process.arch))
}
