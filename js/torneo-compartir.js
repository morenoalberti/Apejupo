// Cartel PNG generado en el navegador; la vista previa y el portapapeles usan la misma imagen.
const FONT = '"Segoe UI", Arial, sans-serif';
const COLORS = { text: '#edf3fc', muted: '#aebed4', gold: '#f2c568', line: '#2d4463' };
let dialog, image, copy, status, download, activeBlob, activeUrl, copyingGeneration = null, generation = 0;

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
function gold(ctx, x, y, height) {
  const fill = ctx.createLinearGradient(x, y, x + height * .35, y + height);
  fill.addColorStop(0, '#fff0bd'); fill.addColorStop(.28, '#eab95d');
  fill.addColorStop(.52, '#fff1be'); fill.addColorStop(.73, '#cb913b'); fill.addColorStop(1, '#f4cf80');
  return fill;
}
function icon(ctx, kind, x, y, size, color = COLORS.gold) {
  const paths = {
    online: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18',
    system: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l4 2',
    people: 'M4 21v-3a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v3M10 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M17 4a3 3 0 0 1 0 6M19 14a4 4 0 0 1 3 4v3',
    trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4'
  };
  ctx.save(); ctx.translate(x, y); ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.stroke(new Path2D(paths[kind] || paths.trophy)); ctx.restore();
}
function chessArt(ctx) {
  ctx.save();
  const glow = ctx.createRadialGradient(840, 330, 15, 840, 330, 240);
  glow.addColorStop(0, '#f0bc5b38'); glow.addColorStop(1, '#efbc5a00');
  ctx.fillStyle = glow; ctx.fillRect(590, 150, 450, 390);
  ctx.strokeStyle = '#e4b45c28'; ctx.lineWidth = 1;
  for (const radius of [140, 153, 182]) { ctx.beginPath(); ctx.arc(838, 322, radius, -.9, 3.8); ctx.stroke(); }
  // Tablero en perspectiva, con canto y sombras proyectadas por las piezas.
  const origin = { x: 822, y: 334 }, dx = 36, dy = 17;
  ctx.fillStyle = '#020b16a0'; ctx.beginPath(); ctx.ellipse(824, 470, 211, 37, 0, 0, Math.PI * 2); ctx.fill();
  for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) {
    const x = origin.x + (col - row) * dx, y = origin.y + (col + row) * dy;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.lineTo(x, y + dy * 2); ctx.lineTo(x - dx, y + dy); ctx.closePath();
    ctx.fillStyle = (row + col) % 2 ? '#0d2038' : '#9d844e'; ctx.fill();
    ctx.strokeStyle = '#edce8f22'; ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(642, 419); ctx.lineTo(822, 504); ctx.lineTo(1002, 419); ctx.lineTo(1002, 431); ctx.lineTo(822, 517); ctx.lineTo(642, 431); ctx.closePath();
  ctx.fillStyle = '#8c632f'; ctx.fill(); ctx.strokeStyle = '#efc77a88'; ctx.stroke();
  // Piezas vectoriales: mantienen el detalle al copiar la imagen a tamaño completo.
  function piece(path, x, y, scale, light = false) {
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.shadowColor = '#000b'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;
    ctx.fillStyle = light ? '#e5e9f1' : gold(ctx, 0, 0, 100);
    ctx.strokeStyle = light ? '#94a9c5' : '#ffde97'; ctx.lineWidth = .7;
    const shape = new Path2D(path); ctx.fill(shape); ctx.stroke(shape); ctx.restore();
  }
  piece('M20 88h60v9H20zM26 78h48l6 8H20zM34 70l5-38H28V17h12v10h9V17h11v10h10V17h11v15H69l5 38z', 905, 283, 1.5, true);
  piece('M17 90h68v9H17zM23 80h56l6 8H17zM30 78c-3-20 1-32 19-45L31 43l-12-9L40 9l8-5 4 10 18-3c16 13 16 32 9 48l-8 19z', 740, 202, 2.45);
  ctx.save(); ctx.translate(740, 202); ctx.scale(2.45, 2.45); ctx.strokeStyle = '#885526'; ctx.lineWidth = 1.1;
  ctx.stroke(new Path2D('M47 24l8-4M36 35l8-2M59 40c-14 11-15 24-13 34M73 24c8 15 6 29 1 38M27 86h46'));
  ctx.fillStyle = '#3e301e'; ctx.beginPath(); ctx.arc(49, 25, 1.4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  piece('M21 88h58v9H21zM27 78h46l6 8H21zM36 76l8-29c-15-9-10-28 6-28s21 19 6 28l8 29z', 647, 355, 1.2);
  for (const [x, y] of [[704, 241], [977, 235], [995, 345]]) {
    ctx.strokeStyle = '#f6d990b0'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y); ctx.moveTo(x, y - 6); ctx.lineTo(x, y + 6); ctx.stroke();
  }
  ctx.restore();
}
async function poster(info) {
  const width = 1080, pad = 64, inner = width - pad * 2, gap = 18, cellWidth = (inner - gap) / 2;
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false });
  const nameLines = wrap(ctx, info.title, inner - 28, 32, 600);
  const dateY = 562 + nameLines.length * 42, dateHeight = 218;
  let gridY = dateY + dateHeight + 68;
  const cells = info.fields.map(field => ({ ...field, lines: wrap(ctx, field.value, cellWidth - 44, 28, 600) }));
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) {
    const row = cells.slice(i, i + 2), height = Math.max(126, 74 + Math.max(...row.map(cell => cell.lines.length)) * 36);
    if (i === 4) gridY += 46;
    rows.push({ cells: row, y: gridY, height, index: i }); gridY += height + gap;
  }
  const footerY = gridY + 14, height = footerY + 225;
  canvas.width = width; canvas.height = height;
  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#172e4b'); background.addColorStop(.4, '#10223a'); background.addColorStop(1, '#07111f');
  ctx.fillStyle = background; ctx.fillRect(0, 0, width, height);
  ctx.save(); ctx.globalAlpha = .025; ctx.strokeStyle = '#dce9ff';
  for (let y = 24; y < height; y += 14) { ctx.beginPath(); ctx.moveTo(24, y); ctx.lineTo(width - 24, y); ctx.stroke(); }
  ctx.restore();
  rounded(ctx, 22, 22, width - 44, height - 44, 16, null, '#d6ac6266');
  rounded(ctx, 31, 31, width - 62, height - 62, 10, null, '#d6ac6222');
  for (const [x, y, rotation] of [[40, 40, 0], [1040, 40, Math.PI / 2], [1040, height - 40, Math.PI], [40, height - 40, -Math.PI / 2]]) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rotation); ctx.strokeStyle = '#edc77a'; ctx.lineWidth = 2;
    ctx.stroke(new Path2D('M0 50V0h50M8 32V8h24M0 0l11 11')); ctx.restore();
  }
  const logo = await logoImage();
  if (logo) ctx.drawImage(logo, pad, 60, 280, 76);
  else { text(ctx, 'Apejupo', pad, 56, 46, COLORS.text, 700); text(ctx, 'CHESS CLUB', pad, 110, 20, COLORS.gold, 600); }
  ctx.font = `600 19px ${FONT}`;
  const badgeWidth = ctx.measureText(info.status).width + 76;
  rounded(ctx, width - pad - badgeWidth, 76, badgeWidth, 44, 8, '#dba85016', '#e6bf7355');
  icon(ctx, 'trophy', width - pad - badgeWidth + 16, 86, 24);
  text(ctx, info.status, width - pad - badgeWidth + 51, 88, 19, COLORS.gold, 600);
  const rule = ctx.createLinearGradient(pad, 0, width - pad, 0);
  rule.addColorStop(0, '#e9c074aa'); rule.addColorStop(1, '#e9c07410'); ctx.fillStyle = rule; ctx.fillRect(pad, 165, inner, 1);
  chessArt(ctx);
  text(ctx, 'AJEDREZ ENTRE NOSOTROS', pad, 207, 20, COLORS.gold, 600);
  text(ctx, 'Torneo semanal', pad, 257, 62, COLORS.text, 700);
  ctx.save(); ctx.font = 'italic 700 118px Georgia, serif'; ctx.textBaseline = 'top';
  ctx.shadowColor = '#0006'; ctx.shadowOffsetY = 6; ctx.shadowBlur = 18;
  ctx.fillStyle = gold(ctx, pad, 335, 130); ctx.fillText('Apejupo', pad - 5, 335); ctx.restore();
  text(ctx, 'Tu próxima jugada empieza aquí.', pad, 476, 24, COLORS.muted);
  ctx.fillStyle = COLORS.gold; ctx.fillRect(pad, 544, 4, nameLines.length * 42 - 4);
  nameLines.forEach((line, i) => text(ctx, line, pad + 20, 540 + i * 42, 32, COLORS.text, 600));
  const dateFill = ctx.createLinearGradient(pad, dateY, width - pad, dateY + dateHeight);
  dateFill.addColorStop(0, '#29425d'); dateFill.addColorStop(1, '#13253c');
  ctx.save(); ctx.shadowColor = '#0005'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8;
  rounded(ctx, pad, dateY, inner, dateHeight, 18, dateFill, '#e9c07488'); ctx.restore();
  if (info.calendar) {
    rounded(ctx, pad + 22, dateY + 22, 136, 174, 12, gold(ctx, pad, dateY, 190));
    ctx.font = `700 78px ${FONT}`;
    text(ctx, info.calendar.day, pad + 90 - ctx.measureText(info.calendar.day).width / 2, dateY + 45, 78, '#16263a', 700);
    const monthSize = 17; ctx.font = `700 ${monthSize}px ${FONT}`;
    text(ctx, info.calendar.month, pad + 90 - ctx.measureText(info.calendar.month).width / 2, dateY + 139, monthSize, '#3c3528', 700);
    text(ctx, info.calendar.year, pad + 66, dateY + 163, 18, '#3c3528', 600);
    text(ctx, info.weekday, pad + 186, dateY + 24, 27, COLORS.gold, 700);
    text(ctx, info.time, pad + 182, dateY + 66, 70, COLORS.text, 700);
    text(ctx, 'h.', pad + 375, dateY + 104, 26, COLORS.muted);
    text(ctx, info.date.split(' · ')[0], pad + 186, dateY + 151, 28, COLORS.text, 600);
    text(ctx, info.timezone, pad + 186, dateY + 190, 18, COLORS.muted);
    icon(ctx, 'clock', width - pad - 100, dateY + 77, 62, '#e9c07477');
  } else {
    icon(ctx, 'clock', pad + 26, dateY + 70, 76);
    text(ctx, info.weekday, pad + 130, dateY + 38, 25, COLORS.gold, 700);
    wrap(ctx, info.date, inner - 160, 37, 600).forEach((line, i) => text(ctx, line, pad + 130, dateY + 86 + i * 44, 37, COLORS.text, 600));
    text(ctx, info.timezone, pad + 130, dateY + 174, 21, COLORS.muted);
  }
  text(ctx, '01', pad, dateY + dateHeight + 28, 20, COLORS.gold, 700);
  text(ctx, 'LA COMPETICIÓN', pad + 43, dateY + dateHeight + 28, 20, COLORS.muted, 600);
  for (const row of rows) row.cells.forEach((cell, col) => {
    const x = pad + col * (cellWidth + gap);
    if (row.index === 4 && col === 0) { text(ctx, '02', pad, row.y - 36, 20, COLORS.gold, 700); text(ctx, 'LOS DETALLES', pad + 43, row.y - 36, 20, COLORS.muted, 600); }
    const fill = ctx.createLinearGradient(x, row.y, x + cellWidth, row.y + row.height);
    fill.addColorStop(0, row.index < 4 ? '#203951' : '#13283e'); fill.addColorStop(1, '#102139');
    rounded(ctx, x, row.y, cellWidth, row.height, 12, fill, '#45607c77');
    if (row.index < 4) {
      rounded(ctx, x + cellWidth - 51, row.y + 13, 36, 36, 10, '#dba85015');
      icon(ctx, ['online', 'system', 'clock', 'people'][row.index + col], x + cellWidth - 44, row.y + 20, 22);
    }
    text(ctx, cell.label.toLocaleUpperCase('es'), x + 22, row.y + 20, 20, COLORS.muted, 600);
    cell.lines.forEach((line, i) => text(ctx, line, x + 22, row.y + 56 + i * 36, 28, COLORS.text, 600));
  });
  ctx.fillStyle = rule; ctx.fillRect(pad, footerY, inner, 1);
  rounded(ctx, pad, footerY + 30, inner, 86, 13, gold(ctx, pad, footerY + 30, 100));
  icon(ctx, 'trophy', pad + 25, footerY + 52, 40, '#1b293c');
  text(ctx, 'Inscríbete en apejupo.com', pad + 90, footerY + 52, 35, '#18263a', 700);
  text(ctx, 'APEJUPO CHESS CLUB  ·  NOS VEMOS EN EL TABLERO', pad, footerY + 143, 20, COLORS.gold, 600);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('No se pudo crear la imagen.')), 'image/png'));
}
function release() {
  activeUrl = null; activeBlob = null; image.removeAttribute('src'); download.removeAttribute('href');
}
function imageDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('No se pudo preparar la imagen.')); reader.readAsDataURL(blob);
  });
}
async function copyImage() {
  if (!activeBlob || copyingGeneration === generation) return;
  const version = generation, blob = activeBlob;
  copyingGeneration = version; copy.disabled = true; copy.textContent = 'Copiando…';
  status.textContent = 'Copiando únicamente la imagen del cartel…';
  try {
    if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error('Portapapeles no disponible');
    // La primera escritura se hace dentro del clic o gesto de copiar, sin esperar a dibujar ni cargar nada.
    // Solo se reintentan fallos temporales; los permisos denegados requieren otro gesto del usuario.
    for (let attempt = 0; ; attempt++) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        break;
      } catch (error) {
        if (version !== generation) return;
        if (attempt >= 2 || !['UnknownError', 'AbortError', 'NotReadableError'].includes(error?.name)) throw error;
        await new Promise(resolve => setTimeout(resolve, 120 * (attempt + 1)));
        if (version !== generation) return;
      }
    }
    if (version !== generation) return;
    status.textContent = 'Imagen copiada. Ya puedes pegarla en WhatsApp.'; copy.textContent = 'Copiado';
  } catch {
    if (version !== generation) return;
    status.textContent = 'No se ha podido copiar. Pulsa Copiar otra vez o descarga la imagen para adjuntarla en WhatsApp.';
    copy.textContent = 'Copiar'; download.hidden = false;
  } finally {
    if (copyingGeneration === version) copyingGeneration = null;
    if (version === generation) copy.disabled = false;
  }
}
function ensureDialog() {
  if (dialog) return;
  dialog = document.createElement('dialog'); dialog.id = 'to-share-dialog'; dialog.className = 'to-dialog to-share-dialog';
  dialog.setAttribute('aria-labelledby', 'to-share-title');
  dialog.innerHTML = '<div class="to-section-head"><h2 id="to-share-title">Compartir torneo</h2><button class="btn-ghost" type="button" aria-label="Cerrar">×</button></div><div class="to-share-preview"><img id="to-share-image" hidden></div><p id="to-share-status" role="status" aria-live="polite"></p><div class="to-actions"><a id="to-share-download" class="btn-ghost" download="torneo-semanal-apejupo.png" hidden>Descargar imagen</a><button id="to-share-copy" class="btn" type="button" disabled>Copiar</button></div>';
  document.body.append(dialog);
  image = dialog.querySelector('#to-share-image'); copy = dialog.querySelector('#to-share-copy');
  image.draggable = false; copy.title = 'Copiar solo la imagen del cartel';
  status = dialog.querySelector('#to-share-status'); download = dialog.querySelector('#to-share-download');
  dialog.querySelector('[aria-label="Cerrar"]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { generation++; release(); });
  copy.addEventListener('click', copyImage);
  // Ctrl/Cmd+C y la opción «Copiar» del navegador tampoco deben copiar el diálogo como HTML.
  document.addEventListener('keydown', event => {
    if (!dialog.open || !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'c') return;
    event.preventDefault(); copyImage();
  }, true);
  // La opción nativa «Copiar imagen» del menú contextual queda a cargo del navegador.
}
export async function openTournamentShare(info) {
  ensureDialog(); const version = ++generation;
  release(); image.hidden = true; copy.disabled = true; copy.textContent = 'Copiar'; download.hidden = true;
  status.textContent = 'Creando imagen…'; dialog.setAttribute('aria-busy', 'true');
  if (!dialog.open) dialog.showModal();
  try {
    const blob = await poster(info);
    if (version !== generation) return;
    const dataUrl = await imageDataUrl(blob);
    if (version !== generation) return;
    activeBlob = blob; activeUrl = dataUrl;
    image.alt = `Torneo semanal Apejupo. ${info.title}. ${info.weekday}. ${info.date}. ${info.fields.map(f => `${f.label}: ${f.value}`).join('. ')}.`;
    image.src = activeUrl; download.href = activeUrl; await image.decode();
    if (version !== generation) return;
    image.hidden = false; copy.disabled = false; download.hidden = false;
    status.textContent = 'Solo se copia el cartel. Para adjuntarlo en WhatsApp para Windows, también puedes descargar la imagen.';
  } catch {
    if (version === generation) status.textContent = 'No se pudo crear la imagen. Cierra esta ventana y vuelve a intentarlo.';
  } finally { if (version === generation) dialog.removeAttribute('aria-busy'); }
}
