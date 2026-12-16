import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createDatabasePools } from '../../../apps/core/dist/application/database.js';
import { registerReadiness } from '../../../apps/core/dist/application/readiness.js';
import { verify } from '../results.mjs';

const require = createRequire(new URL('../../../apps/core/package.json',import.meta.url));
// Isolated process. Pools are inspected before any connection is opened.
const render = {
  RENDER:'true', PGHOST:'db.test', PGDATABASE:'fixture', PGUSER:'reader', PGPASSWORD:'sample',
  LF_IDENTITY_DB_PASSWORD:'sample-identity', LF_IDENTITY_DB_USER:'identity', LF_PG_TLS_CA_PEM:'fixture-ca',
};
const worker = {LF_IMAGE_WORKER_ENABLED:'1', LF_IMAGE_WORKER_DB_USER:'images', LF_IMAGE_WORKER_DB_PASSWORD:'sample-worker'};
function pools(env,media=true) {
  const previous=process.env;
  try {
    process.env = {...env};
    return createDatabasePools(media);
  } finally { process.env=previous; }
}

await verify('db-required',()=>{
  for (const key of Object.keys(render).filter(k=>k!=='RENDER')) {
    assert.throws(()=>pools({...render,[key]:''}),/Render requires PostgreSQL TLS/);
  }
  assert.throws(()=>pools({...render,LF_IDENTITY_DB_USER:render.PGUSER}),/distinct reader and identity/);
});
await verify('db-worker-separation',()=>{
  const full = {...render,...worker};
  for (const change of [{LF_IMAGE_WORKER_DB_USER:''},{LF_IMAGE_WORKER_DB_PASSWORD:''},
    {LF_IMAGE_WORKER_DB_USER:render.PGUSER},{LF_IMAGE_WORKER_DB_USER:render.LF_IDENTITY_DB_USER}]) {
    assert.throws(()=>pools({...full,...change}),/distinct PostgreSQL credentials/);
  }
  assert.throws(()=>pools(full,false),/requires private storage/);
  assert.throws(()=>pools(worker),/distinct PostgreSQL credentials/);
  assert.throws(()=>pools({...worker,LF_IDENTITY_DB_PASSWORD:'sample',LF_IMAGE_WORKER_DB_USER:'core_identity'}),
    /distinct PostgreSQL credentials/);
});
await verify('db-tls',async ()=>{
  const {db,identityDb,imageWorkerDb}=pools({...render,...worker});
  try {
    assert.equal(identityDb.options.user,'identity');
    assert.equal(imageWorkerDb.options.user,'images');
    for (const [pool,limit,max] of [[db,1800,4],[identityDb,2300,4],[imageWorkerDb,2300,1]]) {
      assert.deepEqual(pool.options.ssl,{ca:render.LF_PG_TLS_CA_PEM,rejectUnauthorized:true});
      assert.equal(pool.options.max,max);
      const calls=[];
      await pool.options.onConnect({query:(...args)=>calls.push(args)});
      assert.deepEqual(calls,[['SELECT set_config($1, $2, false)',['statement_timeout',String(limit)]]]);
    }
  } finally {
    await Promise.all([db.end(),identityDb.end(),imageWorkerDb.end()]);
  }
});
await verify('ready-dependencies',async ()=>{
  const app=require('fastify')();
  let failure;
  const probe = name=>async ()=>{
    if (failure===name) throw Error('private fixture detail');
    return {rows:[{compatible:failure!=='permissions'}]};
  };
  registerReadiness(app,{db:{query:probe('reader')},identityDb:{query:probe('identity')},
    imageWorkerDb:{query:probe('worker')},media:{ready:probe('storage')}});
  try {
    for (failure of ['reader','identity','permissions','worker','storage',null]) {
      const res=await app.inject('/ready');
      assert.equal(res.statusCode,failure?503:200);
      assert.deepEqual(res.json(),{status:failure?'unavailable':'ready'});
    }
  } finally { await app.close(); }
});
