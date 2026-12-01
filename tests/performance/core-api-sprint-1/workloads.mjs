// These budgets describe the CI generator. The product specifications do not define Core API SLOs.
const load = (cycle, rate = 2, repeats = 6, maxInFlight = 10) => ({
  type: 'load',
  phases: [{ name: 'load', cycle, rate, repeats, maxInFlight }],
});

const identity = ['uc01-register', 'uc02-login', 'uc03-reset', 'uc04-profile', 'uc20-security-email'];
const publication = [
  'uc05-lost', 'uc06-found', 'uc07-questions', 'uc09-questions', 'uc23-text', 'uc24-image',
];
const discovery = ['uc08-owner', 'uc11-feed', 'uc12-search', 'uc13-detail', 'uc14-share'];
const all = [...identity, ...publication, ...discovery, 'publish-discover'];
const reads = ['uc11-feed', 'uc12-search', 'uc11-feed', 'uc13-detail', 'uc14-share', 'uc08-owner'];
const phase = (name, cycle, rate, repeats, maxInFlight = 16) => ({ name, cycle, rate, repeats, maxInFlight });
const recovery = phase('recovery', reads, 2, 3);
const volumeReads = ['owner-volume', 'feed-volume', 'search-volume'];
const pressure = { minWindowAttempts: 10, windowMs: 5_000, maxFailurePct: 20 };

export const profiles = {
  ...Object.fromEntries(all.filter(id => id !== 'publish-discover')
    .map(id => [id, load([id], discovery.includes(id) ? 4 : 1)])),
  'identity-load': load(identity, 2, 4),
  'publication-load': load([...publication, 'publish-discover'], 2, 4),
  'discovery-load': load(reads, 6, 5),
  'discovery-volume': {
    type: 'load',
    minSuccessfulJourneys: 40,
    phases: Array.from({ length: 3 }, (_, index) => phase('window-' + (index + 1), volumeReads, 9, 40)),
  },
  'sprint-load': load([...all, 'uc11-feed', 'uc12-search', 'uc13-detail', 'uc08-owner'], 3, 4, 16),
  'uc09-edit': load(['uc09-edit'], 1),
  'uc12-radius': load(['uc12-radius'], 2),
  'sprint-contract': load([...all, 'uc09-edit', 'uc12-radius'], 3, 4, 16),
  'publication-five-photos': load(['publish-five-photos'], 1 / 10, 4, 4),
  'discovery-spike': {
    type: 'spike', stop: pressure, phases: [
      phase('baseline', reads, 3, 4),
      phase('burst', reads, 24, 32, 24),
      recovery,
    ],
  },
  'discovery-soak': {
    type: 'soak', stop: pressure, phases: Array.from({ length: 10 }, (_, index) =>
      phase('minute-' + (index + 1), reads, 4, 40)),
  },
  'discovery-stress': {
    type: 'stress', stop: pressure, phases: [
      phase('baseline', reads, 4, 4),
      phase('elevated', reads, 12, 20, 24),
      phase('sustained', reads, 24, 80, 24),
      recovery,
    ],
  },
  'discovery-breakpoint': {
    type: 'breakpoint', stop: pressure, phases: [
      ...[4, 8, 12, 16, 20, 24].map(rate => phase('step-' + rate, reads, rate, rate * 2, 24)),
      recovery,
    ],
  },
};

export const suites = {
  uc: [...identity, ...publication, ...discovery],
  cluster: ['identity-load', 'publication-load', 'discovery-load', 'publication-five-photos'],
  latency: ['discovery-volume'],
  sprint: ['sprint-load'],
  contract: ['uc09-edit', 'uc12-radius', 'sprint-contract'],
  photos: ['publication-five-photos'],
  spike: ['discovery-spike'],
  soak: ['discovery-soak'],
  stress: ['discovery-stress'],
  breakpoint: ['discovery-breakpoint'],
};

// Every successful case must provide the signals that make its outcome observable.
// Signals with conditional branches require at least one sample per phase.
export const signals = {
  'uc01-register': ['http.registerAccount', 'outcome.verificationEmailVisible', 'http.verifyAccountEmail'],
  'uc02-login': ['http.createPasswordSession', 'http.getCurrentSession', 'http.revokeCurrentSession'],
  'uc03-reset': ['http.requestPasswordReset', 'http.getEmailRequestStatus', 'outcome.resetEmailVisible',
    'http.resetPassword', 'http.createPasswordSession'],
  'uc04-profile': ['http.getMyProfile', 'http.updateMyProfile', 'http.createAuxiliaryUpload', 'outcome.uploadReady'],
  'uc05-lost': ['http.publishPostDraft', 'http.getMyPost', 'outcome.uploadReady'],
  'uc06-found': ['http.publishPostDraft', 'http.getPublicPost', 'http.getDraftTextRedactionReview'],
  'uc07-questions': ['http.setDraftVerificationQuestions'],
  'uc08-owner': ['http.listMyPosts', 'http.getMyPost', 'http.getMyPostLocation'],
  'uc09-questions': ['http.replacePostVerificationQuestions', 'http.getPostVerificationQuestions'],
  'uc09-edit': ['http.updatePost', 'http.getMyPostLocation'],
  'uc11-feed': ['http.listPublicPosts.p1', 'http.listPublicPosts.p2'],
  'uc12-search': ['http.listPublicPosts.p1', 'http.listPublicPosts.p2'],
  'uc12-radius': ['http.listPublicPosts.radius', 'http.listPublicPosts.radiusCursorMismatch'],
  'owner-volume': ['http.listMyPosts.p1', 'http.listMyPosts.p2'],
  'feed-volume': ['http.listPublicPosts.p1', 'http.listPublicPosts.p2'],
  'search-volume': ['http.listPublicPosts.p1', 'http.listPublicPosts.p2'],
  'uc13-detail': ['http.getPublicPost'],
  'uc14-share': ['http.getPublicPost'],
  'uc20-security-email': ['http.changeMyPassword', 'outcome.securityEmailVisible', 'http.createPasswordSession'],
  'uc23-text': ['http.createDraftTextRedactionReview', 'http.setDraftManualRedaction', 'http.getDraftTextRedactionReview'],
  'uc24-image': ['http.uploadObject', 'http.confirmUpload', 'outcome.imageAwaitingRedaction',
    'outcome.imageRedactionReady', 'outcome.uploadReady', 'http.publishPostDraft', 'http.getPublicPost'],
  'publish-discover': ['http.publishPostDraft', 'outcome.searchVisibleAfterPublication',
    'http.getMyPost', 'http.listPublicPosts.p1', 'http.getPublicPost'],
  'publish-five-photos': ['http.uploadObject', 'outcome.uploadReady', 'outcome.imageRedactionReady',
    'http.publishPostDraft', 'http.getMyPost', 'http.getPublicPost'],
};

export const evidence = {
  minStartRatio: 0.95,
  minSuccessfulJourneys: 3,
  maxJourneyFailurePct: 0,
  maxRate: 24,
  maxInFlight: 24,
};
