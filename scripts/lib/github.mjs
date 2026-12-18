const UA = { 'User-Agent': 'github-squares-readme' };
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

async function getJSON(url, token, init = {}) {
  const headers = { ...UA, Accept: 'application/vnd.github+json', ...(init.headers || {}) };
  if (token) headers.Authorization = `bearer ${token}`;
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) throw new Error(`${url} → ${res.status} ${await res.text().then(t => t.slice(0, 200))}`);
  return res.json();
}

async function graphql(token, query, variables) {
  const out = await getJSON('https://api.github.com/graphql', token, {
    method: 'POST',
    body: JSON.stringify({ query, variables }),
    headers: { 'Content-Type': 'application/json' },
  });
  if (out.errors) throw new Error(out.errors.map(e => e.message).join('; '));
  return out.data;
}

const MAIN_QUERY = `
query($login: String!) {
  user(login: $login) {
    name login avatarUrl createdAt
    followers { totalCount }
    following { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: {field: PUSHED_AT, direction: DESC}) {
      totalCount
      nodes {
        name stargazerCount
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } }
      }
    }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

const YEAR_QUERY = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { contributionsCollection(from: $from, to: $to) { totalCommitContributions } }
}`;

const skip = (login, exclude) => name =>
  name.toLowerCase() === login.toLowerCase() || exclude.map(e => e.toLowerCase()).includes(name.toLowerCase());

async function viaGraphQL(login, token, exclude) {
  const { user } = await graphql(token, MAIN_QUERY, { login });
  if (!user) throw new Error(`user ${login} not found`);
  const langs = {};
  let stars = 0;
  for (const r of user.repositories.nodes) {
    stars += r.stargazerCount;
    if (skip(login, exclude)(r.name)) continue;
    for (const e of r.languages.edges) {
      langs[e.node.name] = (langs[e.node.name] || 0) + e.size;
    }
  }
  let commits = 0;
  const first = new Date(user.createdAt).getUTCFullYear();
  const now = new Date();
  for (let y = first; y <= now.getUTCFullYear(); y++) {
    const from = new Date(Date.UTC(y, 0, 1)).toISOString();
    const to = new Date(Math.min(Date.UTC(y + 1, 0, 1) - 1000, now.getTime())).toISOString();
    const d = await graphql(token, YEAR_QUERY, { login, from, to });
    commits += d.user.contributionsCollection.totalCommitContributions;
  }
  const cal = user.contributionsCollection.contributionCalendar;
  return {
    login: user.login,
    name: user.name,
    avatarUrl: user.avatarUrl,
    followers: user.followers.totalCount,
    following: user.following.totalCount,
    prs: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    repos: user.repositories.totalCount,
    stars,
    commits,
    languages: langs,
    calendar: {
      total: cal.totalContributions,
      days: cal.weeks.flatMap(w => w.contributionDays).map(d => ({
        date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0,
      })),
    },
  };
}

async function scrapeCalendar(login) {
  const res = await fetch(`https://github.com/users/${login}/contributions`, { headers: UA });
  if (!res.ok) throw new Error(`contributions page → ${res.status}`);
  const html = await res.text();
  const cells = [...html.matchAll(/data-date="([0-9-]+)"\s+id="(contribution-day-component-[0-9-]+)"[^>]*data-level="(\d)"/g)];
  const tips = Object.fromEntries(
    [...html.matchAll(/<tool-tip[^>]*for="(contribution-day-component-[0-9-]+)"[^>]*>([^<]*)<\/tool-tip>/g)].map(m => [m[1], m[2]]),
  );
  const days = cells.map(([, date, id, level]) => {
    const m = /^(\d[\d,]*) contribution/.exec(tips[id] || '');
    return { date, count: m ? Number(m[1].replace(/,/g, '')) : 0, level: Number(level) };
  }).sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) throw new Error('could not read contribution calendar');
  return { total: days.reduce((s, d) => s + d.count, 0), days };
}

async function viaREST(login, token, exclude) {
  const user = await getJSON(`https://api.github.com/users/${login}`, token);
  const repos = (await getJSON(`https://api.github.com/users/${login}/repos?per_page=100&type=owner`, token))
    .filter(r => !r.fork);
  const langs = {};
  for (const r of repos.filter(r => !skip(login, exclude)(r.name)).slice(0, 30)) {
    try {
      const l = await getJSON(r.languages_url, token);
      for (const [k, v] of Object.entries(l)) langs[k] = (langs[k] || 0) + v;
    } catch {}
  }
  const count = async q => (await getJSON(`https://api.github.com/search/issues?q=${encodeURIComponent(q)}&per_page=1`, token)).total_count;
  const prs = await count(`author:${login} type:pr`);
  const issues = await count(`author:${login} type:issue`);
  const commits = (await getJSON(`https://api.github.com/search/commits?q=${encodeURIComponent(`author:${login}`)}&per_page=1`, token)).total_count;
  return {
    login: user.login,
    name: user.name,
    avatarUrl: user.avatar_url,
    followers: user.followers,
    following: user.following,
    prs,
    issues,
    repos: user.public_repos,
    stars: repos.reduce((s, r) => s + r.stargazers_count, 0),
    commits,
    languages: langs,
    calendar: await scrapeCalendar(login),
  };
}

export async function fetchStats(login, token, exclude = []) {
  if (token) {
    try {
      const data = await viaGraphQL(login, token, exclude);
      try {
        const s = await getJSON(`https://api.github.com/search/commits?q=${encodeURIComponent(`author:${login}`)}&per_page=1`, token);
        data.commits = Math.max(data.commits, s.total_count);
      } catch {}
      return data;
    } catch (e) {
      console.warn(`GraphQL failed (${e.message}); falling back to REST`);
    }
  }
  return viaREST(login, token, exclude);
}

export function streaks(days) {
  const today = new Date().toISOString().slice(0, 10);
  const list = days.filter(d => d.date <= today);
  let longest = { len: 0, from: null, to: null };
  let run = { len: 0, from: null, to: null };
  for (const d of list) {
    if (d.count > 0) {
      run = run.len ? { ...run, len: run.len + 1, to: d.date } : { len: 1, from: d.date, to: d.date };
      if (run.len > longest.len) longest = { ...run };
    } else run = { len: 0, from: null, to: null };
  }
  let current = { len: 0, from: null, to: null };
  let i = list.length - 1;
  if (i >= 0 && list[i].count === 0) i--;
  while (i >= 0 && list[i].count > 0) {
    current = { len: current.len + 1, from: list[i].date, to: current.to || list[i].date };
    i--;
  }
  return { current, longest };
}
