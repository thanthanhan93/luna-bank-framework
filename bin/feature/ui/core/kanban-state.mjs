// Bank UI kanban shared mutable state. Used by: bin/feature/serve.html, bin/feature/ui/views/kanban/sidebar.mjs.

/**
 * @typedef {{ usedPercent?: number | null, resetsAt?: string | null }} QuotaSlot
 * @typedef {{ cli?: string, name?: string, error?: string, session?: QuotaSlot | null, weekly?: QuotaSlot | null }} QuotaRow
 * @typedef {{ rows?: QuotaRow[], errors?: Record<string, string | undefined> }} QuotaData
 * @typedef {{ data: QuotaData | null, error: string | null, fetchedAt: number, inFlight: Promise<void> | null }} QuotaState
 * @typedef {{ proj: string, item?: string, key?: string, title?: string, n?: number, at: string, text: string, rec?: string, recLetter?: string, opts?: Array<{ key: string, text: string }> }} QuestionRow
 * @typedef {{ rows?: QuestionRow[] }} QuestionsData
 * @typedef {{ data: QuestionsData | null, error: string | null, fetchedAt: number, inFlight: Promise<void> | null }} QuestionsState
 */

/** @type {{ quotaState: QuotaState, questionsState: QuestionsState }} */
export const kb = {
  quotaState: { data: null, error: null, fetchedAt: 0, inFlight: null },
  questionsState: { data: null, error: null, fetchedAt: 0, inFlight: null },
};
