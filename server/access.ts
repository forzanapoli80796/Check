import { randomBytes, createHmac } from 'node:crypto';
import type { Express, Request, Response, RequestHandler } from 'express';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { accessLimits, accessSessions, appSettings } from '@shared/schema';
import { db } from './db';
import { digest, encoded, hashPassword, matchesPassword } from './passwords';
import { issueAccess, roleFor } from './checklist-reviews';
import { setCateringAdminCookie } from './catering-routes';

const hour = 3600000;
const cookie = '__Host-forzacheck';
const options = { httpOnly:true, secure:true, sameSite:'none' as const, partitioned:true, path:'/' };
const clearRole = {role:null,roleKey:null,roleExpiresAt:null};
type Level = 'app' | 'management' | 'admin';
function sessionId(req: Request) {
  const raw = req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1);
  return raw && /^[a-f0-9]{64}$/.test(raw) ? digest(raw) : undefined;
}

// Default-deny: additional routes require admin unless explicitly assigned here.
export function permitted(method: string, path: string, level: Level) {
  if (level === 'admin') return true;
  if (path.startsWith('/api/checklist-reviews')) return level === 'management';
  if (method === 'GET') return /^\/api\/(categories(\/[^/]+(\/subcategories)?)?|tasks|teig-production(\/[^/]+\/[^/]+)?|whiteboard\/[^/]+|whiteboard-image|whiteboard-reads\/check|terminal-quiz\/random|terminal\/catering-today|terminal\/catering-print\/[^/]+|access\/session)$/.test(path);
  if (method === 'POST') return /^\/api\/(checklists|inventory-items|employee-messages|whiteboard|upload\/whiteboard-image|whiteboard-reads|terminal-quiz\/verify|terminal\/catering-print|admin\/verify|management\/verify|access\/(logout|leave-role))$/.test(path);
  return (method==='PATCH' || method==='DELETE') && /^\/api\/whiteboard\/[^/]+$/.test(path);
}

export const guard: RequestHandler = async (req,res,next) => {
  const path = req.path;
  if (!/^\/(api|objects)(\/|$)/i.test(path)) return next();
  res.set('Cache-Control','private, no-store');
  // Printer callbacks authenticate with their own store keys.
  if (/^\/api\/(cloudprnt|epson-sdp)\/[^/]+\/[^/]+$/.test(path)) return next();
  if (!['GET','HEAD'].includes(req.method) && req.get('X-Forza-Request') !== '1') return void res.sendStatus(403);
  if (path === '/api/access/login' && req.method==='POST') return next();
  try {
    const id = sessionId(req);
    const [session] = id ? await db.select().from(accessSessions).where(and(eq(accessSessions.id,id),gt(accessSessions.expiresAt,new Date()))) : [];
    if (!session) {
      res.set('X-Login-Required','app');
      return void res.status(401).json({message:'Bitte erneut anmelden.'});
    }
    const role = roleFor(req);
    const level = role && session.role===role && session.roleExpiresAt && session.roleExpiresAt>new Date() &&
      session.roleKey===digest(req.get('X-Review-Access')!) ? role : 'app';
    if (!permitted(req.method,path,level)) {
      if (level==='app' && req.get('X-Review-Access')) res.set('X-Login-Required','role');
      return void res.status(403).json({message:'Keine Berechtigung.'});
    }
    res.locals.level = level;
    res.locals.sessionId = session.id;
    next();
  } catch { res.sendStatus(503); }
};

// One shared, atomic counter per network address and login type, across server instances.
async function reserveAttempt(req: Request, res: Response, level: Level) {
  const address = req.get('x-forwarded-for')?.split(',').pop()?.trim() || req.ip || 'unknown';
  const id = createHmac('sha256',process.env.SESSION_SECRET!).update(`login:${level}:${address}`).digest('hex');
  const untilTime = new Date(Date.now()+15*60000);
  const [row] = await db.insert(accessLimits).values({id,attempts:1,untilTime}).onConflictDoUpdate({
    target:accessLimits.id, set:{
      attempts:sql`case when access_limits.until_time <= now() then 1 else access_limits.attempts+1 end`,
      untilTime:sql`case when access_limits.until_time <= now() then excluded.until_time else access_limits.until_time end`,
    },
  }).returning();
  if (row.attempts <= 8) return id;
  res.set('Retry-After',String(Math.max(1,Math.ceil((row.untilTime.getTime()-Date.now())/1000))));
  res.status(429).json({message:'Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.'});
}
function login(level: Level): RequestHandler {
  return async (req,res) => {
    try {
      const attempt = await reserveAttempt(req,res,level);
      if (!attempt) return;
      const key = `${level}_password`;
      const [setting] = await db.select().from(appSettings).where(eq(appSettings.settingKey,key));
      const code = req.body?.code;
      if (!setting || !await matchesPassword(code,setting.settingValue)) {
        return void res.status(401).json({message:'Anmeldung fehlgeschlagen.'});
      }
      const upgraded = !encoded(setting.settingValue) ? await hashPassword(code) : undefined;
      const raw = randomBytes(32).toString('hex');
      await db.transaction(async tx=>{
        const [current] = await tx.select().from(appSettings).where(eq(appSettings.settingKey,key)).for('update');
        if (current?.settingValue !== setting.settingValue) throw new Error('Sign-in changed');
        if (upgraded) await tx.update(appSettings).set({settingValue:upgraded}).where(eq(appSettings.settingKey,key));
        await tx.delete(accessLimits).where(eq(accessLimits.id,attempt));
        if (level==='app') {
          const previous = sessionId(req);
          if (previous) await tx.delete(accessSessions).where(eq(accessSessions.id,previous));
          await tx.delete(accessSessions).where(lt(accessSessions.expiresAt,new Date()));
          await tx.delete(accessLimits).where(lt(accessLimits.untilTime,new Date()));
          await tx.insert(accessSessions).values({id:digest(raw),expiresAt:new Date(Date.now()+24*hour)});
        } else {
          const proof = issueAccess(res,level);
          const updated = await tx.update(accessSessions).set({role:level,roleKey:digest(proof),roleExpiresAt:new Date(Date.now()+8*hour)})
            .where(eq(accessSessions.id,res.locals.sessionId)).returning({id:accessSessions.id});
          if (!updated.length) throw new Error('Expired');
        }
      });
      if (level==='app') res.cookie(cookie,raw,{...options,maxAge:24*hour});
      if (level==='admin') setCateringAdminCookie(res);
      res.json({success:true});
    } catch (error:any) { console.error('Sign-in unavailable',error.cause?.code ?? error.code ?? error.name); res.status(503).json({message:'Anmeldung derzeit nicht verfügbar.'}); }
  };
}
export async function changePassword(key:string, value:string) {
  const settingValue = await hashPassword(value);
  await db.transaction(async tx=>{
    await tx.insert(appSettings).values({settingKey:key,settingValue}).onConflictDoUpdate({target:appSettings.settingKey,set:{settingValue,updatedAt:new Date()}});
    if (key==='app_password') await tx.delete(accessSessions);
    else await tx.update(accessSessions).set(clearRole).where(eq(accessSessions.role,key.split('_')[0]));
  });
}
export function registerAccess(app: Express) {
  app.post('/api/access/login',login('app'));
  app.post('/api/admin/verify',login('admin'));
  app.post('/api/management/verify',login('management'));
  app.get('/api/access/session',(_req,res)=>res.json({level:res.locals.level}));
  app.post(['/api/access/logout','/api/access/leave-role'],async(req,res)=>{
    try {
      const current = eq(accessSessions.id,res.locals.sessionId);
      if (req.path.endsWith('/logout')) {
        await db.delete(accessSessions).where(current);
        res.clearCookie(cookie,options);
      } else await db.update(accessSessions).set(clearRole).where(current);
      res.clearCookie('catering_admin',{...options,path:'/api/catering-events'});
      res.sendStatus(204);
    } catch {res.sendStatus(503);}
  });
}
