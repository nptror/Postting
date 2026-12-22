import { appendFileSync } from 'node:fs';
import { resolveProjectRef } from './supabase-ref.mjs';

const missing = ['SUPABASE_DB_URL', 'SUPABASE_ACCESS_TOKEN', 'FLOWERSHOP_TOKEN_KEY'].filter(name => {
  const value = process.env[name]?.trim();
  return !value || /replace-with-|PROJECT_REF|POOLER_HOST|yourprojectreference/.test(value);
});

if (missing.length === 3 && process.env.GITHUB_EVENT_NAME === 'push' &&
    !process.env.SUPABASE_DB_URL && !process.env.SUPABASE_ACCESS_TOKEN && !process.env.SUPABASE_PROJECT_REF) {
  const message = 'Deployment skipped. Configure FLOWERSHOP_TOKEN_KEY, SUPABASE_DB_URL and SUPABASE_ACCESS_TOKEN in GitHub Actions Secrets.';
  console.log('::warning::' + message);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n');
  appendFileSync(process.env.GITHUB_OUTPUT, 'ready=false\n');
} else if (missing.length) {
  console.error('::error::Missing or placeholder GitHub Actions secrets: ' + missing.join(', ') +
    '. Configure them in Settings > Secrets and variables > Actions > Secrets.');
  process.exitCode = 1;
} else {
  try {
    const ref = resolveProjectRef(process.env);
    appendFileSync(process.env.GITHUB_ENV, 'SUPABASE_PROJECT_REF=' + ref + '\n');
    appendFileSync(process.env.GITHUB_OUTPUT, 'ready=true\n');
  } catch (error) {
    console.error('::error::' + error.message);
    process.exitCode = 1;
  }
}
