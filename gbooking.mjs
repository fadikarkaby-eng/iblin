export const METHOD = 'appointment.get_appointment_by_filter_v2';
// The live gateway accepts JSON-RPC at /rpc; method-specific Swagger routes return 404.
export const DEFAULT_ENDPOINT = 'https://apiv2.gbooking.ru/rpc';
export const CANCEL_METHOD='appointment.cancel_appointment_by_business';
export const canCancel=a=>['CONFIRMED_BY_BUSINESS','CONFIRMED_BY_CLIENT'].includes(a.status);
export async function cancelAppointment(config,id,date){
  if(typeof id!=='string'||!id||id.length>200)throw new ApiError('Invalid appointment ID.',400);
  // Re-read through the fixed business filter; never trust a browser-supplied ID alone.
  const data=await fetchAppointments({...config,from:date,to:date});
  const appointment=data.find(a=>a.id===id);
  if(!appointment)throw new ApiError('This appointment was not found in this business on the selected date.',404);
  if(!canCancel(appointment))throw new ApiError('This appointment is not in a cancellable status. Refresh the calendar.',409);
  let response,body;
  try{
    response=await (config.fetchImpl||fetch)(config.endpoint||DEFAULT_ENDPOINT,{method:'POST',redirect:'error',signal:config.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:CANCEL_METHOD,cred:{user:config.user,token:config.token},params:{appointment:{id}}})});
    if(!response.ok)throw new ApiError(`Cancellation API returned HTTP ${response.status}.`);
    body=await response.json();
  }catch(e){if(e instanceof ApiError)throw e;throw new ApiError('Cancellation could not be verified. Refresh the calendar before retrying.');}
  if(body?.error)throw new ApiError(`Cancellation was rejected (code ${Number(body.error.code)||'unknown'}). Refresh the calendar before retrying.`);
  if(body?.result!==true)throw new ApiError('Cancellation was not confirmed by the API. Refresh the calendar before retrying.');
  return true;
}
export class ApiError extends Error { constructor(message,status=502){super(message);this.status=status;} }
export function validateRange(from,to){
  const valid=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  if(!valid(from)||!valid(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>=90)throw new ApiError('Choose a valid date range of at most 90 days.',400);
  // GBooking business wall-clock values use ISO strings with Z, without offset conversion.
  return {start:`${from}T00:00:00.000Z`,end:`${to}T23:59:59.999Z`};
}
const text=v=>typeof v==='string'?v:'';
const name=v=>[v?.name,v?.middleName,v?.surname].filter(x=>typeof x==='string'&&x.trim()).join(' ');
export function normalizeAppointment(row){
  const a=row?.appointment;
  if(!a?.id||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(a.start||'')||!Number.isFinite(Date.parse(a.start)))throw new ApiError('The API returned an invalid appointment ID or start time.');
  const minutes=Number(a.duration);
  const endDate=new Date(Date.parse(a.start.slice(0,19)+'Z')+minutes*60000);
  if(a.duration==null||!Number.isFinite(minutes)||minutes<0||!Number.isFinite(endDate.getTime()))throw new ApiError('The API returned an invalid duration.');
  const end=endDate.toISOString();
  return {id:String(a.id),title:text(row.taxonomy?.alias)||'Appointment',date:a.start.slice(0,10),start:a.start.slice(11,16),end:end.slice(11,16),endDate:end.slice(0,10),duration:minutes,status:text(a.status)||'UNKNOWN',worker:name(row.resource),client:name(row.client),location:text(row.cabinet?.name)||text(row.cabinet?.alias)||text(row.cabinet)};
}
export async function fetchAppointments({from,to,businessId,user,token,endpoint=DEFAULT_ENDPOINT,fetchImpl=fetch,signal}){
  const filter=validateRange(from,to);
  if(!user||!token)throw new ApiError('API credentials are not configured. Restart the server and enter your token.',503);
  let received=0;const records=new Map();
  for(let page=1;page<=100;page++){
    let response,body;
    try{
      response=await fetchImpl(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({jsonrpc:'2.0',id:page,method:METHOD,cred:{user,token},params:{business:{id:businessId},page,pageSize:250,filter,extraFilters:{sort:[{field:'start',dir:'asc'}]}}})});
      if(!response.ok)throw new ApiError(`Appointment API returned HTTP ${response.status}.`,[401,403].includes(response.status)?401:502);
      try{body=await response.json();}catch{throw new ApiError('The appointment API returned a non-JSON response. Check the configured endpoint.');}
    }catch(e){
      if(e instanceof ApiError)throw e;
      const code=e?.cause?.code||e?.code;
      const reasons={ENOTFOUND:'API hostname could not be resolved.',EAI_AGAIN:'API hostname lookup failed.',ECONNREFUSED:'The API server refused the connection.',ECONNRESET:'The API connection was interrupted.',ETIMEDOUT:'The API connection timed out.',UND_ERR_CONNECT_TIMEOUT:'The API connection timed out.',CERT_HAS_EXPIRED:'The API TLS certificate has expired.',UNABLE_TO_VERIFY_LEAF_SIGNATURE:'The API TLS certificate could not be verified.',SELF_SIGNED_CERT_IN_CHAIN:'The API TLS certificate chain could not be verified.'};
      throw new ApiError(signal?.aborted?'The request timed out. Try a shorter date range.':reasons[code]||'Could not reach the appointment API. Check network access and retry.');
    }
    if(!body||typeof body!=='object'||Array.isArray(body))throw new ApiError('The appointment API returned an invalid JSON-RPC response.');
    if(body.error)throw new ApiError(`Appointment API rejected the request (code ${Number(body.error.code)||'unknown'}). Check the credentials and business access.`);
    const result=body.result;
    if(!result||!Array.isArray(result.data)||!Number.isInteger(result.total)||result.total<0||result.page!==page)throw new ApiError('The appointment API returned an unexpected response.');
    for(const row of result.data){const a=normalizeAppointment(row);records.set(a.id,a);}
    received+=result.data.length;
    if(received>=result.total)return [...records.values()].filter(a=>a.date>=from&&a.date<=to).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
    if(!result.data.length)throw new ApiError('The appointment API returned an incomplete page. Please refresh.');
  }
  throw new ApiError('Too many appointments. Select a shorter date range.');
}
