// Minimal GitHub REST client for the admin page. Runs in the browser; the
// token stays in memory and in this browser's storage only. `fetchImpl` is
// injectable so tests can use a fake GitHub.
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, { status = 0, kind = 'other' } = {}) {
    super(message);
    this.status = status;
    this.kind = kind; // auth | permission | missing | conflict | network | other
  }
}

function friendly(status, data, what) {
  const detail = data?.message ? ` (GitHub said: ${data.message})` : '';
  if (status === 401) return new GitHubError('The token was refused. It may be mistyped or expired: make a new one and paste it in.', { status, kind: 'auth' });
  if (status === 403 && /rate limit/i.test(data?.message ?? '')) return new GitHubError('GitHub says too many requests. Wait a few minutes and try again.', { status, kind: 'other' });
  if (status === 403) return new GitHubError(`The token isn't allowed to ${what}. Check its permissions: Contents read and write, Actions read and write.${detail}`, { status, kind: 'permission' });
  if (status === 404) return new GitHubError(`Couldn't find that on GitHub while trying to ${what}. Check the owner and repository names, and that the token can see this repository.${detail}`, { status, kind: 'missing' });
  return new GitHubError(`GitHub returned an error while trying to ${what} (HTTP ${status}).${detail}`, { status });
}

function decodeBase64Utf8(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function createGitHub({ token, owner, repo, branch = 'main', fetchImpl = (...a) => fetch(...a) }) {
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  async function call(method, path, body, what) {
    let res;
    try {
      res = await fetchImpl(API + path, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      throw new GitHubError(`Couldn't reach GitHub to ${what}. Check the internet connection.`, { kind: 'network' });
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = friendly(res.status, data, what);
      err.raw = data;
      throw err;
    }
    return data;
  }

  async function head() {
    const ref = await call('GET', `${base}/git/ref/heads/${encodeURIComponent(branch)}`, null, `read the ${branch} branch`);
    return ref.object.sha;
  }

  // { sha (blob), text } or null if the file doesn't exist at that commit.
  async function readFile(path, ref) {
    try {
      const data = await call('GET', `${base}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`, null, `read ${path}`);
      return { sha: data.sha, text: decodeBase64Utf8(data.content ?? '') };
    } catch (err) {
      if (err.kind === 'missing') return null;
      throw err;
    }
  }

  async function readJson(path, ref) {
    const f = await readFile(path, ref);
    if (!f) return null;
    try {
      return { sha: f.sha, value: JSON.parse(f.text) };
    } catch {
      throw new GitHubError(`${path} isn't valid JSON. Fix it on GitHub, or ask for help.`);
    }
  }

  // One commit for several files. files: { path: text | null (delete) }.
  // expected: { path: blob sha the editor saw | null (didn't exist) }.
  // If the branch moved since `baseSha`, retry on top of it, but only when none
  // of these files changed in between; otherwise refuse rather than overwrite.
  async function commit({ baseSha, files, expected, message }) {
    let parent = baseSha;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parentCommit = await call('GET', `${base}/git/commits/${parent}`, null, 'read the latest commit');
      const tree = await call('POST', `${base}/git/trees`, {
        base_tree: parentCommit.tree.sha,
        tree: Object.entries(files).map(([path, text]) => (text == null
          ? { path, mode: '100644', type: 'blob', sha: null }
          : { path, mode: '100644', type: 'blob', content: text })),
      }, 'prepare the save');
      const created = await call('POST', `${base}/git/commits`, { message, tree: tree.sha, parents: [parent] }, 'save');
      try {
        await call('PATCH', `${base}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: created.sha, force: false }, 'save');
        return created.sha;
      } catch (err) {
        if (err.status !== 422 && err.status !== 409) throw err;
        const latest = await head();
        for (const path of Object.keys(files)) {
          const now = await readFile(path, latest);
          if ((now?.sha ?? null) !== (expected[path] ?? null)) {
            throw new GitHubError(`Someone else changed ${path} since this page loaded. Reload and make the change again.`, { status: 409, kind: 'conflict' });
          }
        }
        parent = latest; // only other files changed: try again on top of them
      }
    }
    throw new GitHubError('GitHub kept changing while saving. Wait a moment and try again.', { status: 409, kind: 'conflict' });
  }

  return {
    owner,
    repo,
    branch,
    whoami: () => call('GET', '/user', null, 'check the token'),
    repoInfo: () => call('GET', base, null, 'open the repository'),
    head,
    readFile,
    readJson,
    commit,
    runWorkflow: (file) => call('POST', `${base}/actions/workflows/${encodeURIComponent(file)}/dispatches`, { ref: branch }, 'start the scraper'),
    // Is the scheduled job on, and how did its last run go?
    async workflowStatus(file) {
      const wf = await call('GET', `${base}/actions/workflows/${encodeURIComponent(file)}`, null, 'check the scraper');
      const runs = await call('GET', `${base}/actions/workflows/${encodeURIComponent(file)}/runs?per_page=1`, null, 'check the scraper');
      const r = runs?.workflow_runs?.[0];
      return {
        state: wf.state, // active | disabled_inactivity | disabled_manually
        lastRun: r ? { status: r.status, conclusion: r.conclusion, at: r.run_started_at ?? r.created_at, url: r.html_url } : null,
      };
    },
    enableWorkflow: (file) => call('PUT', `${base}/actions/workflows/${encodeURIComponent(file)}/enable`, null, 'turn the scraper back on'),
  };
}
