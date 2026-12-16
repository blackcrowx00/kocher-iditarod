// A connection to the repository for organizer pages (Organizer tools and the
// Draft Room): reads a season's files from GitHub and saves changes as one
// commit, refusing any save that would add a validation error.
import { createGitHub } from './github.js';
import { loadSettings } from './settings.js';
import * as A from '../../lib/admin.js';
import { assembleSeason } from '../../lib/season.js';
import { validateSeason } from '../../lib/validate.js';

export const KEYS = ['config', 'roster', 'picks', 'standings', 'overrides', 'final'];
// A pick of a musher who withdrew is expected while the replacement is being
// made, so that error never blocks a save (the page lists it instead).
const NOT_BLOCKING = /needs a replacement pick/;

export class SaveBlocked extends Error {
  constructor(problems) {
    super('Not saved. Fix this first:');
    this.problems = problems;
  }
}

export function createSession({ settings = loadSettings() } = {}) {
  const s = {
    settings,
    gh: null,
    user: null,
    head: null,
    index: null, // { sha, value }
    year: null,
    files: {}, // key -> { sha, value }
    onLoad: null, // called after every load (e.g. to reset edits on the page)
  };

  s.val = (k) => s.files[k]?.value ?? null;
  s.values = () => Object.fromEntries(KEYS.map((k) => [k, s.val(k)]));
  s.season = (v = s.values()) => assembleSeason({ config: v.config, roster: v.roster ?? { mushers: [] }, picks: v.picks, final: v.final, live: v.standings, overrides: v.overrides });

  s.connect = async (next) => {
    if (!next?.token) throw new Error('Paste a GitHub token first.');
    const gh = createGitHub(next);
    const user = await gh.whoami();
    await gh.repoInfo();
    Object.assign(s, { gh, user });
    await s.load(null);
  };

  s.disconnect = () => Object.assign(s, { settings: null, gh: null, user: null, index: null, files: {} });

  s.load = async (year) => {
    s.head = await s.gh.head();
    const index = await s.gh.readJson('seasons/index.json', s.head);
    if (!index) throw new Error('seasons/index.json is missing from the repository.');
    s.index = index;
    const y = year && index.value.seasons.includes(year) ? year : index.value.current;
    const paths = A.seasonPaths(y);
    const got = await Promise.all(KEYS.map((k) => s.gh.readJson(paths[k], s.head)));
    s.year = y;
    s.files = Object.fromEntries(KEYS.map((k, i) => [k, got[i] ?? { sha: null, value: null }]));
    await s.onLoad?.();
  };

  // changes: { index?, config?, roster?, ... } new values (null deletes the file).
  // Returns false if there was nothing to save.
  s.save = async (label, changes, { year = s.year, fresh = false } = {}) => {
    const seasonKeys = Object.keys(changes).filter((k) => k !== 'index');
    if (seasonKeys.length) {
      const before = fresh ? [] : validateSeason(s.season()).errors;
      const next = { ...(fresh ? {} : s.values()), ...changes };
      const after = validateSeason(s.season(next)).errors;
      const blocking = after.filter((e) => !before.includes(e) && !NOT_BLOCKING.test(e));
      if (blocking.length) throw new SaveBlocked(blocking);
    }
    const paths = A.seasonPaths(year);
    const files = {};
    const expected = {};
    for (const [k, value] of Object.entries(changes)) {
      const old = k === 'index' ? s.index : (fresh ? null : s.files[k]);
      if (value == null && !old?.sha) continue; // deleting a file that isn't there
      files[paths[k]] = value == null ? null : A.toJson(value);
      expected[paths[k]] = old?.sha ?? null;
    }
    if (!Object.keys(files).length) return false;
    await s.gh.commit({ baseSha: s.head, files, expected, message: `Admin (${year}): ${label}` });
    await s.load(year);
    return true;
  };

  return s;
}
