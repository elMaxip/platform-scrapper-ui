// Qué hace el scraper cuando modificas o eliminas la búsqueda que está corriendo.
//
// Two settings, both in `[monitor]`, both about the same awkward moment: the
// user saves while the scraper is in the middle of the very search they saved.
// The monitor cannot ask, so it has to have been told.
//
//   apply_changes_while_running   the default, on. The new settings go into the
//                                 search already under way and it carries on.
//                                 Off restores what the monitor used to do
//                                 always: drop the search and start the next.
//   on_delete_running             what deleting the running search means.
//                                 "stop" (the default) ends it now, "finish"
//                                 lets it run to the end and notify first.
//
// They are separate on purpose. Editing a search is a change of mind about what
// its results should be — the results are still wanted — while deleting it is a
// change of mind about wanting them at all, and one answer cannot serve both.
// Neither ever stops the *scraper*: the loop carries straight on to whatever is
// next in the queue.
//
// What "applied immediately" can honestly mean has a boundary, and it is not
// this setting's business — it is the monitor's. Filters read once per listing
// (keywords, sellers, ratings, prompts, notification targets) take effect on
// the very next listing. Anything that went into the URL the search is already
// paging through (the city, the price band, the phrases) cannot, and the
// monitor names those rather than claiming them; see `AppliedChange.live` and
// the notice on the Estado screen.

import type { TomlValue } from './toml'

/** What deleting a search that is running right now does to it. */
export type OnDeleteRunning = 'stop' | 'finish'

export interface LiveEditsDraft {
  /** Take an edit into the search already under way, rather than dropping it. */
  applyWhileRunning: boolean
  onDeleteRunning: OnDeleteRunning
}

/** The keys this module owns inside `[monitor]`. */
export const APPLY_WHILE_RUNNING_KEY = 'apply_changes_while_running'
export const ON_DELETE_RUNNING_KEY = 'on_delete_running'

/**
 * What the monitor does when `[monitor]` says nothing.
 *
 * On, and "stop": the defaults are the behaviour most people expect from the
 * words "guardar" and "eliminar", which is why they are the defaults rather
 * than the safe-looking opposite.
 */
export function defaultLiveEdits(): LiveEditsDraft {
  return { applyWhileRunning: true, onDeleteRunning: 'stop' }
}

export function liveEditsFromFields(fields: Record<string, unknown>): LiveEditsDraft {
  const apply = fields[APPLY_WHILE_RUNNING_KEY]
  const onDelete = String(fields[ON_DELETE_RUNNING_KEY] ?? '').trim().toLowerCase()
  return {
    // Only an explicit `false` turns it off. A key the file does not mention,
    // and a value that is not a boolean at all, both mean "the default" —
    // which is what the monitor's own loader does with them.
    applyWhileRunning: apply !== false,
    onDeleteRunning: onDelete === 'finish' ? 'finish' : 'stop',
  }
}

/**
 * The `[monitor]` pairs for this draft.
 *
 * Both keys are always written, defaults included. They change what happens to
 * work in progress, so a file that is explicit about them is a file whose
 * behaviour someone can read off it — and `undefined` here would delete the key
 * and leave the answer to a default the user cannot see.
 */
export function liveEditsToFields(draft: LiveEditsDraft): Record<string, TomlValue | undefined> {
  return {
    [APPLY_WHILE_RUNNING_KEY]: draft.applyWhileRunning,
    [ON_DELETE_RUNNING_KEY]: draft.onDeleteRunning,
  }
}
