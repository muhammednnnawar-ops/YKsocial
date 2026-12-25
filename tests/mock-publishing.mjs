// Preloaded into the test server: fakes the platforms and records every request in MOCK_LOG.
// Words inside the caption choose the behaviour (FB_FAIL, TOKEN_DEAD, LOST_REPLY, SLOW, COMMENT_FAIL, AI_FAIL, AI_DOWN).
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import https from 'node:https';

const log = (entry) => fs.appendFileSync(process.env.MOCK_LOG, `${JSON.stringify(entry)}\n`);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const page = (n) => ({ id: `p${n}`, name: `Page ${n}`, access_token: `page-token-${n}`, instagram_business_account: { id: `i${n}`, username: `ig${n}` } });
const polls = {};
let linked = 0;

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method || 'GET';
  const rawBody =
    init.body instanceof URLSearchParams
      ? init.body.toString()
      : typeof init.body === 'string'
        ? init.body
        : '';
  let body = {};
  if (rawBody.trim().startsWith('{')) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      body = {};
    }
  } else if (rawBody) {
    body = Object.fromEntries(new URLSearchParams(rawBody));
  }
  const auth = new Headers(init.headers).get('authorization') || '';
  log({ host: url.host, path: url.pathname, method, body, auth });

  if (url.host === 'generativelanguage.googleapis.com') {
    const prompt = JSON.parse(init.body).contents[0].parts[0].text;
    if (prompt.includes('AI_DOWN')) throw new TypeError('fetch failed');
    if (prompt.includes('AI_FAIL')) return json({ error: {} }, 500);
    const text = JSON.stringify({ title: 'AI title', content: prompt, firstComment: '', hashtags: ['#ai'], suggestions: ['a', 'b', 'c'] });
    return json({ candidates: [{ content: { parts: [{ text }] } }] });
  }

  if (url.host === 'graph.facebook.com') {
    const parts = url.pathname.split('/').slice(2);
    if (parts[0] === 'oauth') return json({ access_token: 'meta-user-token' });
    if (parts.join('/') === 'me/accounts') return json({ data: linked++ ? [page(3)] : [page(1), page(2)] });
    if (parts[0] === 'me') return json({ data: [] });
    const [id, action] = parts;
    const text = body.message || body.caption || body.description || '';
    if (method === 'GET' && action === 'insights') {
      // Page 2 stands for an account without the insights permission
      if (id.startsWith('p2')) return json({ error: { code: 200, message: 'Missing permission' } }, 400);
      const names = url.searchParams.get('metric').split(',');
      return json({ data: names.map((name) => ({ name, values: [{ value: { post_media_view: 100, post_clicks: 4, views: 60, shares: 3 }[name] }] })) });
    }
    const fields = url.searchParams.get('fields') || '';
    if (method === 'GET' && fields === 'followers_count') return json({ followers_count: 77 });
    if (method === 'GET' && fields.includes('like_count')) return json({ like_count: 6, comments_count: 1 });
    if (method === 'GET' && fields.includes('comments')) {
      return json({ reactions: { summary: { total_count: 5 } }, comments: { summary: { total_count: 2 } }, shares: { count: 1 } });
    }
    if (method === 'GET') {
      polls[id] = (polls[id] || 0) + 1;
      return json({ status_code: polls[id] > 1 ? 'FINISHED' : 'IN_PROGRESS' });
    }
    if (text.includes('SLOW')) await new Promise((r) => setTimeout(r, 700));
    if (text.includes('FB_FAIL') && id === 'p2') return json({ error: { code: 100, message: 'Rejected by test' } }, 400);
    if (text.includes('TOKEN_DEAD')) return json({ error: { code: 190, message: 'Expired' } }, 400);
    if (text.includes('LOST_REPLY')) throw new TypeError('socket closed');
    if (text.includes('COMMENT_FAIL') && action === 'comments') return json({ error: { code: 1, message: 'No comment' } }, 400);
    return json({ id: `${id}_${action}` });
  }
  if (/token/i.test(url.pathname)) {
    if (body.grant_type === 'refresh_token') {
      return body.refresh_token === 'good' ? json({ access_token: 'renewed', expires_in: 7200 }) : json({ error: 'invalid_grant' }, 400);
    }
    if (url.host === 'api.twitter.com' && !body.code_verifier) return json({ error: 'missing code_verifier' }, 400);
    return json({ access_token: 'user-token', refresh_token: url.host === 'open.tiktokapis.com' ? 'revoked' : 'good', expires_in: 7200 });
  }
  if (url.host === 'api.twitter.com') {
    if (method === 'POST' && url.pathname.startsWith('/2/tweets')) return json({ data: { id: 'tweet_1' } });
    return json({ data: { id: '9', name: 'X Name', username: 'xname', public_metrics: { followers_count: 5 } } });
  }
  if (url.host === 'api.linkedin.com') {
    if (method === 'POST' && url.pathname.startsWith('/v2/ugcPosts')) return json({ id: 'urn:li:share:1' });
    return json({ sub: '9', name: 'Linked Name' });
  }
  if (url.host === 'open.tiktokapis.com') {
    if (method === 'POST' && url.pathname.includes('/publish/video/init')) {
      return json({ data: { publish_id: 'tt_pub_1' }, error: { code: 'ok' } });
    }
    return json({ data: { user: { open_id: '9', display_name: 'Tik Name' } } });
  }
  if (url.host === 'www.googleapis.com') {
    if (url.pathname.includes('/upload/youtube/v3/videos')) return json({ id: 'yt_vid_1' });
    if (url.pathname.includes('/youtube/v3/channels')) {
      return json({ items: [{ id: 'yt_ch_1', snippet: { title: 'YT Channel', customUrl: '@ytch' }, statistics: { subscriberCount: '120' } }] });
    }
  }
  if (url.host === 'adsapi.snapchat.com') return json({ me: { id: '9', display_name: 'Snap Name' } });
  throw new Error(`Unexpected outbound request: ${url.host}`);
};

https.request = (url, _options, onResponse) => {
  const request = new EventEmitter();
  request.end = (body) => {
    log({ host: url.host, path: url.pathname, method: 'WEBHOOK', body: JSON.parse(body) });
    setImmediate(() => onResponse({ statusCode: url.pathname === '/down' ? 500 : 200, resume() {} }));
  };
  return request;
};
