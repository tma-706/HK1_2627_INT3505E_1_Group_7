import test from 'node:test';
import assert from 'node:assert/strict';
import { gatewayRows } from './staging.mjs';

test('gateway archive is origin-bound and never retains request credentials or concrete IDs',()=>{
  const origin='https://gateway.test';
  const request={url:origin+'/api/v1/posts/private-id?token=private-value',method:'GET',headers:[]};
  const response={status:200,headers:[{name:'Cache-Control',value:'no-store'}]};
  const har={log:{entries:[{request,response}]}};
  const [row]=gatewayRows(har,origin);
  assert.equal(row.url,'/api/v1/posts/sample?token=redacted');
  assert.equal(row.response['cache-control'],'no-store');
  assert.throws(()=>gatewayRows(har,'https://different.test'));
  request.headers.push({name:'Authorization',value:'fixture'});
  assert.throws(()=>gatewayRows(har,origin),/Remove credentials/);
});
