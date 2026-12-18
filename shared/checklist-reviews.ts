import { z } from 'zod';

export const reasons = ['Vergessen', 'Hohes Arbeitsaufkommen', 'Technisches Problem', 'Personalausfall', 'Sonstiges'] as const;
export const storeSchema = z.enum(['JP23','KP5','TS17']);
export const reviewFields = z.object({
  employee: z.string().trim().min(1).max(100),
  reason: z.enum(reasons),
  action: z.string().trim().min(1).max(2000),
  followUp: z.boolean(),
  author: z.string().trim().min(1).max(100),
});
export type ReviewFields = z.infer<typeof reviewFields>;
export type Review = ReviewFields & { createdAt: string; revision: number };
export type MissingEntry = { categoryId: string; categoryName: string; store: string; shiftType: string };
export type ReviewedEntry = MissingEntry & { history: Review[] };
export type ReviewReport = { date: string; missing: ReviewedEntry[]; submittedCount: number; totalMissing: number };
export function entryKey(entry: Pick<MissingEntry,'categoryId'|'store'|'shiftType'>) {
  return [entry.store,entry.categoryId,entry.shiftType].join(':');
}
export function yesterdayBerlin(now = new Date()) {
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(now);
  return new Date(Date.parse(today) - 86400000).toISOString().slice(0,10);
}
export const reportDate = z.string().date().refine(d => d <= yesterdayBerlin());
export const reviewInput = reviewFields.extend({
  date: reportDate, store: storeSchema, shiftType: z.string().min(1).max(80),
  targets: z.array(z.object({ categoryId: z.string().min(1).max(100), revision: z.number().int().nonnegative() })).min(1).max(100)
    .refine(rows => new Set(rows.map(r => r.categoryId)).size === rows.length),
});

export function todayBerlin(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Berlin'}).format(now);
}
export const doughCheckInput = z.object({
  date: z.string().date(), store: storeSchema, checked: z.boolean(),
  author: z.string().trim().min(1).max(200), adjustment: z.string().trim().min(1).max(2000),
});
export type DoughReport = {
  date: string;
  checks: (z.infer<typeof doughCheckInput> & {createdAt: string})[];
};
