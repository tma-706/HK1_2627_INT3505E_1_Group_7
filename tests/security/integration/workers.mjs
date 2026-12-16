// Dedicated clone of the migrated, disposable PostgreSQL database from run.sh.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { updateProfile, readProfile } from '../../../apps/core/dist/modules/profile/personal-profile.js';
import { verify } from '../results.mjs';
import { createDraftImageWorker, createDraftUploadCleanup } from '../../../apps/core/dist/modules/posts/draft-image-worker.js';
import { createAvatarWorker, createAvatarCleanup, createPasswordChangeMailer } from '../../../apps/core/dist/modules/profile/worker.js';

const require = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const sharp = require('sharp');
const { Pool } = require('pg');
const port = Number(process.env.LF_MATCH_TEST_PGPORT);
assert.ok(port > 0 && process.env.LF_MATCH_TEST_ADMIN_PASSWORD);
const pool = (user,password) => new Pool({host:'127.0.0.1', port, database:'workers_test', user, password});
const admin = pool('campus_admin',process.env.LF_MATCH_TEST_ADMIN_PASSWORD);
const worker = pool('identity_worker','test-worker');
const imageWorker = pool('core_image_worker','test-image');
const identity = pool('core_identity','test-identity');
const owner = randomUUID();
const other = randomUUID();
const drafts = {found:randomUUID(),lost:randomUUID()};
const png = (background,width=64,height=32) =>
  sharp({create:{width,height,channels:3,background}}).png().toBuffer();

async function images(kind) {
  const avatar = kind==='avatar';
  const table = avatar ? 'profile_uploads' : 'draft_photo_uploads';
  const source = id => 'uploads/'+(avatar?'profile':'posts')+'/'+id;
  const rendition = id => 'renditions/'+(avatar?'avatar':'posts')+'/'+id+'/';
  const create = avatar ? createAvatarWorker : createDraftImageWorker;
  const cleanup = avatar ? createAvatarCleanup : createDraftUploadCleanup;
  const run = (bytes, overrides={}) => create(imageWorker,{
    readSource:async ()=>bytes,
    writeAvatar:async ()=>{throw Error('unexpected write');},
    ...overrides,
  });
  const row = async id => (await admin.query('SELECT * FROM '+table+' WHERE upload_id=$1',[id])).rows[0];
  async function enqueue(bytes,type='found',attempts=0) {
    const id = (avatar?'':'post-')+randomUUID();
    await admin.query(`INSERT INTO ${table} (upload_id,${avatar?'account_id':'draft_id'},idempotency_key,
      content_type,size_bytes,sha256,form_fields,upload_expires_at,confirmation_expires_at,
      status,source_version,next_attempt_at,attempts)
      VALUES ($1,$2,$3,'image/png',$4,$5,'{}',now()+interval '5 minutes',now()+interval '10 minutes',
        'processing','version-one',now(),$6)`,[id,avatar?owner:drafts[type],randomUUID(),bytes.length,
      createHash('sha256').update(bytes).digest('hex'),attempts]);
    return id;
  }
  const check = (id,fn) => verify(kind+'/'+id,fn);
  const valid = await png('red',1600,800);
  const original = await enqueue(valid);
  await check('concurrent',async ()=>{
    const writes = [];
    const reads = [];
    // Start the competitor while the first worker still owns the lease.
    let competingOutcome;
    const processOne = run(valid,{
      readSource:async (image,version)=>{
        reads.push([image.object_key,version]);
        competingOutcome=await run(valid)();
        return valid;
      },
      writeAvatar:async (key,data)=>writes.push({key,data}),
    });
    assert.equal(await processOne(),'ready');
    assert.equal(competingOutcome,'idle');
    assert.deepEqual(reads,[[source(original),'version-one']]);
    assert.equal(writes.length,1);
    const saved=await row(original);
    assert.equal(saved.status,'ready');
    assert.equal(saved.attempts,1);
    assert.equal(saved.lease_id,null);
    assert.equal(saved.rendition_key,writes[0].key);
    assert.ok(saved.rendition_key.startsWith(rendition(original)));
    const meta=await sharp(writes[0].data).metadata();
    assert.deepEqual([meta.format,meta.width,meta.height],['webp',avatar?512:1280,avatar?256:640]);
    if (!avatar) assert.deepEqual(saved.public_clues,['đỏ']);
  });
  if (!avatar) await check('clues',async ()=>{
    for (const [type,color,expected] of [['lost','red',[]],['found','blue',['xanh']],['found','yellow',['vàng']],['found','white',[]]]) {
      const bytes=await png(color);
      const id=await enqueue(bytes,type);
      assert.equal(await run(bytes,{writeAvatar:async()=>{}})(),'ready');
      assert.deepEqual((await row(id)).public_clues,expected);
    }
  });
  for (const [name,bytes] of [['missing',null],['corrupt',Buffer.from('fixture')],
    ['format',await sharp(valid).jpeg().toBuffer()]]) {
    await check(name,async ()=>{
      const id=await enqueue(bytes??valid);
      let writes=0;
      assert.equal(await run(bytes,{writeAvatar:async()=>writes++})(),'rejected');
      const saved=await row(id);
      assert.equal(saved.status,'rejected');
      assert.equal(saved.failure_code,bytes?'INVALID_IMAGE':'CHECKSUM_MISMATCH');
      assert.equal(saved.rendition_key,null);
      assert.equal(saved.lease_id,null);
      assert.equal(writes,0);
    });
  }
  await check('retry',async ()=>{
    const id=await enqueue(valid);
    let calls=0;
    const processOne=run(valid,{writeAvatar:async()=>{calls++;throw Error('storage unavailable');}});
    for (let n=1;n<=4;n++) {
      if (n>1) await admin.query('UPDATE '+table+' SET next_attempt_at=now() WHERE upload_id=$1',[id]);
      const started=(await admin.query('SELECT now() AS ts')).rows[0].ts;
      const outcome=await processOne();
      const saved=await row(id);
      assert.equal(saved.attempts,n);
      assert.equal(saved.lease_id,null);
      assert.equal(saved.lease_until,null);
      assert.equal(saved.rendition_key,null);
      if (n<4) {
        assert.equal(outcome,'retry');
        assert.equal(saved.status,'processing');
        assert.ok(saved.next_attempt_at >= new Date(started.getTime()+1000*2**(avatar?n-1:n)));
      } else {
        assert.equal(saved.status,'failed');
        assert.equal(saved.failure_code,'PROCESSING_UNAVAILABLE');
        assert.equal(outcome,'failed');
      }
    }
    assert.equal(await processOne(),'idle');
    assert.equal(calls,4);
  });
  await check('exhausted',async ()=>{
    let reads=0;
    const id=await enqueue(valid,'found',4);
    assert.equal(await run(valid,{readSource:async()=>{reads++;return valid;}})(),'failed');
    assert.equal(reads,0);
    assert.equal((await row(id)).failure_code,'PROCESSING_UNAVAILABLE');
  });
  if (avatar) await verify('profile-avatar-owner',async ()=>{
    const attach=(account,avatarUploadId)=>updateProfile(identity,account,new Date(),{avatarUploadId});
    const saved=await attach(owner,original);
    assert.equal(saved.code,200);
    assert.ok(saved.row.avatar_public_id);
    assert.notEqual(saved.row.avatar_public_id,original);
    const before=await updateProfile(identity,other,new Date(),{displayName:'Fixture'});
    assert.equal(before.code,200);
    const audit=async ()=>(await admin.query('SELECT count(*) FROM profile_audit WHERE actor_id=$1',[other])).rows[0].count;
    const count=await audit();
    for (const id of [original,randomUUID(),'invalid',42]) {
      assert.deepEqual(await attach(other,id),{code:404});
      assert.deepEqual(await readProfile(identity,other),before.row);
    }
    assert.equal(await audit(),count);
    const failed=(await admin.query("SELECT upload_id FROM profile_uploads WHERE account_id=$1 AND status='failed'",[owner])).rows[0];
    assert.deepEqual(await attach(owner,failed.upload_id),{code:409});
    assert.deepEqual(await readProfile(identity,owner),saved.row);
  });
  await check('cleanup',async ()=>{
    const removed=[];
    let offline=true;
    const clean=cleanup(imageWorker,{removeVersions:async (key,exact)=>{
      if (offline) throw Error('storage offline');
      removed.push([key,exact]);
    }},24);
    assert.equal(await clean(),'idle');
    await admin.query(`UPDATE ${table} SET updated_at=now()-interval '26 hours',
      upload_expires_at=now()-interval '27 hours',confirmation_expires_at=now()-interval '26 hours' WHERE upload_id=$1`,[original]);
    if (avatar) {
      assert.equal(await clean(),'idle');
      const detached=await updateProfile(identity,owner,new Date(),{avatarUploadId:null});
      assert.equal(detached.code,200);
      assert.equal(detached.row.avatar_public_id,null);
      assert.equal(detached.row.avatar_upload_id,null);
    }
    await assert.rejects(clean(),/storage offline/);
    assert.equal((await row(original)).cleaned_at,null);
    offline=false;
    assert.equal(await clean(),avatar?'expired':'cleaned');
    assert.deepEqual(removed,avatar?[[source(original),true],[rendition(original),false]]:[[source(original),true]]);
    assert.ok((await row(original)).cleaned_at);
    assert.equal(await clean(),'idle');
  });
}

try {
  await admin.query("INSERT INTO identity_accounts(account_id,email_normalized,password_hash,verified_at) VALUES ($1,$2,'test',now())",[owner,owner+'@example.test']);
  await admin.query("INSERT INTO identity_accounts(account_id,email_normalized,password_hash,verified_at) VALUES ($1,$2,'test',now())",[other,other+'@example.test']);
  await verify('worker-private-columns',async ()=>{
    for (const sql of ['SELECT password_hash FROM identity_accounts','SELECT email_normalized FROM identity_accounts',
      'SELECT account_id FROM profile_uploads','SELECT draft_id FROM draft_photo_uploads']) {
      await assert.rejects(imageWorker.query(sql),{code:'42501'});
    }
  });
  await verify('profile-fields',async ()=>{
    for (const body of [null,[],{},42,{displayName:'Fixture',accountId:other},{avatarPublicId:randomUUID()}]) {
      assert.deepEqual(await updateProfile(identity,owner,new Date(),body),{code:400});
    }
    for (const displayName of [null,' ','x'.repeat(51),'sample@example.test','０１２３４５６７８９']) {
      const result=await updateProfile(identity,owner,new Date(),{displayName});
      assert.equal(result.code,400);
      assert.equal(result.error.code,'INVALID_DISPLAY_NAME');
    }
    assert.equal(await readProfile(identity,owner),undefined);
    assert.equal((await admin.query('SELECT 1 FROM profile_audit WHERE actor_id=$1',[owner])).rowCount,0);
  });
  for (const [type,id] of Object.entries(drafts)) {
    await admin.query(`INSERT INTO post_drafts(draft_id,account_id,type,title,description,category_id,occurred_at,custody)
      VALUES ($1,$2,$3,'Wallet','Synthetic test description','wallet',now(),$4)`,[id,owner,type,type==='found'?'heldByFinder':null]);
  }
  await images('avatar');
  await images('draft');
  await verify('password-notice',async ()=>{
    const id=randomUUID();
    const sent=[];
    const send=createPasswordChangeMailer(worker,async mail=>{
      sent.push(mail);
      if (sent.length===1) throw Error('temporary delivery failure');
    });
    await admin.query('INSERT INTO password_change_mail_jobs(event_id,account_id,next_attempt_at) VALUES ($1,$2,now())',[id,owner]);
    assert.equal(await send(),'PENDING');
    assert.equal(await send(),'idle');
    await admin.query('UPDATE password_change_mail_jobs SET next_attempt_at=now() WHERE event_id=$1',[id]);
    assert.equal(await send(),'SENT');
    assert.equal(await send(),'idle');
    assert.deepEqual(sent[0],sent[1]);
    assert.equal(sent[0].email,owner+'@example.test');
    assert.equal(sent[0].idempotencyKey,'identity/passwordChange/'+id);
  });
  await verify('password-notice-exhausted',async ()=>{
    const expired=randomUUID();
    const final=randomUUID();
    await admin.query(`INSERT INTO password_change_mail_jobs
      (event_id,account_id,state,attempts,next_attempt_at,lease_id,lease_until) VALUES
      ($1,$3,'SENDING',4,now(),$4,now()-interval '1 minute'),
      ($2,$3,'PENDING',3,now(),null,null)`,[expired,final,owner,randomUUID()]);
    const deliveries=[];
    const send=createPasswordChangeMailer(worker,async mail=>{
      deliveries.push(mail.idempotencyKey);
      throw Error('delivery unavailable');
    });
    assert.equal(await send(),'DEAD');
    assert.equal(await send(),'idle');
    assert.deepEqual(deliveries,['identity/passwordChange/'+final]);
    const {rows}=await admin.query(`SELECT state,attempts,lease_id,lease_until
      FROM password_change_mail_jobs WHERE event_id IN ($1,$2)`,[expired,final]);
    assert.equal(rows.length,2);
    for (const job of rows) assert.deepEqual(job,{state:'DEAD',attempts:4,lease_id:null,lease_until:null});
  });
} finally {
  await Promise.all([admin.end(),worker.end(),imageWorker.end(),identity.end()]);
}
