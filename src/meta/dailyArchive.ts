import type { Save } from '../app/model';
import { canResumeDaily, dailyResultRetentionStart, dateAvailable } from './calendar';

/** Keep playable attempts and compact older wins into read-only receipts. */
export function compactDailyArchive(save: Save): boolean {
  const {inactive,effectiveDay} = save.meta;
  const first = dailyResultRetentionStart(effectiveDay);
  let changed = false;
  for (const [key,{attempt,result}] of Object.entries(inactive)) {
    if (attempt.mode !== 'daily' || !attempt.dayKey || attempt.dayKey >= first || canResumeDaily(attempt)) continue;
    if (!result && dateAvailable(effectiveDay, attempt.dayKey)) continue;
    if (result) (save.meta.archivedDailyResults ??= {})[attempt.dayKey] = result;
    delete inactive[key];
    changed = true;
  }
  return changed;
}
