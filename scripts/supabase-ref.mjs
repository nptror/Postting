export function resolveProjectRef({ SUPABASE_PROJECT_REF, SUPABASE_DB_URL }) {
  const valid = ref => /^[a-z0-9]{20}$/.test(ref) && ref !== 'yourprojectreference';
  const configured = SUPABASE_PROJECT_REF?.trim();
  if (configured && configured !== 'yourprojectreference') {
    const ref = configured.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/)?.[1] ?? configured;
    if (valid(ref)) return ref;
    throw Error('Invalid SUPABASE_PROJECT_REF. Set the real Supabase project ID in GitHub Actions Variables.');
  }
  if (SUPABASE_DB_URL) {
    try {
      const url = new URL(SUPABASE_DB_URL);
      const ref = url.hostname.match(/^db\.([a-z0-9]{20})\.supabase\.co$/)?.[1]
        ?? (/\.pooler\.supabase\.com$/.test(url.hostname) && url.username.match(/^postgres\.([a-z0-9]{20})$/)?.[1]);
      if (ref && valid(ref)) return ref;
    } catch { /* Never include the connection string in diagnostics. */ }
  }
  throw Error('Set SUPABASE_PROJECT_REF in GitHub Settings > Secrets and variables > Actions > Variables. Copy the project ID from the Supabase dashboard.');
}
