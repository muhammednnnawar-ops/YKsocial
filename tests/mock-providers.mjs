// Preloaded into the test server: replaces calls to Google and Meta with canned answers.
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  if (url.host === 'oauth2.googleapis.com') return json({ access_token: 'google-token' });
  if (url.host === 'www.googleapis.com') {
    return json({ email: process.env.MOCK_GOOGLE_EMAIL, name: 'Google User', verified_email: process.env.MOCK_GOOGLE_VERIFIED !== 'false' });
  }
  if (url.host === 'graph.facebook.com') {
    if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'meta-token' });
    if (url.pathname.endsWith('/me/accounts')) return json({ data: [{ id: '1', name: 'Test Page', access_token: 'page-token' }] });
    if (url.pathname.endsWith('/me')) return json({ id: '777', name: 'Facebook User' });
    return json({ data: [] });
  }
  throw new Error(`Unexpected outbound request: ${url.host}`);
};
