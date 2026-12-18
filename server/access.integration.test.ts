import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db, pool } from './db';
import { guard, registerAccess, changePassword } from './access';
import { appSettings, accessLimits } from '@shared/schema';
import { encoded, matchesPassword } from './passwords';

test('Isolated sign-in, employee workflow, elevated roles and revocation', async t=>{
  const app = express();
  app.use(guard,express.json());
  registerAccess(app);
  app.use('/api',(_req,res)=>res.sendStatus(204));
  const server = app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const base = `http://127.0.0.1:${(server.address() as {port:number}).port}/api`;
  try {
    await db.transaction(async tx=>{
      await tx.execute(sql`CREATE TEMP TABLE app_settings (LIKE public.app_settings INCLUDING ALL) ON COMMIT DROP`);
      await tx.execute(sql`CREATE TEMP TABLE access_sessions (LIKE public.access_sessions INCLUDING ALL) ON COMMIT DROP`);
      await tx.execute(sql`CREATE TEMP TABLE access_limits (LIKE public.access_limits INCLUDING ALL) ON COMMIT DROP`);
      for (const method of ['select','insert','update','delete','transaction'] as const) t.mock.method(db,method,tx[method].bind(tx));
      const codes = {app:randomUUID(),admin:randomUUID(),management:randomUUID()};
      await tx.insert(appSettings).values(Object.entries(codes).map(([role,settingValue])=>({settingKey:`${role}_password`,settingValue})));
      const headers:Record<string,string> = {'X-Forza-Request':'1','Content-Type':'application/json'};
      const request = (path:string,method='GET',code?:string)=>fetch(base+path,{method,headers,body:code?JSON.stringify({code}):undefined});
      assert.equal((await request('/categories')).status,401);
      assert.equal((await request('/admin/verify','POST')).status,401);
      const signed = await request('/access/login','POST',codes.app);
      assert.equal(signed.status,200);
      const cookie = signed.headers.get('set-cookie')!;
      assert.ok(cookie.includes('HttpOnly') && cookie.includes('Secure') && cookie.includes('Partitioned'));
      headers.cookie=cookie.split(';')[0];
      for(const [path,method] of [['/categories','GET'],['/tasks','GET'],['/checklists','POST'],['/whiteboard/JP23','GET'],['/terminal/catering-today','GET'],['/terminal-quiz/verify','POST']]) assert.equal((await request(path,method)).status,204);
      for(const path of ['/admin/backup','/checklist-reviews','/app-settings/app_password','/checklists','/catering-events']) assert.equal((await request(path)).status,403);
      assert.equal((await request('/tasks','PUT')).status,403);
      const elevate = async (role:'admin'|'management')=>{
        const response=await request(`/${role}/verify`,'POST',codes[role]);
        assert.equal(response.status,200);
        headers['X-Review-Access']=response.headers.get('x-review-access')!;
      };
      await elevate('management');
      assert.equal((await request('/checklist-reviews')).status,204);
      assert.equal((await request('/admin/backup')).status,403);
      assert.equal((await request('/access/leave-role','POST')).status,204);
      assert.equal((await request('/checklist-reviews')).status,403);
      await elevate('admin');
      assert.equal((await request('/admin/backup')).status,204);
      assert.ok((await tx.select().from(appSettings)).every(s=>encoded(s.settingValue)));
      await changePassword('admin_password',randomUUID());
      assert.equal((await request('/admin/backup')).status,403);
      assert.equal((await request('/access/logout','POST')).status,204);
      assert.equal((await request('/categories')).status,401);
      assert.equal((await request('/access/login','POST',codes.app)).status,200);
      const [row]=await tx.select().from(appSettings).then(rows=>rows.filter(r=>r.settingKey==='app_password'));
      assert.ok(await matchesPassword(codes.app,row.settingValue));
      await request('/access/login','POST',' ');
      await tx.update(accessLimits).set({attempts:8});
      assert.equal((await request('/access/login','POST',codes.app)).status,429);
    });
  } finally {server.close();await pool.end();}
});
