import { appendFileSync } from 'node:fs';

// Keep raw responses, assertion messages and environment values out of artifacts.
export function record(caseId, status = 'passed') {
  if (process.env.LF_RESULTS) appendFileSync(process.env.LF_RESULTS, JSON.stringify({caseId,status}) + '\n');
}
export async function verify(id, action) {
  try {
    await action();
    record(id);
  } catch (error) {
    record(id, 'failed');
    throw error;
  }
}
