import { capture } from '../zap/capture.mjs';
import { pathToFileURL } from 'node:url';
import { readdirSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import { operations, responses, yaml, read } from '../contract.mjs';
import { record } from '../results.mjs';

const validators = new Map();
const ajv = new Ajv({strict:false,validateFormats:false});
const dir = 'docs/api/core/v1/components/schemas/';
for (const file of readdirSync(dir).filter(f=>f.endsWith('.yaml'))) {
  ajv.addSchema(parse(read(dir+file)),pathToFileURL(dir+file).href);
}

export function fieldError(id,status,body) {
  const key = id + '/' + status;
  if (!validators.has(key)) {
    const {file,definitions} = responses.get(id);
    const schema = definitions[status]?.content?.['application/json']?.schema;
    if (!schema) throw Error('Missing response schema for '+key);
    validators.set(key,ajv.compile({$id:pathToFileURL(file).href+'-'+key.replace('/','-'),...schema}));
  }
  const validate = validators.get(key);
  if (validate(body)) return;
  const {instancePath,keyword} = validate.errors[0];
  return key+' '+instancePath+' '+keyword;
}

// Accumulate all successful variants. Never retain payloads or credential values.
export function observeResponses(app,fixture) {
  if (process.env.LF_SECURITY_SUITE !== '1') return;
  const groups = yaml('responses')[fixture];
  capture(app,fixture);
  const routes = new Map(operations.map(o=>[o.route.replace(/\{\w+\}/g,'{}'),o.id]));
  const observed = new Map();
  app.addHook('onSend',async (request,reply,payload)=>{
    if (reply.statusCode<200 || reply.statusCode>=300) return payload;
    const route = request.method+' '+request.routeOptions.url.replace(/:\w+/g,'{}');
    const id = routes.get(route);
    for (const [kind,ids] of Object.entries(groups)) {
      if (!ids.includes(id)) continue;
      const key = kind+'/'+id;
      if (observed.get(key)) continue;
      try {
        const error = kind==='fields' ? fieldError(id,reply.statusCode,JSON.parse(payload))
          : reply.getHeader('cache-control')!=='no-store' ? 'missing no-store' : undefined;
        observed.set(key,error);
      } catch {
        observed.set(key,'could not validate response');
      }
    }
    return payload;
  });
  app.addHook('onClose',async ()=>{
    const errors = [];
    for (const [key,error] of observed) {
      record(key,error?'failed':'passed');
      if (error) errors.push(key+' '+error);
    }
    if (errors.length) throw Error(errors.join('\n'));
  });
}
