import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Express, Request, Response, RequestHandler } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { checklistReviews, dailyDoughChecks } from '@shared/schema';
import { todayBerlin, doughCheckInput, entryKey, reviewInput, reportDate, storeSchema, type Review } from '@shared/checklist-reviews';
import { MANAGEMENT_PASSWORD_KEY } from '@shared/management';
import { missingReport } from './missing-report';
import { db } from './db';

type Role = 'management' | 'admin';
function sign(payload: string) {
  if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET fehlt');
  return createHmac('sha256',process.env.SESSION_SECRET).update(`reviews:${payload}`).digest('hex');
}
export function issueAccess(res: Response, role: Role) {
  const payload = `${role}.${Date.now()+8*3600000}.${randomUUID()}`;
  const proof = `${payload}.${sign(payload)}`;
  res.set('Cache-Control','no-store').set('X-Review-Access',proof);
  return proof;
}
export function roleFor(req: Request) {
  const [role, expiry, nonce, signature] = (req.get('X-Review-Access') || '').split('.');
  if ((role !== 'admin' && role !== 'management') || !(Number(expiry)>Date.now()) || !/^[a-f0-9]{64}$/.test(signature || '')) return;
  if (timingSafeEqual(Buffer.from(signature), Buffer.from(sign(`${role}.${expiry}.${nonce}`)))) return role;
}
const denied = (res: Response) => res.status(401).json({message:'Bitte erneut anmelden.'});
const adminOnly: RequestHandler = (req,res,next) => {
  if (roleFor(req) !== 'admin') return void denied(res);
  next();
};
export async function reviewReport(date: string, store?: string) {
  const report = await missingReport(date, store);
  const rows = await db.select().from(checklistReviews).where(and(eq(checklistReviews.date,date),
    store ? eq(checklistReviews.store,store) : undefined)).orderBy(desc(checklistReviews.revision));
  const histories = new Map<string,Review[]>();
  for (const row of rows) {
    const key = entryKey(row);
    const history = histories.get(key) ?? [];
    history.push({...row.details,revision:row.revision,createdAt:row.createdAt.toISOString()});
    histories.set(key, history);
  }
  return {...report,missing:report.missing.map(entry=>({...entry,history:histories.get(entryKey(entry)) ?? []}))};
}
export function registerReviewRoutes(app: Express) {
  // Only admins may read or change role passwords, including via backup and restore.
  app.use(['/api/admin/backup','/api/admin/restore'],adminOnly);
  app.use('/api/app-settings/:key',(req,res,next)=>{
    if (['admin_password',MANAGEMENT_PASSWORD_KEY].includes(req.params.key)) return adminOnly(req,res,next);
    next();
  });
  const doughPath = '/api/checklist-reviews/dough';
  app.get(doughPath, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const role = roleFor(req);
    if (!role) return denied(res);
    const store = storeSchema.optional().safeParse(req.query.store);
    if (!store.success || (role === 'management' && !store.data)) return res.sendStatus(400);
    const date = todayBerlin();
    try {
      const checks = await db.select().from(dailyDoughChecks).where(and(
        eq(dailyDoughChecks.date, date), store.data ? eq(dailyDoughChecks.store, store.data) : undefined,
      ));
      res.json({date, checks});
    } catch { res.sendStatus(500); }
  });
  app.post(doughPath, async (req, res) => {
    const role = roleFor(req);
    if (!role) return denied(res);
    const parsed = doughCheckInput.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const data = parsed.data;
    if (data.date !== todayBerlin()) return res.sendStatus(409);
    try {
      const rows = await db.insert(dailyDoughChecks).values(data).onConflictDoNothing().returning();
      res.sendStatus(rows.length ? 201 : 409);
    } catch { res.sendStatus(500); }
  });
  app.get('/api/checklist-reviews',async(req,res)=>{
    res.set('Cache-Control','no-store');
    const role = roleFor(req);
    if (!role) return denied(res);
    const date = reportDate.safeParse(req.query.date);
    const store = storeSchema.optional().safeParse(req.query.store);
    if (!date.success || !store.success || (role==='management' && !store.data)) return res.sendStatus(400);
    try { res.json(await reviewReport(date.data,store.data)); }
    catch { res.status(500).json({message:'Stellungnahmen konnten nicht geladen werden.'}); }
  });
  app.post('/api/checklist-reviews',async(req,res)=>{
    if (!roleFor(req)) return denied(res);
    const parsed = reviewInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({message:'Bitte alle Pflichtfelder ausfüllen.'});
    const {date,store,shiftType,targets,...details} = parsed.data;
    const conflict = () => res.status(409).json({message:'Die Liste wurde inzwischen geändert. Bitte neu laden und den Verlauf prüfen.'});
    try {
      const report = await reviewReport(date,store);
      if (!targets.every(t=>report.missing.some(e=>e.categoryId===t.categoryId && e.shiftType===shiftType && (e.history[0]?.revision ?? 0)===t.revision))) return conflict();
      // Single atomic insert, deterministic revision keys prevent concurrent overwrites.
      await db.insert(checklistReviews).values(targets.map(({categoryId,revision})=>({
        id: JSON.stringify([date,store,shiftType,categoryId,revision+1]),date,store,categoryId,shiftType,revision:revision+1,details,
      })));
      res.sendStatus(201);
    } catch (err:any) {
      if ((err.cause?.code ?? err.code)==='23505') return conflict();
      res.status(500).json({message:'Speichern fehlgeschlagen. Bitte erneut versuchen.'});
    }
  });
}
