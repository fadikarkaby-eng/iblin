import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {randomBytes,scryptSync,timingSafeEqual,createHmac} from 'node:crypto';
import {ApiError,fetchAppointments,cancelAppointment,DEFAULT_ENDPOINT} from './gbooking.mjs';
export const WIDGET_URL='https://widget.med.me/service?business=4000000009141&route=c|sc|s&lang=he-il&BUSINESS_ID=4000000009141&css=iframe&BACKGROUND_MEDIA=0&firstScreen=AppointmentSelectCategoryScreen';
const nonce=()=>randomBytes(32).toString('hex');
async function readJSON(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw new ApiError('Use application/json.',415);
  let body='';for await(const chunk of req){body+=chunk;if(body.length>8192)throw new ApiError('Request is too large.',413);}
  try{const value=JSON.parse(body);if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw new ApiError('Invalid JSON request.',400);}
}
export function createAppServer(config){
  const assets=new Map([['/',['index.html','text/html; charset=utf-8']],['/index.html',['index.html','text/html; charset=utf-8']],['/styles.css',['styles.css','text/css']],['/app.js',['app.js','text/javascript']],['/data.js',['data.js','text/javascript']],['/ibillin-logo.png',['ibillin-logo.png','image/png']]]);
  const sessions=new Map(),attempts=new Map(),pending=new Set(),publicKey=nonce();
  // Fixed admin password stored as a salted scrypt hash, never sent to the browser.
  const salt=config.adminPassword?randomBytes(16):Buffer.from('010a24ca30d4c39aab8ecb1bdd83dfab','hex');
  const passwordHash=config.adminPassword?scryptSync(config.adminPassword,salt,32):Buffer.from('a926720e43e50ef574b7fc85fc968a5abfa132f89fe15989d0e1aa08de226bf9','hex');
  const adminUser=config.adminUser||'admin';
  const publicOrigin=config.publicOrigin?new URL(config.publicOrigin).origin:null;
  const secure=publicOrigin?.startsWith('https:');
  const cookieName=secure?'__Host-daybook-admin':'daybook-admin';
  const cookie=(value,age)=>`${cookieName}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure?'; Secure':''}`;
  return http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src https://widget.med.me; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));};
    const localHost=/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host||'');
    if(!localHost&&(!publicOrigin||req.headers.host!==new URL(publicOrigin).host))return json(403,{error:'Unrecognized calendar host.'});
    const origin=localHost?`http://${req.headers.host}`:publicOrigin;
    const url=new URL(req.url,origin),now=Date.now();
    for(const [key,s]of sessions)if(s.expires<=now)sessions.delete(key);
    for(const [key,a]of attempts)if(a.until<=now)attempts.delete(key);
    const sessionId=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    const session=sessions.get(sessionId);
    const requireAdmin=()=>{if(!session)throw new ApiError('Please sign in as admin.',401);};
    try{
      if(req.method==='POST'){
        if(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')throw new ApiError('The request must come from this calendar.',403);
        if(url.pathname==='/api/login'){
          if(!passwordHash)throw new ApiError('Admin login is not configured on the server.',503);
          const ip=req.socket.remoteAddress,attempt=attempts.get(ip)||{count:0,until:now+600000};
          if(attempt.count>=5)throw new ApiError('Too many sign-in attempts. Try again in 10 minutes.',429);
          if(attempts.size>=1000&&!attempts.has(ip))throw new ApiError('Sign-in is temporarily busy. Try again later.',429);
          attempt.count++;attempts.set(ip,attempt);
          const body=await readJSON(req);
          const candidate=scryptSync(typeof body.password==='string'?body.password:'',salt,32);
          if(!timingSafeEqual(candidate,passwordHash)||body.username!==adminUser)throw new ApiError('Incorrect username or password.',401);
          attempts.delete(ip);sessions.clear();const id=nonce(),csrf=nonce();sessions.set(id,{csrf,expires:now+8*3600000});
          res.setHeader('Set-Cookie',cookie(id,8*3600));return json(200,{admin:true,csrf});
        }
        requireAdmin();
        if(req.headers['x-csrf-token']!==session.csrf)throw new ApiError('Session verification failed. Sign in again.',403);
        if(url.pathname==='/api/logout'){sessions.delete(sessionId);res.setHeader('Set-Cookie',cookie('',0));return json(200,{admin:false});}
        if(url.pathname==='/api/appointments/cancel'){
          const {id,date}=await readJSON(req);
          if(typeof id!=='string'||!id||id.length>200)throw new ApiError('Invalid appointment ID.',400);
          if(pending.has(id))throw new ApiError('Cancellation is already in progress.',409);
          pending.add(id);
          try{await cancelAppointment({...config,signal:AbortSignal.timeout(60000)},id,date);return json(200,{cancelled:true});}finally{pending.delete(id);}
        }
        throw new ApiError('Unknown operation.',404);
      }
      if(req.method!=='GET')return json(405,{error:'Method not allowed.'});
      if(url.pathname==='/api/session')return json(200,{admin:!!session,csrf:session?.csrf||null});
      if(url.pathname==='/api/booking-widget'){requireAdmin();return json(200,{url:WIDGET_URL});}
      if(url.pathname==='/api/appointments'){
        const fetched=await fetchAppointments({...config,from:url.searchParams.get('from'),to:url.searchParams.get('to'),signal:AbortSignal.timeout(60000)});
        const all=fetched.filter(a=>!a.status.startsWith('CANCELLED'));
        // Public calendar shows the requested service and client display name; other client data stays private.
        const data=session?all:all.filter(a=>!['CANCELLED_BY_CLIENT','CANCELLED_BY_BUSINESS','CANCELLED_BY_ADMIN','DENIED','TIMED_OUT','CONFIRMED_MOVED'].includes(a.status)).map(a=>({id:createHmac('sha256',publicKey).update(a.id).digest('hex'),title:a.title,date:a.date,start:a.start,end:a.end,endDate:a.endDate,duration:a.duration,status:'BOOKED',client:a.client}));
        return json(200,{data,businessId:config.businessId,admin:!!session});
      }
      const asset=assets.get(url.pathname);if(!asset)return json(404,{error:'Not found'});
      const data=await readFile(new URL(`./dist/${asset[0]}`,import.meta.url));res.writeHead(200,{'Content-Type':asset[1]});res.end(data);
    }catch(e){json(e instanceof ApiError?e.status:500,{error:e instanceof ApiError?e.message:'Unable to load the calendar.'});}
  });
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const config={businessId:process.env.GBOOKING_BUSINESS_ID||'4000000009141',user:process.env.GBOOKING_USER||'6ac5f31401d0283f3a569426',token:process.env.GBOOKING_TOKEN,endpoint:process.env.GBOOKING_ENDPOINT||DEFAULT_ENDPOINT,adminUser:process.env.ADMIN_USER||'admin',adminPassword:process.env.ADMIN_PASSWORD,publicOrigin:process.env.PUBLIC_ORIGIN};
  const endpoint=new URL(config.endpoint);
  if(endpoint.protocol!=='https:'||!['apiv2.gbooking.ru','apiv2.stage.gbooking.ru'].includes(endpoint.hostname)||!['/rpc','/rpc/appointment.get_appointment_by_filter_v2'].includes(endpoint.pathname)||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw new Error('Use a GBooking HTTPS /rpc endpoint.');
  endpoint.pathname='/rpc';config.endpoint=endpoint.href;
  if(config.publicOrigin&&!config.publicOrigin.startsWith('https://'))throw new Error('PUBLIC_ORIGIN must be an HTTPS origin.');
  if(!config.token&&process.stdin.isTTY&&!process.argv.includes('--no-prompt')){
    process.stdout.write(`Business ${config.businessId}\nAPI: ${config.endpoint}\nEnter GBooking token (hidden; kept only in memory): `);
    const hidden=new Writable({write(_chunk,_encoding,callback){callback();}}),prompt=createInterface({input:process.stdin,output:hidden,terminal:true});
    config.token=(await prompt.question('')).trim();prompt.close();process.stdout.write('\n');
  }
  console.log(`Admin username: ${config.adminUser}. ${config.adminPassword?'Using ADMIN_PASSWORD override.':'Using the configured fixed password.'}`);
  if(config.adminPassword&&config.adminPassword.length<10)throw new Error('ADMIN_PASSWORD must contain at least 10 characters.');
  const port=Number(process.env.PORT||4173),host=process.env.HOST||'127.0.0.1';
  if(!['127.0.0.1','localhost','::1'].includes(host)&&!config.publicOrigin)throw new Error('Set PUBLIC_ORIGIN when listening beyond loopback.');
  const server=createAppServer(config);server.listen(port,host,()=>console.log(`Daybook: ${config.publicOrigin||`http://127.0.0.1:${port}`}${config.token?'':' (API credentials not configured)'}`));
  server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port is in use. Stop the previous server or set PORT.':'Unable to start the server.');process.exitCode=1;});
}
