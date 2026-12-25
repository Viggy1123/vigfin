// Answers the first-run questions of a fresh Jellyfin and adds the test library: setup-jellyfin.mjs <address> <media folder>
const [base, media] = process.argv.slice(2);
const auth = (token) => `MediaBrowser Client="test", Device="test", DeviceId="test", Version="1"${token ? `, Token="${token}"` : ''}`;
let token;
async function call(path, method = 'GET', body) {
  const r = await fetch(base + path, { method, headers: { Authorization: auth(token), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : undefined;
}
async function until(what, test, seconds = 120) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    const r = await test().catch(() => undefined);
    if (r) return r;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  throw new Error(`Gave up waiting for ${what}`);
}
await until('Jellyfin', () => call('/Startup/User'));
await call('/Startup/Configuration', 'POST', { UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en' });
await call('/Startup/User', 'POST', { Name: 'ann', Password: 'pw' });
await call('/Startup/Complete', 'POST');
token = (await call('/Users/AuthenticateByName', 'POST', { Username: 'ann', Pw: 'pw' })).AccessToken;
for (const [name, type, folder] of [['Movies', 'movies', 'movies'], ['Shows', 'tvshows', 'shows']]) {
  const options = { PathInfos: [{ Path: `${media}/${folder}` }], EnableInternetProviders: false, TypeOptions: ['Movie', 'Series', 'Season', 'Episode'].map((Type) => ({ Type, MetadataFetchers: [], ImageFetchers: ['Screen Grabber'] })) };
  await call(`/Library/VirtualFolders?name=${name}&collectionType=${type}&refreshLibrary=false`, 'POST', { LibraryOptions: options });
}
// the films are shorter than what the server keeps a spot for
const config = await call('/System/Configuration');
await call('/System/Configuration', 'POST', { ...config, MinResumeDurationSeconds: 60 });
let scanned = 0;
const all = await until('the library', async () => {
  // one scan for both, and again if the server dropped it
  if (Date.now() - scanned > 30000) {
    scanned = Date.now();
    await call('/Library/Refresh', 'POST');
  }
  const r = await call('/Items?recursive=true&includeItemTypes=Movie,Episode&fields=MediaSources');
  return r.Items.length === 6 && r.Items.every((i) => i.MediaSources?.[0]?.MediaStreams?.length) && r;
});
console.log(all.Items.map((i) => `${i.Id} ${i.Name}`).join('\n'));
