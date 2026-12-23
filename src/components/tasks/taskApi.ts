import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { newRowId, rowIdFrom, saveRow, type Change, type SaveResult } from '@/lib/outbox';
import { nextDueDate, nextRecurrenceDay } from '@/lib/tasks';
import { NotSavedError } from '@/utils/deleteUtils';

export type TaskRow = Tables<'tasks'>;

/** Saves (or keeps on the device) a change to a task. Throws when it was refused. */
const updateTask = async (task: TaskRow, values: Partial<TaskRow>): Promise<SaveResult> => {
  const result = await saveRow({ table: 'tasks', op: 'update', rowId: task.id, values, label: task.title });
  if (result.status === 'failed') throw new NotSavedError(result.message);
  return result;
};

export interface CompletedTask {
  /** Due date of the next occurrence, when one was created. */
  next: string | null;
  result: SaveResult;
}

/**
 * Mark a task done or open again. Completing a repeating task also creates
 * its next occurrence, so routine work (feeding, cleaning, servicing) keeps
 * appearing without being re-entered.
 */
export async function setTaskCompleted(task: TaskRow, completed: boolean): Promise<CompletedTask> {
  // Throws when the change was not saved (a viewer, or a deleted task), so a
  // repeating task never moves on without its current occurrence being done.
  const result = await updateTask(task, {
    status: completed ? 'completed' : 'pending',
    completed_at: completed ? new Date().toISOString() : null,
  });

  // Only a task that was open moves the series on. Ticking an already-done
  // task again changes nothing.
  if (!completed || task.status === 'completed') return { next: null, result };

  const next = nextDueDate(task.due_date, task.recurrence, task.recurrence_day);
  if (!next) return { next: null, result };

  // Unticking and re-ticking a repeating task must not create the next one twice.
  // Without a signal this cannot be looked up; the id below covers that case.
  if (result.status === 'saved') {
    const { data: existing, error: lookupError } = await supabase
      .from('tasks')
      .select('id')
      .eq('farm_id', task.farm_id)
      .eq('title', task.title)
      .eq('recurrence', task.recurrence ?? 'none')
      .eq('due_date', next)
      .limit(1);
    if (lookupError) throw lookupError;
    if (existing && existing.length > 0) return { next, result };
  }

  // Remember the day the series aims for when a short month moved this
  // occurrence earlier (31 Jan, 28 Feb, then 31 Mar again, not 28 Mar).
  const anchor = nextRecurrenceDay(task.due_date, task.recurrence, task.recurrence_day);
  const occurrence: Change = {
    table: 'tasks',
    op: 'insert',
    // The same for every attempt at moving this task on, so it happens once.
    rowId: await rowIdFrom(`${task.id} ${next}`),
    label: task.title,
    values: {
      farm_id: task.farm_id,
      title: task.title,
      description: task.description,
      priority: task.priority,
      task_type: task.task_type,
      related_id: task.related_id,
      assigned_to: task.assigned_to,
      recurrence: task.recurrence,
      due_date: next,
      status: 'pending',
    },
  };
  let created = await saveRow({ ...occurrence, values: { ...occurrence.values, ...(anchor ? { recurrence_day: anchor } : {}) } });
  // A database without the recurrence_day column (migration not applied yet)
  // must still get its next occurrence.
  if (created.status === 'failed' && anchor && (created.code === 'PGRST204' || created.code === '42703')) created = await saveRow(occurrence);
  if (created.status === 'failed') throw new NotSavedError(created.message);
  return { next, result };
}

/** Add a task to a farm, or change one. */
export const saveTask = (farmId: string, task: TaskRow | null, values: Partial<TaskRow> & { title: string }): Promise<SaveResult> =>
  saveRow(
    task
      ? { table: 'tasks', op: 'update', rowId: task.id, values, label: values.title }
      : { table: 'tasks', op: 'insert', rowId: newRowId(), values: { ...values, farm_id: farmId, status: 'pending' }, label: values.title },
  );

/** Move a task to "To do" or "In progress" on the board (reopening it if it was done). */
export const setTaskStatus = (task: TaskRow, status: 'pending' | 'in_progress'): Promise<SaveResult> =>
  updateTask(task, { status, completed_at: null });
