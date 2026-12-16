// In-memory GitHub for tests: just the REST endpoints the admin page uses.
import { createHash } from 'node:crypto';

const blobSha = (text) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');
let counter = 0;
const newSha = () => createHash('sha1').update(`c${(counter += 1)}${Math.random()}`).digest('hex');

export class FakeGitHub {
  constructor({ files = {}, token = 'good-token', owner = 'fam', repo = 'kocher-iditarod', branch = 'main', scopes = ['contents', 'actions'] } = {}) {
    Object.assign(this, { token, owner, repo, branch, scopes });
    this.commits = new Map();
    this.trees = new Map();
    this.dispatches = [];
    this.workflowState = 'active';
    this.runs = [];
    this.requests = [];
    const tree = newSha();
    this.trees.set(tree, { ...files });
    const c = newSha();
    this.commits.set(c, { tree, parents: [], message: 'initial' });
    this.headSha = c;
  }

  files(at = this.headSha) { return this.trees.get(this.commits.get(at).tree); }
  read(path) { const t = this.files()[path]; return t == null ? null : JSON.parse(t); }

  // Another writer (e.g. the scraper) commits directly.
  push(changes, message = 'outside change') {
    const files = { ...this.files() };
    for (const [p, t] of Object.entries(changes)) { if (t == null) delete files[p]; else files[p] = t; }
    const tree = newSha(); this.trees.set(tree, files);
    const c = newSha(); this.commits.set(c, { tree, parents: [this.headSha], message });
    this.headSha = c;
  }

  // fetch-compatible
  fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    this.requests.push({ method, path: u.pathname, body });
    const reply = (status, data) => new Response(data == null ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    if ((init.headers?.Authorization ?? '') !== `Bearer ${this.token}`) return reply(401, { message: 'Bad credentials' });
    if (u.pathname === '/user') return reply(200, { login: 'tester' });
    const base = `/repos/${this.owner}/${this.repo}`;
    if (!u.pathname.startsWith(base)) return reply(404, { message: 'Not Found' });
    const rest = u.pathname.slice(base.length);
    const writeNeeds = (scope) => !this.scopes.includes(scope) && reply(403, { message: 'Resource not accessible by personal access token' });

    if (rest === '' && method === 'GET') return reply(200, { full_name: `${this.owner}/${this.repo}`, default_branch: this.branch });
    if (rest === `/git/ref/heads/${this.branch}`) return reply(200, { object: { sha: this.headSha } });
    if (rest.startsWith('/contents/') && method === 'GET') {
      const path = decodeURIComponent(rest.slice('/contents/'.length));
      const ref = u.searchParams.get('ref') ?? this.headSha;
      const text = this.files(ref)?.[path];
      if (text == null) return reply(404, { message: 'Not Found' });
      return reply(200, { sha: blobSha(text), encoding: 'base64', content: Buffer.from(text, 'utf8').toString('base64').replace(/(.{60})/g, '$1\n') });
    }
    if (rest.startsWith('/git/commits/') && method === 'GET') {
      const c = this.commits.get(rest.slice('/git/commits/'.length));
      return c ? reply(200, { sha: rest.slice(13), tree: { sha: c.tree } }) : reply(404, { message: 'Not Found' });
    }
    if (rest === '/git/trees' && method === 'POST') {
      const denied = writeNeeds('contents'); if (denied) return denied;
      const files = { ...this.trees.get(body.base_tree) };
      for (const e of body.tree) { if (e.sha === null) delete files[e.path]; else files[e.path] = e.content; }
      const sha = newSha(); this.trees.set(sha, files);
      return reply(201, { sha });
    }
    if (rest === '/git/commits' && method === 'POST') {
      const sha = newSha(); this.commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message });
      return reply(201, { sha });
    }
    if (rest === `/git/refs/heads/${this.branch}` && method === 'PATCH') {
      const c = this.commits.get(body.sha);
      if (!body.force && c.parents[0] !== this.headSha) return reply(422, { message: 'Update is not a fast forward' });
      this.headSha = body.sha;
      return reply(200, { object: { sha: body.sha } });
    }
    if (rest.startsWith('/actions/workflows/') && rest.endsWith('/dispatches') && method === 'POST') {
      const denied = writeNeeds('actions'); if (denied) return denied;
      this.dispatches.push({ workflow: decodeURIComponent(rest.split('/')[3]), ref: body.ref });
      this.runs.unshift({ status: 'queued', conclusion: null, created_at: new Date().toISOString(), html_url: 'https://github.com/fam/runs/1' });
      return new Response(null, { status: 204 });
    }
    if (/^\/actions\/workflows\/[^/]+$/.test(rest) && method === 'GET') return reply(200, { state: this.workflowState });
    if (/^\/actions\/workflows\/[^/]+\/runs$/.test(rest) && method === 'GET') return reply(200, { workflow_runs: this.runs.slice(0, Number(u.searchParams.get('per_page') ?? 30)) });
    if (/^\/actions\/workflows\/[^/]+\/enable$/.test(rest) && method === 'PUT') {
      const denied = writeNeeds('actions'); if (denied) return denied;
      this.workflowState = 'active';
      return new Response(null, { status: 204 });
    }
    return reply(404, { message: `Fake GitHub has no ${method} ${rest}` });
  };

  lastMessage() { return this.commits.get(this.headSha).message; }
}
