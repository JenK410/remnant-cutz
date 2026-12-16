require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const nodemailer = require('nodemailer');
const webpush = require('web-push');
const defaults = require('./defaults');

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'require' ? { rejectUnauthorized: true } : undefined });
const PORT = process.env.PORT || 3000;
let TZ = process.env.BUSINESS_TIMEZONE || 'America/Chicago';
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc:["'self'"], imgSrc:["'self'","data:"], styleSrc:["'self'","'unsafe-inline'","https://fonts.googleapis.com"], fontSrc:["'self'","https://fonts.gstatic.com"], scriptSrc:["'self'"], connectSrc:["'self'"] }}}));
app.use(express.json({limit:'16kb'}));
app.get(['/booking','/booking.html'], (req,res)=>res.redirect(302,'https://jonthebarber4.booksy.com/a/'));
app.use(express.static(path.join(__dirname,'public'), { extensions:['html'] }));

const sha = x => crypto.createHash('sha256').update(x).digest('hex');
const cookie = req => Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split('=').map(decodeURIComponent))).rc_session;
const auth = async (req,res,next) => {
  try { const raw=cookie(req); if(!raw) return res.status(401).json({error:'Sign in required'});
    const q=await pool.query('SELECT s.owner_id,s.csrf_token,o.email,o.name FROM sessions s JOIN owner_profiles o ON o.id=s.owner_id WHERE s.token_hash=$1 AND s.expires_at>now()', [sha(raw)]);
    if(!q.rowCount) return res.status(401).json({error:'Session expired'}); req.owner=q.rows[0];
    if(!['GET','HEAD'].includes(req.method) && req.get('x-csrf-token')!==req.owner.csrf_token) return res.status(403).json({error:'Request verification failed'});
    next();
  } catch(e){ next(e); }
};
const loginAttempts=new Map();
const bookingAttempts=new Map();
const expirePending=()=>pool.query("UPDATE appointments SET status='declined',updated_at=now() WHERE status='pending' AND created_at<now()-(SELECT pending_expiration_minutes FROM business_settings WHERE id=1)*interval '1 minute'").catch(()=>{});
let bookingSettingPromise;
const ensureBookingSetting=()=>bookingSettingPromise||(bookingSettingPromise=pool.query('ALTER TABLE business_settings ADD COLUMN IF NOT EXISTS booking_enabled boolean NOT NULL DEFAULT true').catch(e=>{bookingSettingPromise=null;throw e}));
const expiryTimer=setInterval(expirePending,60_000); expiryTimer.unref();
app.get('/api/owner/ready',async(req,res,next)=>{try{const q=await pool.query('SELECT to_regclass($1) AS appointments,to_regclass($2) AS services',[ 'public.appointments','public.services']);res.json({ready:Boolean(q.rows[0].appointments&&q.rows[0].services)})}catch(e){next(e)}});
app.get('/api/booking-status',async(req,res,next)=>{try{await ensureBookingSetting();const q=await pool.query('SELECT booking_enabled FROM business_settings WHERE id=1');res.json({enabled:q.rows[0]?.booking_enabled!==false})}catch(e){next(e)}});
app.post('/api/login', async(req,res,next)=>{
  try { const ip=req.ip, entry=loginAttempts.get(ip)||{n:0,until:0}; if(entry.until>Date.now()) return res.status(429).json({error:'Too many attempts. Try again later.'});
    const email=String(req.body.email||'').trim().toLowerCase(), password=String(req.body.password||'');
    const u=await pool.query('SELECT id,email,name,password_hash FROM owner_profiles WHERE email=$1',[email]);
    const valid=u.rowCount && u.rows[0].password_hash && await new Promise(resolve=>crypto.scrypt(password,Buffer.from(u.rows[0].password_hash.split(':')[0],'hex'),64,(e,key)=>resolve(!e&&crypto.timingSafeEqual(key,Buffer.from(u.rows[0].password_hash.split(':')[1],'hex')))));
    if(!valid){entry.n++; if(entry.n>=6){entry.n=0;entry.until=Date.now()+15*60*1000;} loginAttempts.set(ip,entry); return res.status(401).json({error:'Email or password is incorrect'});}
    loginAttempts.delete(ip); const token=crypto.randomBytes(32).toString('base64url'), csrf=crypto.randomBytes(24).toString('base64url');
    await pool.query('INSERT INTO sessions(token_hash,owner_id,csrf_token,expires_at) VALUES($1,$2,$3,now()+interval \'12 hours\')',[sha(token),u.rows[0].id,csrf]);
    res.setHeader('Set-Cookie',`rc_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${req.secure||process.env.NODE_ENV==='production'?'; Secure':''}`);
    res.json({name:u.rows[0].name,csrf});
  } catch(e){next(e)}
});
app.post('/api/owner/setup-password',async(req,res,next)=>{
  try{
    const email=String(req.body.email||'').trim().toLowerCase(),token=String(req.body.token||''),password=String(req.body.password||'');
    if(!/^\S+@\S+\.\S+$/.test(email)||token.length<32||password.length<8)return res.status(400).json({error:'Enter the owner email, setup link, and a password with at least 8 characters.'});
    const salt=crypto.randomBytes(16),hash=await new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(e,k)=>e?reject(e):resolve(k)));
    const updated=await pool.query('UPDATE owner_profiles SET password_hash=$1,setup_token_hash=NULL,setup_token_expires_at=NULL WHERE email=$2 AND setup_token_hash=$3 AND setup_token_expires_at>now() RETURNING id',[`${salt.toString('hex')}:${hash.toString('hex')}`,email,sha(token)]);
    if(!updated.rowCount)return res.status(400).json({error:'This setup link is invalid or already used. Ask the site owner for a new link.'});
    await pool.query('DELETE FROM sessions WHERE owner_id=$1',[updated.rows[0].id]);res.json({ok:true,message:'Password saved. You can now sign in.'});
  }catch(e){next(e)}
});
app.post('/api/logout',auth,async(req,res,next)=>{try{await pool.query('DELETE FROM sessions WHERE token_hash=$1',[sha(cookie(req))]);res.setHeader('Set-Cookie','rc_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');res.json({ok:true})}catch(e){next(e)}});
app.get('/api/session',auth,(req,res)=>res.json({name:req.owner.name,csrf:req.owner.csrf_token}));
app.get('/api/services',async(req,res)=>{try{const q=await pool.query('SELECT id,name,description,starting_price FROM services WHERE is_active=true ORDER BY display_order,id');res.json(q.rows)}catch{res.json(defaults.services.filter(s=>s.is_active))}});
app.get('/api/hours',async(req,res)=>{try{const q=await pool.query('SELECT * FROM business_hours ORDER BY day_of_week');res.json(q.rows.map(r=>({day_of_week:r.day_of_week,windows:r.is_open?[[String(r.opening_time).slice(0,5),String(r.closing_time).slice(0,5)],...(r.second_opening_time?[[String(r.second_opening_time).slice(0,5),String(r.second_closing_time).slice(0,5)]]:[])]:[]})))}catch{res.json(defaults.hours.map(({day_of_week,windows})=>({day_of_week,windows})))}});

const localParts = (date,time) => {
  const [y,m,d]=date.split('-').map(Number),[h,min]=time.slice(0,5).split(':').map(Number);
  // Iteratively resolve a wall-clock time in the configured IANA timezone to UTC.
  const target=Date.UTC(y,m-1,d,h,min); let guess=target;
  for(let i=0;i<3;i++){const parts=new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess));const get=t=>Number(parts.find(p=>p.type===t).value);const represented=Date.UTC(get('year'),get('month')-1,get('day'),get('hour'),get('minute'));guess+=target-represented;}
  return new Date(guess);
};
const localDate = date => { const [y,m,d]=date.split('-').map(Number); return new Date(Date.UTC(y,m-1,d,12)); };
app.get('/api/calendar',async(req,res)=>{
  try{
    await ensureBookingSetting();
    const bookingState=(await pool.query('SELECT booking_enabled FROM business_settings WHERE id=1')).rows[0];if(bookingState?.booking_enabled===false)return res.json({dates:[],enabled:false});
    const days=Math.min(90,Math.max(1,Number.parseInt(req.query.days||'60',10)||60));
    await expirePending();
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const [y,m,d]=today.split('-').map(Number), first=new Date(Date.UTC(y,m-1,d,12)), last=new Date(first);last.setUTCDate(last.getUTCDate()+days-1);
    const dateKey=dt=>`${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,'0')}-${String(dt.getUTCDate()).padStart(2,'0')}`;
    const hoursRows=(await pool.query('SELECT * FROM business_hours')).rows, hoursByDay=new Map(hoursRows.map(row=>[row.day_of_week,row]));
    const settings=(await pool.query('SELECT timezone,minimum_notice_hours,maximum_advance_days,appointment_duration,buffer_minutes FROM business_settings WHERE id=1')).rows[0];
    const duration=Number(settings.appointment_duration)+Number(settings.buffer_minutes);
    const rangeStart=new Date(Date.now()-(36*3600000)),rangeEnd=localParts(dateKey(last),'23:59');
    const [booked,blocked]=await Promise.all([
      pool.query("SELECT starts_at,occupied_until FROM appointments WHERE status IN ('pending','confirmed') AND starts_at<$2 AND occupied_until>$1",[rangeStart,rangeEnd]),
      pool.query('SELECT starts_at,ends_at FROM blocked_times WHERE starts_at<$2 AND ends_at>$1',[rangeStart,rangeEnd])
    ]);
    const minStart=new Date(Date.now()+(settings.minimum_notice_hours||12)*3600000),maxDate=new Date(Date.now()+(settings.maximum_advance_days||60)*86400000),available=[];
    for(let offset=0;offset<days;offset++){
      const dt=new Date(first);dt.setUTCDate(first.getUTCDate()+offset);const date=dateKey(dt),row=hoursByDay.get(dt.getUTCDay());
      const windows=row?.is_open?[[row.opening_time,row.closing_time],...(row.second_opening_time?[[row.second_opening_time,row.second_closing_time]]:[])]:[];
      const slots=[];
      for(const [open,close] of windows){const spanStart=localParts(date,String(open).slice(0,5)),spanEnd=localParts(date,String(close).slice(0,5));
        for(let t=spanStart.getTime();t+duration*60000<=spanEnd.getTime();t+=15*60000){if(t<minStart.getTime()||t>maxDate.getTime())continue;const end=t+duration*60000;
          if(booked.rows.some(x=>t<new Date(x.occupied_until).getTime()&&end>new Date(x.starts_at).getTime()))continue;
          if(blocked.rows.some(x=>t<new Date(x.ends_at).getTime()&&end>new Date(x.starts_at).getTime()))continue;
          const start=new Date(t);slots.push({value:start.toISOString(),label:new Intl.DateTimeFormat('en-US',{timeZone:TZ,hour:'numeric',minute:'2-digit'}).format(start)});
        }
      }
      if(slots.length)available.push({date,label:new Intl.DateTimeFormat('en-US',{timeZone:TZ,weekday:'long',month:'long',day:'numeric'}).format(new Date(`${date}T12:00:00Z`)),slots});
    }
    res.json({dates:available});
  }catch(e){console.error('Calendar lookup failed:',e.message);res.status(503).json({error:'Live availability is temporarily unavailable. Please try again shortly.'})}
});
app.get('/api/availability',async(req,res,next)=>{
  try { await ensureBookingSetting();const bookingState=(await pool.query('SELECT booking_enabled FROM business_settings WHERE id=1')).rows[0];if(bookingState?.booking_enabled===false)return res.json({slots:[],enabled:false});const date=String(req.query.date||''); if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:'Choose a valid date'});
    await expirePending();
    const noon=localDate(date), day=noon.getUTCDay(); const hours=(await pool.query('SELECT * FROM business_hours WHERE day_of_week=$1',[day])).rows[0];
    const settings=(await pool.query('SELECT timezone,minimum_notice_hours,maximum_advance_days,appointment_duration,buffer_minutes FROM business_settings WHERE id=1')).rows[0];
    const duration=Number(settings.appointment_duration)+Number(settings.buffer_minutes);
    const windows=hours?.is_open?[[hours.opening_time,hours.closing_time],...(hours.second_opening_time?[[hours.second_opening_time,hours.second_closing_time]]:[])]:[];
    if(!windows.length)return res.json({slots:[]});
    const spans=windows.map(([open,close])=>[localParts(date,open),localParts(date,close)]);
    const from=spans[0][0], close=spans[spans.length-1][1];
    const minStart=new Date(Date.now()+(settings.minimum_notice_hours||12)*3600000), maxDate=new Date(Date.now()+(settings.maximum_advance_days||60)*86400000);
    if(from>maxDate || close<minStart)return res.json({slots:[]});
    const booked=await pool.query("SELECT starts_at,occupied_until FROM appointments WHERE status IN ('pending','confirmed') AND starts_at<$2 AND occupied_until>$1",[from,close]);
    const blocked=await pool.query('SELECT starts_at,ends_at FROM blocked_times WHERE starts_at<$2 AND ends_at>$1',[from,close]);
    const slots=[]; for(const [spanStart,spanEnd] of spans) for(let t=spanStart.getTime();t+duration*60000<=spanEnd.getTime();t+=15*60000){ if(t<minStart.getTime())continue;const end=t+duration*60000;
      if(booked.rows.some(x=>t<new Date(x.occupied_until).getTime()&&end>new Date(x.starts_at).getTime()))continue;
      if(blocked.rows.some(x=>t<new Date(x.ends_at).getTime()&&end>new Date(x.starts_at).getTime()))continue;
      const dt=new Date(t); slots.push({value:dt.toISOString(),label:new Intl.DateTimeFormat('en-US',{timeZone:TZ,hour:'numeric',minute:'2-digit'}).format(dt)});
    } res.json({slots});
  } catch(e){console.error('Availability lookup failed:',e.message);res.status(503).json({error:'Online booking is being set up. Please check back soon.'})}
});
const mailer=()=>process.env.SMTP_HOST?nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:Number(process.env.SMTP_PORT)===465,auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}:undefined}):null;
async function notify(to,subject,text){if(!to)return;if(process.env.RESEND_API_KEY){const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM||process.env.SMTP_FROM||'Remnant Cutz <onboarding@resend.dev>',to:[to],subject,text})});if(!r.ok)throw new Error(`Email delivery failed (${r.status})`);return}const m=mailer();if(m)await m.sendMail({from:process.env.SMTP_FROM||'Remnant Cutz <no-reply@localhost>',to,subject,text});}
const pushConfigured=()=>Boolean(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY);
if(pushConfigured())webpush.setVapidDetails(process.env.VAPID_SUBJECT||'mailto:remnantcutz@gmail.com',process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
let pushTablePromise;
const ensurePushTable=()=>pushTablePromise||(pushTablePromise=pool.query(`CREATE TABLE IF NOT EXISTS owner_push_subscriptions (
  id bigserial PRIMARY KEY, owner_id bigint NOT NULL REFERENCES owner_profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE, subscription jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
)`));
async function sendOwnerPush(title,body,url){
  if(!pushConfigured())return;
  try{await ensurePushTable()}catch(e){console.warn('Owner push subscriptions are not available:',e.message);return}
  let subs;try{sub=await pool.query('SELECT endpoint,subscription FROM owner_push_subscriptions')}catch(e){console.warn('Owner push subscriptions are not available:',e.message);return}
  await Promise.allSettled(subs.rows.map(async row=>{try{await webpush.sendNotification(row.subscription,JSON.stringify({title,body,url}))}catch(e){if(e.statusCode===404||e.statusCode===410)await pool.query('DELETE FROM owner_push_subscriptions WHERE endpoint=$1',[row.endpoint]);else console.warn('Owner push delivery failed:',e.message)}}));
}
app.get('/api/push/public-key',(req,res)=>{if(!pushConfigured())return res.status(503).json({error:'Push notifications are not configured yet.'});res.json({publicKey:process.env.VAPID_PUBLIC_KEY})});
app.post('/api/owner/push-subscriptions',auth,async(req,res,next)=>{try{if(!pushConfigured())return res.status(503).json({error:'Push notifications are not configured yet.'});const sub=req.body.subscription;if(!sub?.endpoint?.startsWith('https://')||!sub.keys?.p256dh||!sub.keys?.auth)return res.status(400).json({error:'This device did not provide a valid push subscription.'});await ensurePushTable();await pool.query('INSERT INTO owner_push_subscriptions(owner_id,endpoint,subscription) VALUES($1,$2,$3) ON CONFLICT(endpoint) DO UPDATE SET owner_id=EXCLUDED.owner_id,subscription=EXCLUDED.subscription',[req.owner.owner_id,sub.endpoint,JSON.stringify(sub)]);res.json({ok:true})}catch(e){next(e)}});
app.delete('/api/owner/push-subscriptions',auth,async(req,res,next)=>{try{const endpoint=String(req.body.endpoint||'');if(endpoint){await ensurePushTable();await pool.query('DELETE FROM owner_push_subscriptions WHERE owner_id=$1 AND endpoint=$2',[req.owner.owner_id,endpoint])}res.json({ok:true})}catch(e){next(e)}});
app.post('/api/appointments',async(req,res,next)=>{
  const b=req.body||{}; try{
    await ensureBookingSetting();const bookingState=(await pool.query('SELECT booking_enabled FROM business_settings WHERE id=1')).rows[0];if(bookingState?.booking_enabled===false)return res.status(503).json({error:'Online booking is temporarily paused. Please contact Jun directly.'});
    const now=Date.now(),ip=req.ip,prior=(bookingAttempts.get(ip)||[]).filter(t=>now-t<60*60*1000);if(prior.length>=8)return res.status(429).json({error:'Too many requests from this connection. Please try again later.'});prior.push(now);bookingAttempts.set(ip,prior);
    await expirePending();
    const name=String(b.name||'').trim(),email=String(b.email||'').trim().toLowerCase(),phone=String(b.phone||'').trim(),notes=String(b.notes||'').trim().slice(0,1200),service=String(b.service||'');
    if(name.length<2||name.length>100||!/^\S+@\S+\.\S+$/.test(email)||email.length>254||phone.length<7||phone.length>30||!b.policyAccepted||!service||!b.startsAt)return res.status(400).json({error:'Complete all required fields and accept the appointment policy.'});
    const start=new Date(b.startsAt); if(!Number.isFinite(start.getTime())||start.getTime()<Date.now())return res.status(400).json({error:'Choose a future available time.'});
    const client=await pool.connect();let row;
    try{await client.query('BEGIN');await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
      const svc=await client.query('SELECT * FROM services WHERE id=$1 AND is_active=true',[service]);if(!svc.rowCount)throw Object.assign(new Error('This service is no longer available.'),{status:409});
      const local=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(start); const weekday=localDate(local).getUTCDay();
      const hrs=(await client.query('SELECT * FROM business_hours WHERE day_of_week=$1',[weekday])).rows[0]; const settings=(await client.query('SELECT * FROM business_settings WHERE id=1')).rows[0];if(settings.booking_enabled===false)throw Object.assign(new Error('Online booking is temporarily paused. Please contact Jun directly.'),{status:503});
      const startLocal=new Intl.DateTimeFormat('en-US',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(start);
      const intervals=hrs?.is_open?[[hrs.opening_time,hrs.closing_time],...(hrs.second_opening_time?[[hrs.second_opening_time,hrs.second_closing_time]]:[])].map(([a,z])=>[localParts(local,a),localParts(local,z)]):[];
      const duration=Number(settings.appointment_duration),buffer=Number(settings.buffer_minutes),occupied=duration+buffer;
      if(!intervals.some(([a,z])=>start>=a&&start.getTime()+occupied*60000<=z.getTime())||start.getTime()<Date.now()+(settings.minimum_notice_hours||12)*3600000||start.getTime()>Date.now()+(settings.maximum_advance_days||60)*86400000||Number(startLocal.slice(3))%15!==0||start.getUTCSeconds()!==0)throw Object.assign(new Error('That time is no longer available. Please choose another.'),{status:409});
      const block=await client.query("SELECT 1 FROM blocked_times WHERE tstzrange(starts_at,ends_at,'[)') && tstzrange($1::timestamptz,$1::timestamptz+($2::text||' minutes')::interval,'[)')",[start,occupied]);if(block.rowCount)throw Object.assign(new Error('That time is no longer available. Please choose another.'),{status:409});
      row=(await client.query("INSERT INTO appointments(customer_name,customer_email,customer_phone,service_id,starts_at,service_ends_at,occupied_until,customer_notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,starts_at,status",[name,email,phone,service,start,new Date(start.getTime()+duration*60000),new Date(start.getTime()+occupied*60000),notes])).rows[0];await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK');if(e.code==='23P01'||e.code==='40001')e=Object.assign(new Error('That time was just taken. Please choose another.'),{status:409});throw e;}finally{client.release()}
    const s=(await pool.query('SELECT name FROM services WHERE id=$1',[service])).rows[0];const date=new Intl.DateTimeFormat('en-US',{timeZone:TZ,dateStyle:'full',timeStyle:'short'}).format(start);
    const settings=(await pool.query('SELECT owner_email FROM notification_settings WHERE id=1')).rows[0];
    const ownerMessage=`New appointment request — ${name}\n${s.name}\n${date}\n${phone}\n${email}${notes?`\nNotes: ${notes}`:''}\nReview: ${process.env.APP_ORIGIN||''}/owner?page=pending`;
    const noticeSettings=(await pool.query('SELECT owner_email,email_enabled FROM notification_settings WHERE id=1')).rows[0];
    const delivery=await Promise.allSettled([
      noticeSettings?.email_enabled && (process.env.RESEND_API_KEY||process.env.SMTP_HOST) ? notify(noticeSettings.owner_email||settings?.owner_email||process.env.OWNER_EMAIL,`New appointment request — ${name}`,ownerMessage) : Promise.resolve(),
      notify(email,'Remnant Cutz received your request',`Thanks, ${name}. Your request for ${s.name} on ${date} has been received. This is a request, not a confirmed appointment. Jun will follow up.`),
      sendOwnerPush('New appointment request',`${name} requested ${s.name} for ${date}.`,`${process.env.APP_ORIGIN||''}/owner?page=pending`)
    ]);
    for(const result of delivery)if(result.status==='rejected')console.warn('Appointment notification delivery failed:',result.reason?.message||'unknown error');
    res.status(201).json({ok:true,message:'Your request has been received. Jun will review it and follow up to confirm.'});
  }catch(e){next(e)}
});

app.get('/api/owner/appointments',auth,async(req,res,next)=>{try{await expirePending();const q=await pool.query('SELECT a.*,s.name AS service_name,s.starting_price FROM appointments a JOIN services s ON s.id=a.service_id WHERE ($1::text IS NULL OR a.status=$1) ORDER BY a.starts_at', [req.query.status||null]);res.json(q.rows)}catch(e){next(e)}});
app.patch('/api/owner/appointments/:id',auth,async(req,res,next)=>{try{const allowed=['pending','confirmed','declined','cancelled','completed','no-show'];const status=String(req.body.status||'');if(!allowed.includes(status))return res.status(400).json({error:'Invalid status'});const q=await pool.query('UPDATE appointments SET status=$1,owner_notes=COALESCE($2,owner_notes),updated_at=now() WHERE id=$3 RETURNING *',[status,req.body.ownerNotes||null,req.params.id]);if(!q.rowCount)return res.status(404).json({error:'Appointment not found'});const a=q.rows[0],s=(await pool.query('SELECT name FROM services WHERE id=$1',[a.service_id])).rows[0];const date=new Intl.DateTimeFormat('en-US',{timeZone:TZ,dateStyle:'full',timeStyle:'short'}).format(a.starts_at);await notify(a.customer_email,`Remnant Cutz appointment ${status}`,`Your appointment request for ${s.name} on ${date} is ${status}.`);res.json(a)}catch(e){next(e)}});
app.get('/api/owner/settings',auth,async(req,res,next)=>{try{await ensureBookingSetting();const [settings,hours,blocks,services,notifs]=await Promise.all([pool.query('SELECT * FROM business_settings WHERE id=1'),pool.query('SELECT * FROM business_hours ORDER BY day_of_week'),pool.query('SELECT * FROM blocked_times ORDER BY starts_at'),pool.query('SELECT * FROM services ORDER BY display_order,id'),pool.query('SELECT * FROM notification_settings WHERE id=1')]);let pushSubscriptions=0,pushStorageReady=true;try{await ensurePushTable();const pushes=await pool.query('SELECT count(*)::int AS count FROM owner_push_subscriptions WHERE owner_id=$1',[req.owner.owner_id]);pushSubscriptions=pushes.rows[0].count}catch(e){pushStorageReady=false;console.warn('Owner push settings unavailable:',e.message)}res.json({settings:settings.rows[0],hours:hours.rows,blocks:blocks.rows,services:services.rows,notifications:notifs.rows[0],pushSubscriptions,integrations:{email:Boolean(process.env.RESEND_API_KEY||process.env.SMTP_HOST),push:pushConfigured()&&pushStorageReady}})}catch(e){next(e)}});
app.put('/api/owner/booking-status',auth,async(req,res,next)=>{try{await ensureBookingSetting();const enabled=Boolean(req.body.enabled);const q=await pool.query('UPDATE business_settings SET booking_enabled=$1 WHERE id=1 RETURNING booking_enabled',[enabled]);res.json({enabled:q.rows[0].booking_enabled})}catch(e){next(e)}});
app.put('/api/owner/settings',auth,async(req,res,next)=>{try{const {minimum_notice_hours,maximum_advance_days,pending_expiration_minutes,policy,timezone,appointment_duration,buffer_minutes,business_name,barber_name}=req.body;const zone=String(timezone||TZ);new Intl.DateTimeFormat('en-US',{timeZone:zone});const duration=Math.min(240,Math.max(15,Number(appointment_duration)||90)),buffer=Math.min(120,Math.max(0,Number(buffer_minutes)||0)),notice=Math.min(720,Math.max(0,Number(minimum_notice_hours)||0)),advance=Math.min(365,Math.max(1,Number(maximum_advance_days)||60)),expiry=Math.min(10080,Math.max(15,Number(pending_expiration_minutes)||1440));await pool.query('UPDATE business_settings SET minimum_notice_hours=$1,maximum_advance_days=$2,pending_expiration_minutes=$3,policy=$4,timezone=$5,appointment_duration=$6,buffer_minutes=$7,business_name=$8,barber_name=$9 WHERE id=1',[notice,advance,expiry,String(policy||'').slice(0,1200),zone,duration,buffer,String(business_name||'Remnant Cutz').slice(0,100),String(barber_name||'Jun').slice(0,100)]);TZ=zone;res.json({ok:true})}catch(e){next(e)}});
app.put('/api/owner/hours/:day',auth,async(req,res,next)=>{try{const d=Number(req.params.day),{isOpen,opening,closing,secondOpening,secondClosing}=req.body;if(d<0||d>6)return res.status(400).json({error:'Invalid weekday'});if(isOpen&&(!opening||!closing||closing<=opening))return res.status(400).json({error:'Enter a valid first opening period.'});if(Boolean(secondOpening)!==Boolean(secondClosing)||(secondOpening&&secondOpening<=closing))return res.status(400).json({error:'The second period must start after the first period ends and have both times set.'});await pool.query('INSERT INTO business_hours(day_of_week,is_open,opening_time,closing_time,second_opening_time,second_closing_time) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(day_of_week) DO UPDATE SET is_open=EXCLUDED.is_open,opening_time=EXCLUDED.opening_time,closing_time=EXCLUDED.closing_time,second_opening_time=EXCLUDED.second_opening_time,second_closing_time=EXCLUDED.second_closing_time',[d,Boolean(isOpen),isOpen?opening:null,isOpen?closing:null,isOpen?secondOpening||null:null,isOpen?secondClosing||null:null]);res.json({ok:true})}catch(e){next(e)}});
app.post('/api/owner/blocks',auth,async(req,res,next)=>{try{const {startsAt,endsAt,reason}=req.body;if(!startsAt||!endsAt||new Date(endsAt)<=new Date(startsAt))return res.status(400).json({error:'Choose a valid time range'});const conflict=await pool.query("SELECT 1 FROM appointments WHERE status IN ('pending','confirmed') AND tstzrange(starts_at,occupied_until,'[)') && tstzrange($1::timestamptz,$2::timestamptz,'[)')",[startsAt,endsAt]);if(conflict.rowCount)return res.status(409).json({error:'This block overlaps an active appointment.'});const q=await pool.query('INSERT INTO blocked_times(starts_at,ends_at,reason) VALUES($1,$2,$3) RETURNING *',[startsAt,endsAt,String(reason||'Unavailable').slice(0,100)]);res.status(201).json(q.rows[0])}catch(e){next(e)}});
app.delete('/api/owner/blocks/:id',auth,async(req,res,next)=>{try{await pool.query('DELETE FROM blocked_times WHERE id=$1',[req.params.id]);res.json({ok:true})}catch(e){next(e)}});
app.get('/api/owner/blocks',auth,async(req,res,next)=>{try{const q=await pool.query('SELECT * FROM blocked_times ORDER BY starts_at');res.json(q.rows)}catch(e){next(e)}});
app.put('/api/owner/services/:id',auth,async(req,res,next)=>{try{const {name,description,startingPrice,isActive,displayOrder}=req.body,price=Number(startingPrice),id=String(req.params.id);if(!Number.isFinite(price)||price<0||price>10000)return res.status(400).json({error:'Enter a valid service price.'});if(String(name||'').trim().length<2)return res.status(400).json({error:'Enter a service name.'});const q=await pool.query('UPDATE services SET name=$1,description=$2,starting_price=$3,is_active=$4,display_order=$5 WHERE id=$6 RETURNING *',[String(name).trim().slice(0,100),String(description||'').slice(0,1000),price,Boolean(isActive),Number(displayOrder)||0,id]);if(!q.rowCount)return res.status(404).json({error:'Service not found.'});res.json(q.rows[0])}catch(e){next(e)}});
app.post('/api/owner/services',auth,async(req,res,next)=>{try{const {name,description,startingPrice,displayOrder}=req.body,cleanName=String(name||'').trim(),price=Number(startingPrice);if(cleanName.length<2||cleanName.length>100)return res.status(400).json({error:'Enter a service name between 2 and 100 characters.'});if(!Number.isFinite(price)||price<0||price>10000)return res.status(400).json({error:'Enter a valid service price.'});const base=cleanName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48)||'service',id=`${base}-${crypto.randomBytes(3).toString('hex')}`;const q=await pool.query('INSERT INTO services(id,name,description,starting_price,display_order,is_active) VALUES($1,$2,$3,$4,$5,true) RETURNING *',[id,cleanName,String(description||'').slice(0,1000),price,Number(displayOrder)||0]);res.status(201).json(q.rows[0])}catch(e){next(e)}});
app.put('/api/owner/notifications',auth,async(req,res,next)=>{try{const email=String(req.body.ownerEmail||'').trim().toLowerCase(),emailEnabled=Boolean(req.body.emailEnabled);if(emailEnabled&&!/^\S+@\S+\.\S+$/.test(email))return res.status(400).json({error:'Enter a valid notification email.'});const q=await pool.query('UPDATE notification_settings SET owner_email=$1,email_enabled=$2 WHERE id=1 RETURNING *',[email,emailEnabled]);res.json(q.rows[0])}catch(e){next(e)}});
app.use('/owner', (req,res)=>res.sendFile(path.join(__dirname,'public','owner.html')));
app.use((err,req,res,next)=>{console.error(err);res.status(err.status||500).json({error:err.status?err.message:'A server error occurred. Please try again.'})});
if(require.main===module){app.listen(PORT,async()=>{try{const q=await pool.query('SELECT timezone FROM business_settings WHERE id=1');if(q.rows[0]?.timezone)TZ=q.rows[0].timezone}catch{}console.log(`Remnant Cutz listening on ${PORT}`)})}
module.exports=app;


