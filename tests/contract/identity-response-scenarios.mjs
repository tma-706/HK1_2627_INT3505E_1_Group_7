import {randomUUID,randomBytes,createHash} from 'node:crypto';

export async function identityResponseCoverage({call,group,fixture,sql,owner,password}) {
    await group('Identity responses / invalid payloads, OTP limits and expired link',async()=>{
        for(const id of ['requestPasswordReset','confirmPasswordReset','resetPassword','changeMyPassword'])
            await call(id,400,{token:owner.token,body:{}});
        const email='missing-'+randomUUID()+'@example.test';
        for(let i=0;i<3;i++) await call('requestVerificationEmail',202,{body:{email}});
        await call('requestVerificationEmail',429,{body:{email}});
        for(let i=0;i<4;i++) await call('requestPasswordReset',202,{body:{email}});
        await call('requestPasswordReset',429,{body:{email}});
        for(let i=0;i<4;i++)await call('verifyAccountEmail',400,{body:{email,code:'000000'}});
        await call('verifyAccountEmail',429,{body:{email,code:'000000'}});
        for(let i=0;i<4;i++)await call('confirmPasswordReset',400,{body:{email,code:'000000'}});
        await call('confirmPasswordReset',429,{body:{email,code:'000000'}});
        await call('resetPassword',429,{body:{email,code:'000000',newPassword:password+'reset'}});
        // A known, expired synthetic link, not a random nonexistent token.
        const token=randomBytes(32).toString('base64url'),digest=createHash('sha256').update(token).digest('hex');
        sql(`INSERT INTO public.identity_verification_tokens(token_digest,account_id,issued_at,expires_at)
            VALUES(decode('${digest}','hex'),'${owner.accountId}',now()-interval '30 minutes',now()-interval '15 minutes')`);
        await call('verifyAccountEmail',410,{body:{token}});
    });
    await group('Google responses / ineligible email and competing registration confirmations',async()=>{
        async function confirmation(subject,email,expected=200) {
            const c=await call('createGoogleChallenge',200,{body:{}});
            const jwt=await fixture('/google/token',{nonce:c.nonce,subject,email});
            return call('continueWithGoogle',expected,{body:{challenge:c.challenge,idToken:jwt.token}});
        }
        await confirmation('ineligible-'+randomUUID(),'fixture@example.test',403);
        const subject='duplicate-'+randomUUID(),email=subject+'@gmail.com';
        const first=await confirmation(subject,email),second=await confirmation(subject,email);
        await call('registerGoogleAccount',201,{body:{confirmation:first.confirmation}});
        await call('registerGoogleAccount',409,{body:{confirmation:second.confirmation}});
    });
    await group('Google responses / shared IP attempt limiter',async()=>{
        // The production limiter is 120 per minute. Seed the actual window at
        // its boundary to keep the test fast; all three handlers run normally.
        await call('createGoogleChallenge',200,{body:{}});
        sql("UPDATE public.identity_google_rate_windows SET attempts=120,expires_at=now()+interval '1 minute'");
        try {
            for(const id of ['createGoogleChallenge','continueWithGoogle','registerGoogleAccount'])
                await call(id,429,{body:{}});
        } finally {sql('DELETE FROM public.identity_google_rate_windows');}
    });
}
