import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaylist, parseFeed, expandAgo } from '../src/youtube.js';

test('YouTube: vídeos de la página de la lista y del resumen RSS', () => {
  const video = (id, title, len) => ({ lockupViewModel: { contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', metadata: { lockupMetadataViewModel: { title: { content: title } } }, contentImage: { thumbnailViewModel: { overlays: [{ text: len }] } } } });
  const data = { contents: [video('Y6sNBajQZKE', 'Siciliana (4)', '52:05'), { x: [video('abcdefghijk', 'Otro', '1:02:03')] }, video('Y6sNBajQZKE', 'Repetido', '1:00')] };
  const html = '<script>var ytInitialData = ' + JSON.stringify(data).replace(/"text":"/g, '"text":"') + ';</script>';
  assert.deepEqual(parsePlaylist(html), [{ id: 'Y6sNBajQZKE', title: 'Siciliana (4)', length: '52:05' }, { id: 'abcdefghijk', title: 'Otro', length: '1:02:03' }]);
  assert.deepEqual(parsePlaylist('<html>sin datos</html>'), []);
  const xml = '<feed><title>CANAL</title><entry><yt:videoId>Y6sNBajQZKE</yt:videoId><title>Trucos &amp; trampas</title><published>2026-11-22T16:00:09+00:00</published></entry></feed>';
  assert.deepEqual(parseFeed(xml), [{ id: 'Y6sNBajQZKE', title: 'Trucos & trampas', published: '2026-11-22T16:00:09+00:00' }]);
});

test('YouTube: antigüedad abreviada en palabras', () => {
  assert.equal(expandAgo('hace 1 m'), 'hace 1 mes');
  assert.equal(expandAgo('hace 3 m'), 'hace 3 meses');
  assert.equal(expandAgo('hace 2 sem'), 'hace 2 semanas');
  assert.equal(expandAgo('hace 1 a'), 'hace 1 año');
  assert.equal(expandAgo('hace 5 d'), 'hace 5 días');
});

test('YouTube: visitas de cada vídeo', () => {
  const v = { lockupViewModel: { contentId: 'Y6sNBajQZKE', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', metadata: { lockupMetadataViewModel: { title: { content: 'Petrov' }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: '1,4 K' }, accessibilityLabel: '1,4 mil visualizaciones' }, { text: { content: 'hace 1 d' } }] }] } } } } } };
  const html = '<script>var ytInitialData = ' + JSON.stringify({ contents: [v] }) + ';</script>';
  assert.deepEqual(parsePlaylist(html), [{ id: 'Y6sNBajQZKE', title: 'Petrov', length: '', ago: 'hace 1 día', viewsText: '1,4 mil visualizaciones' }]);
  const xml = '<feed><entry><yt:videoId>Y6sNBajQZKE</yt:videoId><title>Petrov</title><published>2026-12-16T16:00:00+00:00</published><media:group><media:community><media:statistics views="1427"/></media:community></media:group></entry></feed>';
  assert.equal(parseFeed(xml)[0].views, 1427);
});
