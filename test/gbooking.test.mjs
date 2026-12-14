import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fetchAppointments,normalizeAppointment,validateRange,METHOD,DEFAULT_ENDPOINT,cancelAppointment,CANCEL_METHOD} from '../gbooking.mjs';
import {createAppServer} from '../server.mjs';
const row=(id,start='2026-10-07T09:00:00.000Z',duration=30)=>({appointment:{id,start,duration,status:'CONFIRMED_BY_BUSINESS'},taxonomy:{alias:'Sample service'},resource:{name:'Sample',surname:'Specialist'},client:{name:'Sample',surname:'Client',passportId:'must-not-leak'},notes:'must-not-leak'});
const base={from:'2026-10-07',to:'2026-10-07',businessId:'test-business',user:'test-user',token:'test-token'};
const response=(page,total,data)=>({ok:true,json:async()=>({result:{page,total,data}})});
test('posts to the JSON-RPC gateway with the method in the body',async()=>{
  assert.equal(DEFAULT_ENDPOINT,'https://apiv2.gbooking.ru/rpc');
  await fetchAppointments({...base,fetchImpl:async(url,options)=>{
    assert.equal(url,'https://apiv2.gbooking.ru/rpc');
    assert.equal(JSON.parse(options.body).method,'appointment.get_appointment_by_filter_v2');
    return response(1,0,[]);
  }});
});
test('date filter preserves business wall-clock boundaries and validates range',()=>{
  assert.deepEqual(validateRange('2026-10-07','2026-10-07'),{start:'2026-10-07T00:00:00.000Z',end:'2026-10-07T23:59:59.999Z'});
  for(const args of [['2026-02-30','2026-03-01'],['2026-10-08','2026-10-07'],['2026-01-01','2026-05-01'],['invalid','2026-10-07']])assert.throws(()=>validateRange(...args));
});
test('normalizes nested API records, minutes, midnight and omits unrelated private fields',()=>{
  const a=normalizeAppointment(row('1','2026-10-07T23:45:00.000Z',45));
  assert.equal(a.start,'23:45');assert.equal(a.end,'00:30');assert.equal(a.endDate,'2026-10-08');assert.equal(a.duration,45);assert.equal(a.worker,'Sample Specialist');assert.equal(a.status,'CONFIRMED_BY_BUSINESS');assert.ok(!JSON.stringify(a).includes('must-not-leak'));
});
test('fetches every page even if earlier pages are smaller than pageSize',async()=>{
  const requests=[];
  const result=await fetchAppointments({...base,fetchImpl:async(url,options)=>{const b=JSON.parse(options.body);requests.push(b);assert.equal(options.redirect,'error');return b.params.page===1?response(1,3,[row('2'),row('1','2026-10-07T08:00:00Z')]):response(2,3,[row('3')]);}});
  assert.equal(requests.length,2);assert.equal(requests[0].method,METHOD);assert.equal(requests[0].params.business.id,'test-business');assert.equal(requests[0].params.pageSize,250);assert.equal(requests[1].params.page,2);assert.deepEqual(result.map(a=>a.id),['1','2','3']);
});
test('empty result is successful',async()=>assert.deepEqual(await fetchAppointments({...base,fetchImpl:async()=>response(1,0,[])}),[]));
test('null JSON and non-JSON upstream failures have actionable errors',async()=>{
  await assert.rejects(fetchAppointments({...base,fetchImpl:async()=>({ok:true,json:async()=>null})}),/invalid JSON-RPC/);
  await assert.rejects(fetchAppointments({...base,fetchImpl:async()=>({ok:true,json:async()=>{throw new SyntaxError('private upstream body');}})}),/non-JSON response/);
});
test('network diagnostics disclose only allowlisted reasons',async()=>{
  await assert.rejects(fetchAppointments({...base,fetchImpl:async()=>{throw new Error('private token',{cause:{code:'ENOTFOUND'}});}}),/hostname could not be resolved/);
});
test('malformed duration is rejected without a generic server exception',()=>{
  assert.throws(()=>normalizeAppointment(row('1','2026-10-07T09:00:00Z',Number.MAX_VALUE)),/invalid duration/);
});
test('HTTP 200 JSON-RPC errors are sanitized and never treated as empty data',async()=>{
  await assert.rejects(fetchAppointments({...base,fetchImpl:async()=>({ok:true,json:async()=>({error:{code:-10001,message:'test-token private'}})})}),e=>e.message.includes('-10001')&&!e.message.includes('test-token'));
});
test('rejects HTTP, malformed, incomplete, missing credential and network failures',async()=>{
  for(const fetchImpl of [async()=>({ok:false,status:401}),async()=>({ok:true,json:async()=>({})}),async()=>response(1,1,[]),async()=>{throw new Error('test-token');}])await assert.rejects(fetchAppointments({...base,fetchImpl}),e=>!e.message.includes('test-token'));
  await assert.rejects(fetchAppointments({...base,token:''}),e=>e.status===503);
});
test('local server serves UI and only normalized read-only, same-origin API responses',async()=>{
  const server=createAppServer({...base,fetchImpl:async()=>response(1,1,[row('1')])});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
  try{
    assert.equal((await fetch(origin)).status,200);
    const r=await fetch(origin+'/api/appointments?from=2026-10-07&to=2026-10-07');const body=await r.text();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.ok(body.includes('Sample service'));assert.ok(body.includes('Sample Client'));assert.ok(!body.includes('Sample Specialist'));assert.ok(!body.includes('test-token'));assert.ok(!body.includes('must-not-leak'));
    assert.equal((await fetch(origin+'/api/appointments',{method:'POST'})).status,403);
    assert.equal((await fetch(origin+'/api/appointments?from=x&to=y')).status,400);
    assert.equal((await fetch(origin+'/api/appointments/cancel',{method:'POST',headers:{Origin:'https://unrelated.example'}})).status,403);
    assert.equal((await fetch(origin+'/server.mjs')).status,404);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('admin login, public redaction, CSRF, ownership and cancellation contract',async()=>{
  const calls=[];let cancelled=false;
  const server=createAppServer({...base,adminUser:'admin',adminPassword:'test-password-123',fetchImpl:async(url,options)=>{
    const body=JSON.parse(options.body);calls.push(body);
    if(body.method===CANCEL_METHOD){cancelled=true;assert.deepEqual(body.params,{appointment:{id:'real-id'}});return{ok:true,json:async()=>({result:true})};}
    const r=row('real-id');if(cancelled)r.appointment.status='CANCELLED_BY_BUSINESS';return response(body.params.page,1,[r]);
  }});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  const range='/api/appointments?from=2026-10-07&to=2026-10-07';
  let auth={};const post=(route,body,extra={})=>fetch(origin+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...auth,...extra},body:JSON.stringify(body)});
  try{
    const publicBody=await(await fetch(origin+range)).json();assert.equal(publicBody.admin,false);assert.equal(publicBody.data[0].title,'Sample service');assert.notEqual(publicBody.data[0].id,'real-id');assert.equal(publicBody.data[0].client,'Sample Client');assert.equal(publicBody.data[0].worker,undefined);
    assert.equal((await post('/api/appointments/cancel',{id:'real-id',date:base.from})).status,401);
    assert.equal((await fetch(origin+'/api/booking-widget')).status,401);
    assert.equal((await post('/api/login',{username:'admin',password:'wrong'})).status,401);
    const login=await post('/api/login',{username:'admin',password:'test-password-123'});assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
    const state=await login.json();auth={Cookie:cookie.split(';')[0],'X-CSRF-Token':state.csrf};
    const privateBody=await(await fetch(origin+range,{headers:auth})).json();assert.equal(privateBody.admin,true);assert.equal(privateBody.data[0].client,'Sample Client');
    const widget=await(await fetch(origin+'/api/booking-widget',{headers:auth})).json();assert.ok(widget.url.startsWith('https://widget.med.me/service?'));assert.ok(widget.url.includes('lang=he-il'));
    assert.equal((await post('/api/appointments/cancel',{id:'real-id',date:base.from},{'X-CSRF-Token':'wrong'})).status,403);
    assert.equal((await post('/api/appointments/cancel',{id:'not-this-business',date:base.from})).status,404);
    assert.equal(calls.filter(c=>c.method===CANCEL_METHOD).length,0);
    const result=await post('/api/appointments/cancel',{id:'real-id',date:base.from});assert.equal(result.status,200);assert.deepEqual(await result.json(),{cancelled:true});assert.equal(calls.filter(c=>c.method===CANCEL_METHOD).length,1);
    assert.equal((await post('/api/appointments/cancel',{id:'real-id',date:base.from})).status,409);
    assert.equal((await(await fetch(origin+range)).json()).data.length,0);
    assert.equal((await(await fetch(origin+range,{headers:auth})).json()).data.length,0);
    assert.equal((await(await fetch(origin+'/api/appointments?from=2026-10-04&to=2026-10-10',{headers:auth})).json()).data.length,0);
    assert.equal((await post('/api/logout',{})).status,200);
    assert.equal((await post('/api/appointments/cancel',{id:'real-id',date:base.from})).status,401);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('a false cancellation result is not reported as success',async()=>{
  await assert.rejects(cancelAppointment({...base,fetchImpl:async(url,options)=>JSON.parse(options.body).method===CANCEL_METHOD?{ok:true,json:async()=>({result:false})}:response(1,1,[row('1')])},'1',base.from),/not confirmed/);
});
test('admin login limits failed attempts',async()=>{
  const server=createAppServer({...base,adminPassword:'test-password-123'});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  try{for(let i=0;i<6;i++){const r=await fetch(origin+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'incorrect'})});assert.equal(r.status,i<5?401:429);}}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
