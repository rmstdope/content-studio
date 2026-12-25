import type { ProjectSummary } from '../../../core/summary'
import type { WalkRoute } from '../../route'
import { currentWalkAct } from '../../scenesText'
import { NoScenes } from '../scenes/NoScenes'
import { WalkPage } from './WalkPage'

/** A Walk through page: an act's places one after another; how to set Scenes up when the project has none. */
export function WalkView({ summary, route }: { summary: ProjectSummary; route: WalkRoute }) {
  const { scenes } = summary
  const act = scenes && currentWalkAct(scenes, route)
  if (!act) return <NoScenes />
  return <WalkPage key={act.id} act={act} route={route} summary={summary} />
}
