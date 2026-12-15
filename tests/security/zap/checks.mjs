import assert from 'node:assert/strict';
import { verify } from '../results.mjs';

export async function checkTraffic(rows) {
  const check=(id,select,test)=>verify('zap/'+id,()=>{
    const matches=rows.filter(select);
    assert.ok(matches.length>0,id);
    for (const r of matches) assert.ok(test(r),id+' '+r.route+' '+r.status);
  });
  const html=r=>r.response['content-type']?.startsWith('text/html');
  const publicPost=r=>['/api/v1/posts','/api/v1/posts/:postId'].includes(r.route) && r.status===200 && !r.headers.authorization;
  await check('auth',r=>r.fixture==='otp',r=>
    !/"(?:password|otp|passwordHash)"\s*:/i.test(r.text) &&
    [r.response['set-cookie']??[]].flat().every(c=>/;\s*HttpOnly/i.test(c) && /;\s*Secure/i.test(c)));
  await check('authorization',r=>[401,403].includes(r.status),r=>
    !/"(?:accessToken|email|privateNote|messages|coordinates)"\s*:/i.test(r.text));
  await check('baseline',()=>true,r=>r.response['strict-transport-security']==='max-age=31536000' &&
    r.response['x-content-type-options']==='nosniff');
  await check('headers',html,r=>r.response['content-security-policy']?.split(';').some(d=>d.trim()==="form-action 'none'") &&
    r.response['x-content-type-options']==='nosniff' && r.response['referrer-policy']==='no-referrer');
  await check('cache',r=>r.headers.authorization || r.fixture==='otp' && r.route.startsWith('/api/'),
    r=>/\bno-store\b/i.test(r.response['cache-control']));
  await check('errors',r=>r.status>=400,r=>!/(?:node_modules\/|SQLSTATE|postgresql:\/\/|"stack"\s*:)/i.test(r.text)
    && !r.response['x-powered-by'] && !r.response.server);
  await check('cors',r=>Boolean(r.headers.origin),r=>!(r.response['access-control-allow-origin']==='*' &&
    r.response['access-control-allow-credentials']==='true'));
  await check('media',r=>r.fixture==='media' && r.status===200,r=>
    r.response['content-type']==='image/webp' && r.response['x-content-type-options']==='nosniff' &&
    r.response['cache-control']?.includes('no-store'));
  await check('privacy',publicPost,r=>!/"(?:email|privateNote|latitude|longitude|messages|rawOcr|documentNumber)"\s*:/i.test(r.text));
  await check('preview-token',r=>r.route==='/_media/preview',r=>
    r.response['referrer-policy']==='no-referrer' && r.response['cache-control']==='private, no-store' &&
    !r.response.location && !r.response['set-cookie'] &&
    (r.status!==200 || r.url==='/_media/preview?token=redacted'));
  await check('session-response',r=>r.status<300 && ['/api/v1/auth/sessions','/api/v1/accounts/google',
    '/api/v1/auth/google/continue','/api/v1/password-reset-verifications'].includes(r.route),
    r=>r.response['cache-control']==='no-store' && !r.response.location && !r.url.includes('?'));
  await check('transport',html,r=>!/(?:src|href|action)\s*=\s*["']http:\/\//i.test(r.text));
}
