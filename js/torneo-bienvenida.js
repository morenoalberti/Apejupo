// El servidor fija el inicio; cada navegador pronuncia el nombre del torneo en español.
export function createTournamentWelcome(root) {
  const text = root.querySelector('[data-welcome-text]'), button = root.querySelector('button');
  const synth = window.speechSynthesis;
  const supported = !!synth && typeof window.SpeechSynthesisUtterance === 'function';
  let current = null, connected = false, now = 0, clockOffset = 0, activated = false, failed = '', utterance = null, speechRun = null;
  const attempted = new Set();
  const owner = `${Date.now()}:${Math.random()}`;
  const target = t => t?.launchAt || t?.startsAt;
  const keyOf = t => `apejupoBienvenida:${t.id}:${target(t)}`;
  const greeting = t => `Bienvenidos todos al ${t.title}, el torneo comenzará en unos segundos, suerte a todos`;
  const partsOf = t => [`Bienvenidos todos al ${t.title}.`, 'El torneo comenzará en unos segundos.', 'Suerte a todos.'];
  const eligible = t => t && !t.challenge && t.mode !== 'presencial' && t.status === 'waiting';
  const ready = () => activated || navigator.userActivation?.hasBeenActive;
  const stored = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const release = key => { try { if (stored(key) === owner) localStorage.removeItem(key); } catch {} };
  const setText = value => { if (text.textContent !== value) text.textContent = value; };

  function chooseVoice() {
    // Web Speech no expone el género. Se prefieren voces femeninas conocidas y,
    // cuando existen, las variantes naturales antes que las voces de escritorio.
    const voices = synth.getVoices().filter(v => /^es(?:[-_]|$)/i.test(v.lang));
    const female = v => /Elvira|Helena|Laura|M[oó]nica|Mar[ií]a|Luc[ií]a|Dalia|Sabina|Paulina|Paloma|Pen[eé]lope|Catalina|Francisca|Google espa[nñ]ol/i.test(v.name);
    const score = v => (female(v) ? 100 : 0) + (/^es[-_]ES$/i.test(v.lang) ? 20 : 0) + (/Natural|Neural|Online|Enhanced|Premium/i.test(v.name) ? 10 : 0);
    return voices.sort((a, b) => score(b) - score(a))[0] || null;
  }
  function stopSpeech() {
    if (!speechRun) return;
    clearTimeout(speechRun.timer); speechRun = null; utterance = null;
    try { synth.cancel(); } catch {}
  }
  function playPart(run) {
    if (speechRun !== run) return;
    const u = new SpeechSynthesisUtterance(run.parts[run.index]);
    u.voice = run.voice; u.lang = 'es-ES'; u.rate = run.index === 1 ? 1.05 : .92; u.pitch = 1; u.volume = 1;
    u.onstart = () => { if (speechRun === run) { activated = true; failed = ''; if (run.key) button.hidden = true; } };
    u.onend = () => {
      if (speechRun !== run) return;
      utterance = null; run.index++;
      if (run.index === run.parts.length) { speechRun = null; return; }
      // Silencios reales: no dependen de cómo interprete las comas cada voz.
      run.timer = setTimeout(() => playPart(run), 400);
    };
    u.onerror = () => {
      if (speechRun !== run) return;
      clearTimeout(run.timer); speechRun = null; utterance = null;
      if (run.key) { release(run.key); attempted.delete(run.key); failed = run.key; }
      if (eligible(current)) {
        setText('Pulsa «Activar voz» para escuchar la bienvenida. ' + greeting(current));
        button.hidden = false;
      }
    };
    // Referencia viva hasta el final: algunos motores pierden sus eventos si se recolecta.
    utterance = u;
    try { synth.resume(); synth.speak(u); } catch { u.onerror(); }
  }
  function playGreeting(t, key = null) {
    stopSpeech();
    const run = { key, id: t.id, voice: chooseVoice(), parts: partsOf(t), index: 0, timer: null };
    speechRun = run; playPart(run);
  }
  function speak(key) {
    now = Date.now() + clockOffset;
    if (!eligible(current) || !current.launchAt || keyOf(current) !== key || !connected || failed === key || target(current) <= now || target(current) - now > 5000 || attempted.has(key) || stored(key)) return;
    attempted.add(key);
    try { localStorage.setItem(key, owner); } catch {}
    playGreeting(current, key);
  }
  function announce() {
    const key = keyOf(current);
    if (!supported || !ready() || failed === key || attempted.has(key) || stored(key)) return;
    // Una sola voz por navegador aunque estén abiertas la sala y las miniaturas.
    if (navigator.locks?.request) navigator.locks.request(key, () => speak(key)).catch(() => speak(key));
    else speak(key);
  }
  function update(t, online, serverNow) {
    if (speechRun && (!t || t.id !== speechRun.id || t.status === 'cancelled' || (speechRun.key && t.status === 'waiting' && keyOf(t) !== speechRun.key))) stopSpeech();
    current = t; connected = online; now = serverNow; clockOffset = serverNow - Date.now();
    root.hidden = !eligible(t);
    if (root.hidden) return;
    const left = target(t) - now;
    const imminent = connected && !!t.launchAt && left > 0 && left <= 5000;
    if (imminent) {
      setText((failed === keyOf(t) ? 'Pulsa «Activar voz» para escuchar la bienvenida. ' : '') + greeting(t)); text.translate = false;
      announce();
    } else {
      text.translate = true;
      setText(!supported ? 'La bienvenida aparecerá en pantalla cinco segundos antes del inicio.'
        : ready() ? 'La bienvenida por voz sonará cinco segundos antes del inicio.'
          : 'Activa la voz para escuchar la bienvenida cinco segundos antes del inicio.');
    }
    const key = keyOf(t), claimed = attempted.has(key) || stored(key);
    button.textContent = ready() && failed !== key ? 'Probar voz' : 'Activar voz';
    button.hidden = !supported || (imminent && !!claimed && failed !== key);
  }
  button.addEventListener('click', () => {
    activated = true; failed = '';
    const liveNow = Date.now() + clockOffset;
    const imminent = eligible(current) && !!current.launchAt && target(current) > liveNow && target(current) - liveNow <= 5000;
    try {
      synth.resume();
      if (!imminent && current) playGreeting(current);
    } catch { activated = false; }
    // Si estamos ya en los cinco segundos, no se encola la confirmación delante del anuncio.
    if (current) update(current, connected, liveNow);
  });
  // Cualquier interacción previa también permite el aviso, sin exigir otro clic al inscrito.
  for (const event of ['pointerup', 'keydown']) document.addEventListener(event, e => {
    if (root.contains(e.target)) return;
    activated = true;
    if (current) update(current, connected, Date.now() + clockOffset);
  }, { once: true });
  return { update };
}
