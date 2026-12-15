// ruleid: enforce-db-tls
const invalid = {rejectUnauthorized: false};
// ok: enforce-db-tls
const valid = {rejectUnauthorized: true};
// ruleid: enforce-redirect-policy
fetch(url, {headers});
// ok: enforce-redirect-policy
fetch(url, {headers, redirect: 'error'});
