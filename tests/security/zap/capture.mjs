import { appendFileSync } from 'node:fs';

// Only synthetic Fastify fixtures enter this private temporary directory.
export function capture(app, fixture) {
  const dir=process.env.LF_ZAP_DIR;
  if (!dir) return;
  app.addHook('onSend', async (req,res,payload)=>{
    if (!req.routeOptions.url) return payload;
    const binary=Buffer.isBuffer(payload);
    const text=binary ? payload.toString('base64') : typeof payload==='string' ? payload : '';
    const headers={...req.headers,host:'core.test'};
    delete headers['content-length'];
    if (headers.authorization) headers.authorization='Bearer fixture';
    if (headers.cookie) headers.cookie='fixture=redacted';
    const body=typeof req.body==='object' && !Buffer.isBuffer(req.body) && headers['content-type']?.includes('application/json')
      ? JSON.stringify(req.body) : '';
    appendFileSync(dir+'/traffic.jsonl',JSON.stringify({fixture,route:req.routeOptions.url,
      method:req.method,url:req.url,headers,body,status:res.statusCode,response:res.getHeaders(),text,binary})+'\n',{mode:0o600});
    return payload;
  });
}
