import { currentUser } from './cuenta.js?v=20261122-conexion1';

const $ = id => document.getElementById(id);
const API = (window.APEJUPO_TORNEOS_API || '').replace(/\/$/, '');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const low = value => String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
let players = [], filter = 'all', loading = false, stale = true, loaded = false;

function render() {
  const query = low($('us-search').value.trim()), me = low(currentUser()?.nick);
  const online = players.filter(p => p.online).length;
  $('us-total').textContent = loaded ? players.length : '—';
  $('us-connected').textContent = loaded && !stale ? online : '—';
  const visible = players.filter(p => (!query || low(p.nick).includes(query)) && (filter === 'all' || filter === 'online' && p.online || filter === 'offline' && !p.online))
    .sort((a,b) => Number(b.online) - Number(a.online) || a.nick.localeCompare(b.nick, 'es', {sensitivity:'base'}));
  $('us-list').innerHTML = visible.map(p => {
    const status = stale ? 'Sin actualizar' : p.online ? 'En línea' : 'Desconectado';
    const state = stale ? 'unknown' : p.online ? 'online' : 'offline';
    const initials = [...p.nick].slice(0,2).join('').toLocaleUpperCase('es');
    const photo = p.photo ? `<img src="${esc(API + '/api/cuentas/foto/' + p.photo)}" alt="" width="44" height="44" loading="lazy" decoding="async">` : '';
    return `<li class="us-user ${state}"><span class="us-avatar" aria-hidden="true"><span>${esc(initials)}</span>${photo}</span><div class="us-person"><strong translate="no">${esc(p.nick)}</strong>${low(p.nick) === me ? '<small>(tú)</small>' : ''}<span class="us-presence"><i class="us-dot ${state}" aria-hidden="true"></i>${status}</span></div></li>`;
  }).join('') || `<li class="us-empty">${!loaded ? loading ? 'Buscando usuarios…' : 'No se pudo cargar la lista. Pulsa Actualizar para volver a intentarlo.' : query || filter !== 'all' ? 'No hay usuarios que coincidan con el filtro.' : 'Todavía no hay usuarios registrados.'}</li>`;
  for (const button of document.querySelectorAll('[data-user-filter]')) button.setAttribute('aria-pressed', String(button.dataset.userFilter === filter));
}
async function refresh() {
  if (loading) return;
  loading = true; $('us-refresh').disabled = true; $('us-list').setAttribute('aria-busy','true');
  if (!loaded) render();
  try {
    if (!API) throw new Error('Servicio no disponible.');
    const response = await fetch(API + '/api/retos/jugadores', {cache:'no-store',signal:AbortSignal.timeout(window.APEJUPO_TORNEOS_TIMEOUT || 15000)});
    if (!response.ok) throw new Error('No se pudo consultar la lista.');
    const data = await response.json();
    if (!Array.isArray(data.players)) throw new Error('Lista no válida.');
    players = [...new Map(data.players.filter(p => typeof p.nick === 'string').map(p => [low(p.nick),{nick:p.nick,online:p.online === true,photo:/^[a-f0-9]{24}\?v=\d+$/.test(p.photo) ? p.photo : null}])).values()];
    loaded = true; stale = false;
    $('us-status').textContent = 'El estado de conexión se actualiza automáticamente.';
    $('us-status').classList.remove('error');
  } catch {
    stale = true;
    $('us-status').textContent = 'No se puede actualizar la conexión. Pulsa Actualizar para volver a intentarlo.';
    $('us-status').classList.add('error');
  } finally {
    loading = false; $('us-refresh').disabled = false; $('us-list').setAttribute('aria-busy','false'); render();
  }
}
$('us-search').addEventListener('input',render);
$('us-list').addEventListener('error',event=>{if(event.target.matches('.us-avatar img'))event.target.remove();},true);
$('us-refresh').addEventListener('click',refresh);
for (const button of document.querySelectorAll('[data-user-filter]')) button.addEventListener('click',()=>{filter = button.dataset.userFilter; render();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
addEventListener('online',refresh);
addEventListener('apejupo:cuenta',refresh);
addEventListener('apejupo:retos',({detail})=>{if(['hola','desconectado'].includes(detail.type))refresh();});
setInterval(()=>{if(!document.hidden)refresh();},15000);
refresh();
