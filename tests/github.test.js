import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGitHub } from '../app/admin/github.js';
import { FakeGitHub } from './helpers/fake-github.js';

const setup = (opts = {}) => {
  const fake = new FakeGitHub({ files: { 'seasons/index.json': '{"current":1999}\n', 'a.json': '"Røkke"\n' }, ...opts });
  const gh = createGitHub({ token: opts.useToken ?? 'good-token', owner: 'fam', repo: 'kocher-iditarod', fetchImpl: fake.fetch });
  return { fake, gh };
};

test('reads files at a commit, including accented text', async () => {
  const { gh } = setup();
  const head = await gh.head();
  assert.deepEqual((await gh.readJson('seasons/index.json', head)).value, { current: 1999 });
  assert.equal((await gh.readFile('a.json', head)).text, '"Røkke"\n');
  assert.equal(await gh.readFile('missing.json', head), null);
});

test('several files are saved, and one deleted, in a single commit', async () => {
  const { fake, gh } = setup();
  const head = await gh.head();
  const a = await gh.readFile('a.json', head);
  await gh.commit({ baseSha: head, message: 'Admin: test', files: { 'b.json': '1\n', 'c.json': '2\n', 'a.json': null }, expected: { 'b.json': null, 'c.json': null, 'a.json': a.sha } });
  assert.deepEqual(Object.keys(fake.files()).sort(), ['b.json', 'c.json', 'seasons/index.json']);
  assert.equal(fake.lastMessage(), 'Admin: test');
  assert.equal(fake.requests.filter((r) => r.method === 'PATCH').length, 1);
});

test('if someone else saved other files meanwhile, the save goes on top of theirs', async () => {
  const { fake, gh } = setup();
  const head = await gh.head();
  fake.push({ 'seasons/2027/standings.json': '{}\n' }, 'scraper');
  await gh.commit({ baseSha: head, message: 'Admin', files: { 'b.json': '1\n' }, expected: { 'b.json': null } });
  assert.ok(fake.files()['seasons/2027/standings.json'], 'the other change is kept');
  assert.equal(fake.files()['b.json'], '1\n');
});

test('if someone else changed the same file meanwhile, nothing is overwritten', async () => {
  const { fake, gh } = setup();
  const head = await gh.head();
  const a = await gh.readFile('a.json', head);
  fake.push({ 'a.json': '"theirs"\n' });
  await assert.rejects(gh.commit({ baseSha: head, message: 'Admin', files: { 'a.json': '"mine"\n' }, expected: { 'a.json': a.sha } }), (e) => e.kind === 'conflict');
  assert.equal(fake.files()['a.json'], '"theirs"\n');
});

test('a wrong or expired token gets a plain-language error', async () => {
  const { gh } = setup({ useToken: 'nope' });
  await assert.rejects(gh.whoami(), (e) => e.kind === 'auth' && /mistyped or expired/.test(e.message));
});

test('a token without write permission gets a plain-language error', async () => {
  const { gh } = setup({ scopes: [] });
  const head = await gh.head();
  await assert.rejects(gh.commit({ baseSha: head, message: 'x', files: { 'b.json': '1' }, expected: {} }), (e) => e.kind === 'permission' && /Contents read and write/.test(e.message));
  await assert.rejects(gh.runWorkflow('scrape-standings.yml'), (e) => e.kind === 'permission');
});

test('a wrong repository name gets a plain-language error', async () => {
  const fake = new FakeGitHub();
  const gh = createGitHub({ token: 'good-token', owner: 'fam', repo: 'nope', fetchImpl: fake.fetch });
  await assert.rejects(gh.head(), (e) => e.kind === 'missing' && /owner and repository/.test(e.message));
});

test('starting the scraper dispatches its workflow on the branch', async () => {
  const { fake, gh } = setup();
  await gh.runWorkflow('scrape-standings.yml');
  assert.deepEqual(fake.dispatches, [{ workflow: 'scrape-standings.yml', ref: 'main' }]);
});

test('no network gets a plain-language error', async () => {
  const gh = createGitHub({ token: 't', owner: 'o', repo: 'r', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(gh.head(), (e) => e.kind === 'network');
});

test('the scraper’s schedule state and last run can be read, and a disabled schedule turned back on', async () => {
  const { fake, gh } = setup();
  fake.workflowState = 'disabled_inactivity';
  assert.deepEqual(await gh.workflowStatus('scrape-standings.yml'), { state: 'disabled_inactivity', lastRun: null });
  await gh.enableWorkflow('scrape-standings.yml');
  await gh.runWorkflow('scrape-standings.yml');
  const after = await gh.workflowStatus('scrape-standings.yml');
  assert.equal(after.state, 'active');
  assert.equal(after.lastRun.status, 'queued');
});
