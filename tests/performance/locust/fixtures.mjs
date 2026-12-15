import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';

const password = process.env.LF_PERF_MODE === 'deployed'
  ? randomBytes(24).toString('base64url') : 'synthetic-perf-password-01';
const areaId = 'vnu-xuan-thuy';
const date = '2025-06-05';
const occurred = date + 'T05:00:00Z';
const now = 'transaction_timestamp()';
const lit = value => "'" + value.replaceAll("'", "''") + "'";
const insert = (table, columns, rows) => rows.length
  ? 'INSERT INTO public.' + table + ' (' + columns + ') VALUES\n'
      + rows.map(row => '(' + row.join(',') + ')').join(',\n') + ';\n'
  : '';

function verifyProject({ gateway, media, mailbox }) {
  const project = process.env.COMPOSE_PROJECT_NAME;
  if (!/^lf-perf-[a-z0-9-]+$/.test(project ?? '')) {
    throw new Error('COMPOSE_PROJECT_NAME must identify the isolated lf-perf-* project');
  }
  for (const [service, containerPort, url, protocol] of [
    ['nginx', '443', gateway, 'https:'], ['media-edge', '443', media, 'https:'],
    ['mailbox', '8025', mailbox, 'http:'],
  ]) {
    const endpoint = new URL(url);
    if (endpoint.hostname !== '127.0.0.1' || endpoint.protocol !== protocol
      || endpoint.href !== endpoint.origin + '/') {
      throw new Error(service + ' needs an isolated loopback origin');
    }
    const bindings = execFileSync('docker', ['port', project + '-' + service + '-1', containerPort], {
      encoding: 'utf8', timeout: 30_000, windowsHide: true,
    });
    if (!bindings.split(/\r?\n/).includes(endpoint.host)) {
      throw new Error(service + ' must map to the configured isolated loopback endpoint');
    }
  }
  return project;
}

function seedDatabase(project, sql) {
  try {
    execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-XAtq',
      '-v', 'ON_ERROR_STOP=1', '-U', 'campus_admin', '-d', 'campus'], {
      input: sql, timeout: 390_000, stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true,
    });
  } catch (error) {
    const reason = error.code || error.stderr?.toString().match(/ERROR:  ([^"\n]{1,80})/)?.[1] || 'psql failed';
    throw new Error('Isolated PostgreSQL fixture transaction failed: ' + reason);
  }
}

export function prepare({ owners, publishers, pairs, postsPerPair, discovery, preauthenticated }, seed) {
  const accounts = [], sessions = [], posts = [], questions = [];
  function account(withPassword = false) {
    const id = randomUUID();
    const email = 'perf-' + id + '@example.test';
    let passwordHash = 'fixture-session-only';
    if (withPassword) {
      const salt = randomBytes(16);
      const hash = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
      passwordHash = ['scrypt', '32768', '8', '3', salt.toString('base64url'), hash.toString('base64url')].join('$');
    }
    accounts.push([lit(id), lit(email), lit(passwordHash), now, "'member'"]);
    if (withPassword) return { id, email, password };
    const token = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(token).digest('hex');
    sessions.push(["decode('" + digest + "', 'hex')", lit(id), now, now + " + interval '8 hours'"]);
    return { id, email, token };
  }

  function post({ owner, type = 'found', status = 'open', visibility = 'visible',
                  title = 'Synthetic Campus Performance Item', day = occurred, questionId }) {
    const id = randomUUID();
    posts.push([lit(id), lit(type), lit(title), "'Synthetic item description'", "'accessories'", lit(areaId),
      lit(day), now, lit(status), lit(visibility), "'Campus Fixture'", owner ? lit(owner.id) : 'NULL',
      lit('/share/posts/' + id), type === 'found' ? "'heldByFinder'" : 'NULL']);
    if (questionId) questions.push([lit(id), '1', lit(questionId), "'What mark is on the inside?'"]);
    return id;
  }

  const fixture = {
    owners: Array.from({ length: owners }, () => {
      const owner = account();
      const postIds = Array.from({ length: 40 }, () => post({ owner, type: 'lost' }));
      return { ...owner, postIds };
    }),
    publishers: Array.from({ length: publishers }, () => account(!preauthenticated)),
    pairs: Array.from({ length: pairs }, () => {
      const owner = account();
      const claimant = account();
      return { owner, claimant, posts: Array.from({ length: postsPerPair }, () => {
        const questionId = randomUUID();
        return { postId: post({ owner, questionId }), questionId };
      }) };
    }),
  };
  let pendingSql = '';
  if (discovery) {
    const finder = account(), recipient = account(), interaction = randomUUID();

    const keyword = 'locust' + randomBytes(8).toString('hex').replace(/[0-9]/g, n => 'ghijklmnop'[Number(n)]);
    const title = 'Campus item ' + keyword;
    const eligibleIds = Array.from({ length: 45 }, () => post({ title }));
    const excludedIds = [
      post({ title, type: 'lost' }),
      post({title,status:'closed'}),post({title,status:'returned'}),
      ...['hidden', 'removed'].map(visibility => post({ title, visibility })),
    ];
    const pending = post({title, owner:finder, status:'pendingReturnConfirmation'});
    excludedIds.push(pending);
    pendingSql = insert('post_interactions','interaction_kind,interaction_id,post_id,post_type,sender_account_id,status',
      [["'claim'",lit(interaction),lit(pending),"'found'",lit(recipient.id),"'approved'"]])
      + insert('post_returns','request_id,post_id,interaction_kind,interaction_id,initiator_id,counterpart_id,started_at,status',
        [[lit(randomUUID()),lit(pending),"'claim'",lit(interaction),lit(finder.id),lit(recipient.id),now,"'pending'"]]);
    post({ title, day: '2025-06-06T05:00:00Z' });
    fixture.discovery = { keyword, eligibleIds, excludedIds, date, areaId, memberTokens: Array.from({ length: discovery }, () => account().token) };
  }
  seed('BEGIN;\n'
    + insert('identity_accounts', 'account_id, email_normalized, password_hash, verified_at, role', accounts)
    + insert('identity_sessions', 'token_digest, account_id, issued_at, expires_at', sessions)
    + insert('posts', 'post_id, type, title, description, category_id, area_id, occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url, custody', posts)
    + pendingSql
    + insert('published_verification_questions', 'post_id, position, question_id, text', questions)
    + (fixture.discovery ? "UPDATE public.posts SET public_subarea_id = 'xuan-thuy-library' WHERE post_id IN (" + fixture.discovery.eligibleIds.map(lit).join(',') + ");" : '')
    + 'COMMIT;');
  return fixture;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const settings = JSON.parse(process.argv[2]);
    const project = verifyProject(settings.endpoints);
    console.log(JSON.stringify(prepare(settings, sql => seedDatabase(project, sql))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
