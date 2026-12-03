// Cartel PNG generado en el navegador; la vista previa y el portapapeles usan la misma imagen.
const FONT = '"Segoe UI", Arial, sans-serif';
const COLORS = { text: '#edf3fc', muted: '#aebed4', gold: '#f2c568', line: '#2d4463' };
let dialog, image, copy, status, download, link, activeBlob, activeUrl, generation = 0;

function rounded(ctx, x, y, width, height, radius, fill, stroke) {
  ctx.beginPath(); ctx.roundRect(x, y, width, height, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
}
function text(ctx, value, x, y, size, color = COLORS.text, weight = 400) {
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color;
  ctx.textBaseline = 'top'; ctx.fillText(String(value), x, y);
}
// Los nombres largos también se parten sin recortar datos del cartel.
function wrap(ctx, value, width, size, weight = 400) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const lines = []; let line = '';
  for (const word of String(value).split(/\s+/)) {
    if (line && ctx.measureText(`${line} ${word}`).width > width) { lines.push(line); line = ''; }
    for (const char of word) {
      if (ctx.measureText(line + char).width > width && line) { lines.push(line); line = ''; }
      line += char;
    }
    line += ' ';
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}
function logoImage() {
  return new Promise(resolve => {
    const logo = new Image();
    const timer = setTimeout(() => resolve(null), 3000);
    logo.onload = () => { clearTimeout(timer); resolve(logo); };
    logo.onerror = () => { clearTimeout(timer); resolve(null); };
    logo.src = new URL('../assets/logo.svg', import.meta.url).href;
  });
}
async function poster(info) {
  const width = 1080, pad = 64, inner = width - pad * 2, gap = 18, cellWidth = (inner - gap) / 2;
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  const nameLines = wrap(ctx, info.title, inner, 32, 600);
  const dateY = 382 + nameLines.length * 42;
  const dateLines = wrap(ctx, info.date, inner - 56, 35, 600);
  const dateHeight = 100 + dateLines.length * 43;
  let gridY = dateY + dateHeight + 24;
  const cells = info.fields.map(field => ({ ...field, lines: wrap(ctx, field.value, cellWidth - 44, 28, 600) }));
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) {
    const row = cells.slice(i, i + 2), height = Math.max(126, 74 + Math.max(...row.map(cell => cell.lines.length)) * 36);
    rows.push({ cells: row, y: gridY, height }); gridY += height + gap;
  }
  const urlLines = wrap(ctx, info.url, inner, 23);
  const footerY = gridY + 16, height = footerY + 150 + urlLines.length * 30;
  canvas.width = width; canvas.height = height;
  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#1c3453'); background.addColorStop(.55, '#10213a'); background.addColorStop(1, '#091322');
  ctx.fillStyle = background; ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(950, 210, 0, 950, 210, 580);
  glow.addColorStop(0, '#e8b44e20'); glow.addColorStop(1, '#e8b44e00');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height);
  ctx.save(); ctx.globalAlpha = .035; ctx.fillStyle = '#d7e5ff';
  for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) if ((row + col) % 2 === 0) ctx.fillRect(710 + col * 60, row * 60, 60, 60);
  ctx.restore();
  rounded(ctx, 22, 22, width - 44, height - 44, 28, null, '#b78c4240');
  const logo = await logoImage();
  if (logo) ctx.drawImage(logo, pad, 54, 280, 76);
  else { text(ctx, 'Apejupo', pad, 56, 46, COLORS.text, 700); text(ctx, 'CHESS CLUB', pad, 110, 20, COLORS.gold, 600); }
  ctx.font = `600 19px ${FONT}`;
  const badgeWidth = ctx.measureText(info.status).width + 32;
  rounded(ctx, width - pad - badgeWidth, 74, badgeWidth, 38, 19, '#f2c56816', '#f2c56855');
  text(ctx, info.status, width - pad - badgeWidth + 16, 83, 19, COLORS.gold, 600);
  text(ctx, 'Torneo semanal', pad, 180, 74, COLORS.text, 700);
  text(ctx, 'Apejupo', pad, 267, 80, COLORS.gold, 700);
  ctx.save(); ctx.translate(884, 220); ctx.scale(4.5, 4.5);
  ctx.strokeStyle = COLORS.gold; ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4'));
  ctx.restore();
  nameLines.forEach((line, i) => text(ctx, line, pad, 370 + i * 42, 32, COLORS.text, 600));
  rounded(ctx, pad, dateY, inner, dateHeight, 18, '#e9b95510', '#e9b95560');
  text(ctx, info.weekday, pad + 28, dateY + 22, 23, COLORS.gold, 700);
  dateLines.forEach((line, i) => text(ctx, line, pad + 28, dateY + 57 + i * 43, 35, COLORS.text, 600));
  text(ctx, info.timezone, pad + 28, dateY + dateHeight - 33, 20, COLORS.muted);
  for (const row of rows) row.cells.forEach((cell, col) => {
    const x = pad + col * (cellWidth + gap);
    rounded(ctx, x, row.y, cellWidth, row.height, 15, '#142940', COLORS.line);
    text(ctx, cell.label.toLocaleUpperCase('es'), x + 22, row.y + 20, 20, COLORS.muted, 600);
    cell.lines.forEach((line, i) => text(ctx, line, x + 22, row.y + 56 + i * 36, 28, COLORS.text, 600));
  });
  ctx.fillStyle = '#e9b95566'; ctx.fillRect(pad, footerY, inner, 2);
  text(ctx, 'AJEDREZ ENTRE NOSOTROS', pad, footerY + 26, 21, COLORS.gold, 600);
  text(ctx, 'Inscríbete en apejupo.com', pad, footerY + 62, 33, COLORS.text, 700);
  urlLines.forEach((line, i) => text(ctx, line, pad, footerY + 111 + i * 30, 23, COLORS.muted));
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('No se pudo crear la imagen.')), 'image/png'));
}
function release() {
  if (activeUrl) URL.revokeObjectURL(activeUrl);
  activeUrl = null; activeBlob = null; image.removeAttribute('src');
}
function ensureDialog() {
  if (dialog) return;
  dialog = document.createElement('dialog'); dialog.id = 'to-share-dialog'; dialog.className = 'to-dialog to-share-dialog';
  dialog.setAttribute('aria-labelledby', 'to-share-title');
  dialog.innerHTML = '<div class="to-section-head"><h2 id="to-share-title">Compartir torneo</h2><button class="btn-ghost" type="button" aria-label="Cerrar">×</button></div><div class="to-share-preview"><img id="to-share-image" hidden></div><a id="to-share-link" class="to-share-link" target="_blank" rel="noopener"></a><p id="to-share-status" role="status" aria-live="polite"></p><div class="to-actions"><a id="to-share-download" class="btn-ghost" download="torneo-semanal-apejupo.png" hidden>Descargar imagen</a><button id="to-share-copy" class="btn" type="button" disabled>Copiar</button></div>';
  document.body.append(dialog);
  image = dialog.querySelector('#to-share-image'); copy = dialog.querySelector('#to-share-copy');
  status = dialog.querySelector('#to-share-status'); download = dialog.querySelector('#to-share-download'); link = dialog.querySelector('#to-share-link');
  dialog.querySelector('[aria-label="Cerrar"]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { generation++; release(); });
  copy.addEventListener('click', async () => {
    if (!activeBlob) return;
    const version = generation; copy.disabled = true;
    try {
      if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error('Portapapeles no disponible');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': activeBlob })]);
      if (version !== generation) return;
      status.textContent = 'Imagen copiada. Ya puedes pegarla en WhatsApp.'; copy.textContent = 'Copiado';
    } catch {
      if (version !== generation) return;
      status.textContent = 'No se pudo copiar la imagen. Puedes descargarla y adjuntarla en WhatsApp.';
      download.hidden = false;
    } finally { if (version === generation) copy.disabled = false; }
  });
}
export async function openTournamentShare(info) {
  ensureDialog(); const version = ++generation;
  release(); image.hidden = true; copy.disabled = true; copy.textContent = 'Copiar'; download.hidden = true;
  status.textContent = 'Creando imagen…'; dialog.setAttribute('aria-busy', 'true');
  link.href = info.url; link.textContent = info.url;
  if (!dialog.open) dialog.showModal();
  try {
    const blob = await poster(info);
    if (version !== generation) return;
    activeBlob = blob; activeUrl = URL.createObjectURL(blob);
    image.alt = `Torneo semanal Apejupo. ${info.title}. ${info.weekday}. ${info.date}. ${info.fields.map(f => `${f.label}: ${f.value}`).join('. ')}.`;
    image.src = activeUrl; download.href = activeUrl; await image.decode();
    if (version !== generation) return;
    image.hidden = false; copy.disabled = false;
    status.textContent = 'Pulsa Copiar y pega la imagen en WhatsApp.';
  } catch {
    if (version === generation) status.textContent = 'No se pudo crear la imagen. Cierra esta ventana y vuelve a intentarlo.';
  } finally { if (version === generation) dialog.removeAttribute('aria-busy'); }
}
