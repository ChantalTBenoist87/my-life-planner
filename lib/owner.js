exports.authorize = async function(req) {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const owner = process.env.PLANNER_OWNER_EMAIL?.trim().toLowerCase();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !owner) throw Object.assign(Error('Planner service is not configured.'), {status:503});
  const token = req.headers.authorization || '';
  if (!/^Bearer [\w.\-]+$/.test(token) || token.length > 8192) throw Object.assign(Error('Sign in first.'), {status:401});
  const headers = {apikey:key,Authorization:token,'Content-Type':'application/json'};
  const r = await fetch(url+'/auth/v1/user', {headers,signal:AbortSignal.timeout(10000)});
  if (!r.ok) throw Object.assign(Error('Could not verify sign-in.'),{status:r.status===401||r.status===403?401:503});
  const u = await r.json();
  if (!u.id || u.email?.toLowerCase() !== owner) throw Object.assign(Error('Owner access required.'),{status:403});
  return {url,headers};
};
