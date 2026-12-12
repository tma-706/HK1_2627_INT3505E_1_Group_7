-- Keep the member value for existing session and account consumers.
ALTER TABLE public.identity_accounts DROP CONSTRAINT identity_accounts_role_check;

UPDATE public.identity_accounts SET role = 'member' WHERE role = 'admin';

ALTER TABLE public.identity_accounts
    ADD CONSTRAINT identity_accounts_role_check CHECK (role = 'member');

DROP TABLE public.account_lookup_permissions;
DROP TABLE public.return_review_readers;
