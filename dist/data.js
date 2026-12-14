const errors={
 'Please sign in as admin.':'יש להיכנס כמנהל.',
 'Incorrect username or password.':'שם המשתמש או הסיסמה שגויים.',
 'Admin login is not configured on the server.':'כניסת המנהל טרם הוגדרה בשרת.',
 'Too many sign-in attempts. Try again in 10 minutes.':'בוצעו ניסיונות כניסה רבים מדי. יש לנסות שוב בעוד 10 דקות.',
 'Sign-in is temporarily busy. Try again later.':'הכניסה אינה זמינה כרגע. יש לנסות שוב מאוחר יותר.',
 'Session verification failed. Sign in again.':'אימות החיבור נכשל. יש להיכנס שוב.',
 'The request must come from this calendar.':'הבקשה חייבת להישלח מתוך היומן הזה.',
 'Invalid appointment ID.':'מזהה האימון אינו תקין.',
 'Cancellation is already in progress.':'ביטול האימון כבר מתבצע.',
 'This appointment was not found in this business on the selected date.':'האימון לא נמצא בעסק זה בתאריך שנבחר.',
 'This appointment is not in a cancellable status. Refresh the calendar.':'לא ניתן לבטל את האימון במצבו הנוכחי. יש לרענן את היומן.',
 'Cancellation could not be verified. Refresh the calendar before retrying.':'לא ניתן לוודא אם הביטול בוצע. יש לרענן את היומן לפני ניסיון נוסף.',
 'Cancellation was not confirmed by the API. Refresh the calendar before retrying.':'המערכת לא אישרה את ביטול האימון. יש לרענן את היומן לפני ניסיון נוסף.',
 'Choose a valid date range of at most 90 days.':'יש לבחור טווח תאריכים תקין של עד 90 ימים.',
 'API credentials are not configured. Restart the server and enter your token.':'פרטי הגישה לשירות לא הוגדרו. יש להפעיל מחדש את השרת ולהזין את מפתח הגישה.',
 'The request timed out. Try a shorter date range.':'תם הזמן המוקצב לבקשה. כדאי לבחור טווח תאריכים קצר יותר.',
 'Could not reach the appointment API. Check network access and retry.':'לא ניתן להתחבר לשירות האימונים. יש לבדוק את החיבור לרשת ולנסות שוב.',
 'Too many appointments. Select a shorter date range.':'נמצאו אימונים רבים מדי. יש לבחור טווח תאריכים קצר יותר.',
 'The appointment API returned an incomplete page. Please refresh.':'שירות האימונים החזיר נתונים חלקיים. יש לרענן את היומן.',
 'The appointment API returned a non-JSON response. Check the configured endpoint.':'שירות האימונים החזיר תשובה בפורמט לא תקין. יש לבדוק את כתובת השירות.',
 'The appointment API returned an invalid JSON-RPC response.':'שירות האימונים החזיר תשובה לא תקינה.',
 'The appointment API returned an unexpected response.':'שירות האימונים החזיר תשובה לא צפויה.',
 'The API returned an invalid appointment ID or start time.':'התקבלו פרטי אימון לא תקינים מהשירות.',
 'The API returned an invalid duration.':'משך האימון שהתקבל מהשירות אינו תקין.',
 'API hostname could not be resolved.':'לא ניתן לאתר את כתובת שירות האימונים.',
 'API hostname lookup failed.':'איתור כתובת שירות האימונים נכשל.',
 'The API server refused the connection.':'שרת האימונים סירב לחיבור.',
 'The API connection was interrupted.':'החיבור לשירות האימונים נותק.',
 'The API connection timed out.':'תם הזמן המוקצב לחיבור לשירות האימונים.',
 'The API TLS certificate has expired.':'תוקף תעודת האבטחה של השירות פג.',
 'The API TLS certificate could not be verified.':'לא ניתן לאמת את תעודת האבטחה של השירות.',
 'The API TLS certificate chain could not be verified.':'לא ניתן לאמת את שרשרת תעודות האבטחה של השירות.',
 'Unable to load the calendar.':'לא ניתן לטעון את היומן.',
};
const errorText=message=>{
 if(errors[message])return errors[message];
 const http=message?.match(/HTTP (\d+)/);if(http)return `שירות האימונים החזיר שגיאה (HTTP ${http[1]}).`;
 const code=message?.match(/\(code ([^)]+)\)/);if(code)return `הפעולה נדחתה על ידי שירות האימונים (קוד ${code[1]}). יש לרענן את היומן ולבדוק את הרשאות הגישה.`;
 return 'לא ניתן להשלים את הפעולה. יש לנסות שוב.';
};
export const dateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export const appointments={async list(from,to,signal){
  let response;
  try{response=await fetch(`/api/appointments?${new URLSearchParams({from,to})}`,{cache:'no-store',signal});}
  catch(error){if(signal?.aborted)throw error;throw new Error('שרת היומן אינו זמין. יש להפעיל npm start בתיקיית היומן ולהשאיר את חלון המסוף פתוח.');}
  let body;
  try{body=await response.json();}catch{throw new Error(`שרת היומן החזיר תשובה לא תקינה (HTTP ${response.status}). יש להפעיל את היומן באמצעות npm start.`);}
  if(!response.ok)throw new Error(errorText(body?.error));
  if(!Array.isArray(body?.data))throw new Error('התקבלו נתוני אימונים לא תקינים.');appointments.admin=body.admin===true;return body.data;
}};
export async function api(path,{method='GET',body,csrf}={}){
  let response,data;
  try{response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{...(body?{'Content-Type':'application/json'}:{}),...(csrf?{'X-CSRF-Token':csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});data=await response.json();}catch{throw new Error('לא ניתן להתחבר לשרת היומן. יש לבדוק את החיבור ולנסות שוב.');}
  if(!response.ok){const error=new Error(errorText(data?.error));error.status=response.status;throw error;}return data;
}
