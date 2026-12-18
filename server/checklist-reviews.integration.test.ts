import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { sql } from 'drizzle-orm';
import { issueAccess, registerReviewRoutes } from './checklist-reviews';
import { checklistReviews } from '@shared/schema';
import { yesterdayBerlin, type ReviewReport } from '@shared/checklist-reviews';
import { db, pool } from './db';

test('Berlin yesterday around midnight',()=>{
  assert.equal(yesterdayBerlin(new Date('2026-03-29T22:30:00Z')),'2026-03-29');
});

test('daily reviews: scope, required fields, batch, history, conflict and unchanged counts',async()=>{
  const app = express();
  app.use(express.json());
  // Only this isolated test process issues synthetic role sessions.
  app.get('/test/:role',(req,res)=>{issueAccess(res,req.params.role==='admin'?'admin':'management');res.end();});
  registerReviewRoutes(app);
  const server = app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const base = `http://127.0.0.1:${(server.address() as {port:number}).port}`;
  const author = `test-${randomUUID()}`;
  try {
    const headersFor = async (role:string)=>({'X-Review-Access':(await fetch(`${base}/test/${role}`)).headers.get('X-Review-Access')!});
    const manager = await headersFor('management');
    const admin = await headersFor('admin');
    const url = `${base}/api/checklist-reviews`;
    const date = '2001-01-02';
    const store = 'JP23';
    const all = `${url}?date=${date}`;
    const one = `${all}&store=${store}`;
    assert.equal((await fetch(one)).status,401);
    assert.equal((await fetch(all,{headers:manager})).status,400);
    assert.equal((await fetch(all,{headers:admin})).status,200);
    const read = async ():Promise<ReviewReport> => (await fetch(one,{headers:manager})).json();
    const before = await read();
    assert.ok(before.missing.every(e=>e.store===store));
    const entries = before.missing.filter(e=>!e.history.length);
    const shiftType = entries.find(e=>entries.some(other=>other!==e && e.shiftType===other.shiftType))!.shiftType;
    const targets = entries.filter(e=>e.shiftType===shiftType).slice(0,2).map(e=>({categoryId:e.categoryId,revision:0}));
    const data = {date,store,targets,shiftType,employee:'Test',reason:'Vergessen',action:'Testnotiz',author,followUp:true};
    const save = async (changes:object={})=>(await fetch(url,{method:'POST',headers:{...manager,'Content-Type':'application/json'},body:JSON.stringify({...data,...changes})})).status;
    assert.equal(await save({action:' '}),400);
    assert.equal(await save({date:'2099-01-01'}),400);
    assert.equal(await save(),201);
    assert.equal(await save(),409);
    assert.equal(await save({targets:[{...targets[0],revision:1}],followUp:false}),201);
    const after = await read();
    assert.equal(after.totalMissing,before.totalMissing);
    assert.equal(after.submittedCount,before.submittedCount);
    const histories = targets.map(t=>after.missing.find(e=>e.categoryId===t.categoryId && e.shiftType===shiftType)!.history);
    assert.deepEqual(histories.map(h=>h.map(n=>n.followUp)),[[false,true],[true]]);
    assert.equal(histories[0][0].author,author);
    assert.ok(Date.parse(histories[0][0].createdAt));
  } finally {
    server.close();
    await db.delete(checklistReviews).where(sql`${checklistReviews.details}->>'author' = ${author}`);
    await pool.end();
  }
});
