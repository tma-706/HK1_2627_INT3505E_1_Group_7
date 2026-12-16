import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { identityResponseCoverage } from './identity-response-scenarios.mjs';

// All requests go through the real HTTPS gateway and Core handlers. SQL is
// restricted by http.mjs to the randomly named, disposable contract database.
export async function extendResponseCoverage(h) {
    const {call,group,fixture,sql,inspect,context,operations,fixtures,owner,member,stranger,main,category,draft,found,lost,pair,review,upload,code,password} = h;
    const declared = (id,status) => operations.get(id).operation.responses[String(status)];
    await group('Response matrix / malformed path and query parameters', async () => {
        for(const [id,opts] of [...fixtures]) {
            const e=operations.get(id);
            if(!declared(id,400)||e.method!=='GET')continue;
            const params=Object.keys(opts.params??{});
            await group('Invalid parameter / '+id,()=>call(id,400,params.length
                ? {...opts,params:{...opts.params,[params[0]]:'bad\u0001path'}}
                : {...opts,query:{...opts.query,limit:'not-a-number'}}));
        }
    });
    await group('Response matrix / moderated accounts', async () => {
        const ids=[owner,member,stranger].map(a=>{assert.match(a.accountId,/^[a-f0-9-]{36}$/i);return "'"+a.accountId+"'";}).join(',');
        sql(`UPDATE public.identity_accounts SET moderation_until=now()+interval '1 hour' WHERE account_id IN (${ids})`);
        try {
            for(const [id,opts] of [...fixtures]) if(declared(id,403)&&opts.token)
                await group('Moderation forbidden / '+id,()=>call(id,403,opts));
            await call('revokeCurrentSession',403,{token:owner.token});
            await call('changeMyPassword',403,{token:owner.token,body:{currentPassword:password,newPassword:password+'different'}});
            await call('createPasswordSession',403,{body:{email:owner.email,password}});
            await call('listPublicPosts',403,{token:owner.token});
        } finally {sql(`UPDATE public.identity_accounts SET moderation_until=NULL WHERE account_id IN (${ids})`);}
        await call('revokeCurrentSession',401);
        await call('changeMyPassword',401,{body:{currentPassword:password,newPassword:password+'different'}});
        await call('listPublicPosts',401,{token:'x'.repeat(43)});
    });
    await group('Response matrix / draft business rules and stale reviews',async()=>{
        const x=await draft('found','wallet');
        await call('createPostDraft',422,{token:owner.token,body:{...x.body,photoUploadIds:[randomUUID()]}});
        await call('updatePostDraft',422,{token:owner.token,params:x.params,body:{photoUploadIds:[randomUUID()]}});
        await call('createDraftTextRedactionReview',409,{token:owner.token,params:x.params,body:{title:'Stale title',description:x.body.description}});
        const r=await review(x);
        const rp={...x.params,reviewId:r};
        await call('setDraftManualRedaction',422,{token:owner.token,params:rp,body:{titlePreview:x.body.title,descriptionPreview:'',publicLocationLabelPreview:'person@example.test'}});
        await call('updatePostDraft',200,{token:owner.token,params:x.params,body:{title:'Updated draft'}});
        await call('setDraftManualRedaction',409,{token:owner.token,params:rp,body:{titlePreview:x.body.title,descriptionPreview:x.body.description}});
        await call('setDraftVerificationQuestions',409,{token:owner.token,params:main.params,body:{questions:['A new question?']}});
        await call('publishPostDraft',409,{token:owner.token,params:main.params,body:{}});
        await call('replacePostVerificationQuestions',409,{token:owner.token,params:{postId:main.post.postId},body:{questions:['A new question?']}});
        const l=await lost();
        await call('reopenPost',409,{token:owner.token,params:{postId:l.postId}});
    });
    await group('Response matrix / upload integrity, limits and grant conflicts',async()=>{
        const x=await draft('found','wallet');
        const body={contentType:'image/png',sizeBytes:120,sha256:'0'.repeat(64)};
        const headers={'Idempotency-Key':randomUUID()};
        const grant=await call('createDraftPhotoUpload',201,{token:owner.token,params:x.params,headers,body});
        await call('createDraftPhotoUpload',409,{token:owner.token,params:x.params,headers,body:{...body,sizeBytes:121}});
        await call('createDraftPhotoUpload',422,{token:owner.token,params:x.params,headers:{'Idempotency-Key':randomUUID()},body:{...body,sizeBytes:10000001}});
        const p={uploadId:grant.uploadId};
        await call('confirmUpload',422,{token:owner.token,params:p,body:{}});
        await call('createDocumentRedactionJob',422,{token:owner.token,params:p,body:{}});
        await call('approveDocumentRedaction',422,{token:owner.token,params:p,body:{jobId:randomUUID()}});
        const y=await draft('found',category);
        const doc=await call('createDraftPhotoUpload',201,{token:owner.token,params:y.params,headers:{'Idempotency-Key':randomUUID()},body});
        await call('createDocumentRedactionJob',409,{token:owner.token,params:{uploadId:doc.uploadId},body:{}});
        sql(`UPDATE public.draft_photo_uploads SET confirmation_expires_at=now()-interval '1 minute' WHERE upload_id='${grant.uploadId}'`);
        await call('confirmUpload',409,{token:owner.token,params:p,body:{}});
        const auxiliary={...body,purpose:'avatar'};
        const avatar=await call('createAuxiliaryUpload',201,{token:owner.token,headers,body:auxiliary});
        await call('createAuxiliaryUpload',409,{token:owner.token,headers,body:{...auxiliary,sizeBytes:121}});
        await call('createAuxiliaryUpload',422,{token:owner.token,headers:{'Idempotency-Key':randomUUID()},body:{...auxiliary,sizeBytes:10000001}});
        await call('updateMyProfile',404,{token:owner.token,body:{avatarUploadId:randomUUID()}});
        await call('updateMyProfile',409,{token:owner.token,body:{avatarUploadId:avatar.uploadId}});
    });
    await group('Response matrix / claims, quotas and handover conflicts',async()=>{
        const f=await found(),p={postId:f.post.postId};
        await call('submitClaim',422,{token:member.token,params:p,body:{answers:[{questionId:randomUUID(),answer:'Wrong question version'}]}});
        const x=await pair(f);
        await call('getClaimQuestions',409,{token:member.token,params:p});
        await call('submitClaim',409,{token:member.token,params:p,body:{answers:[]}});
        await call('decideClaim',409,{token:owner.token,params:x.cp,body:{decision:'reject'}});
        await call('agreeConversationHandover',409,{token:owner.token,params:x.chat,body:{step:'agreeToReturn'}});
        await call('agreeConversationHandover',200,{token:member.token,params:x.chat,body:{step:'identify'}});
        const wait=await call('agreeConversationHandover',200,{token:owner.token,params:x.chat,body:{step:'agreeToReturn'}});
        const rp={...p,requestId:wait.returnActions.activeReturnRequestId};
        await call('confirmPostReturn',409,{token:owner.token,params:p,body:{requestId:rp.requestId}});
        await call('confirmPostReturn',200,{token:member.token,params:p,body:{requestId:rp.requestId}});
        await call('setMyReturnCancellation',409,{token:owner.token,params:rp,body:{agreed:true}});
        const quota=await found(),qp={postId:quota.post.postId};
        const q=await call('getClaimQuestions',200,{token:member.token,params:qp});
        const answers=q.questions.map(q=>({questionId:q.questionId,answer:'Synthetic test answer'}));
        for(let i=0;i<3;i++) {
            const c=await call('submitClaim',201,{token:member.token,params:qp,body:{answers}});
            await call('decideClaim',200,{token:owner.token,params:{...qp,claimId:c.claimId},body:{decision:'reject'}});
        }
        await call('submitClaim',429,{token:member.token,params:qp,body:{answers}});
    });
    await identityResponseCoverage(h);
    await group('Response matrix / password errors and retry limits',async()=>{
        await call('changeMyPassword',422,{token:stranger.token,body:{currentPassword:password,newPassword:password}});
        for(let i=0;i<4;i++)await call('changeMyPassword',422,{token:stranger.token,body:{currentPassword:'wrong-password',newPassword:password+'next'}});
        await call('changeMyPassword',429,{token:stranger.token,body:{currentPassword:'wrong-password',newPassword:password+'next'}});
        sql(`DELETE FROM public.password_change_windows WHERE account_id='${stranger.accountId}'`);
    });
}

export async function dependencyResponseCoverage({call,group,fixtures,operations,context,owner}) {
    await group('Response matrix / request-scoped database outages', async () => {
        for(const [id,opts] of [...fixtures]) if(operations.get(id).operation.responses['503'])
            await group('Dependency unavailable / '+id, () => call(id,503,{...opts,headers:{...opts.headers,'x-contract-db-failure':context.secret}}));
    });

    await call('getCurrentSession',200,{token:owner.token});
}
