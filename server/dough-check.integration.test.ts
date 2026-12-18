import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { sql } from 'drizzle-orm';
import { issueAccess, registerReviewRoutes } from './checklist-reviews';
import { todayBerlin } from '@shared/checklist-reviews';
import { db, pool } from './db';

test('Teigkontrolle: Tageswechsel, Pflichtnotiz, getrennte Filialen und einmalige Antwort', async t => {
  assert.equal(todayBerlin(new Date('2026-12-15T23:10:00Z')), '2026-12-16');
  const app = express();
  app.use(express.json());
  app.get('/test/:role',(req,res)=>{issueAccess(res,req.params.role==='admin'?'admin':'management');res.end();});
  registerReviewRoutes(app);
  const server = app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const base = `http://127.0.0.1:${(server.address() as {port:number}).port}`;
  try {
    await db.transaction(async tx=>{
      // Test only on the isolated connection, never write to the store's daily answers.
      await tx.execute(sql`CREATE TEMP TABLE daily_dough_checks (LIKE public.daily_dough_checks INCLUDING ALL) ON COMMIT DROP`);
      t.mock.method(db,'select',tx.select.bind(tx));
      t.mock.method(db,'insert',tx.insert.bind(tx));
      const headersFor = async (role:string)=>({'X-Review-Access':(await fetch(`${base}/test/${role}`)).headers.get('X-Review-Access')!});
      const manager = await headersFor('management');
      const admin = await headersFor('admin');
      const url = `${base}/api/checklist-reviews/dough`;
      const save = async (changes:object, headers=manager)=>(await fetch(url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({date:todayBerlin(),store:'JP23',author:'Test',checked:true,adjustment:'20 mehr',...changes})})).status;
      assert.equal((await fetch(url)).status,401);
      assert.equal((await fetch(url,{headers:manager})).status,400);
      assert.equal(await save({checked:false,adjustment:" "},admin),400);
      assert.equal(await save({date:'2000-01-01'}),409);
      assert.equal(await save({adjustment:'  '}),400);
      assert.equal(await save({}),201);
      assert.equal(await save({checked:false}),409);
      assert.equal(await save({store:'TS17',checked:false,adjustment:undefined}),400);
      assert.equal(await save({store:'TS17',checked:false,adjustment:'Lieferverzug'},admin),201);
      assert.equal(await save({store:'TS17'}),409);
      const report = await (await fetch(url,{headers:admin})).json();
      assert.equal(report.checks.length,2);
      assert.equal(report.checks.find((r:any)=>r.store==='JP23').adjustment,'20 mehr');
      const single = await (await fetch(`${url}?store=TS17`,{headers:manager})).json();
      assert.equal(single.checks.length,1);
      assert.equal(single.checks[0].checked,false);
      assert.equal(single.checks[0].adjustment,'Lieferverzug');
    });
  } finally { server.close(); await pool.end(); }
});
