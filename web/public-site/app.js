/* Cruz de Mayo web publica - conectada en tiempo real al ERP (API /interprogrest/api/public) */
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const API = 'api/public';
const TOKEN_KEY = 'cdm_customer_token';
const USER_KEY = 'cdm_customer_user';
const WHATSAPP = '51950838517';

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function peruDateStr(iso) {
  const d = iso ? new Date(iso) : new Date();
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}
function peruDateTime(iso) {
  const d = new Date(iso);
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}
function money(n) {
  return `S/ ${Number(n || 0).toFixed(2)}`;
}

let currentUser = null;
let salesOpen = true;
let allRoutes = [];
let destinations = [];
let tripsById = new Map();
let currentTrip = null;
let seatInfo = null;
let selected = new Set();
let deck = 'lower';
let authMode = 'login';
let pendingCheckout = false;

const token = () => localStorage.getItem(TOKEN_KEY);
async function api(path, options = {}) {
  const headers = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token()) headers.Authorization = `Bearer ${token()}`;
  const res = await fetch(`${API}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (res.status === 401 && token()) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    currentUser = null;
    window.currentCustomer = null;
  }
  if (!res.ok) throw new Error(data?.error || `Error HTTP ${res.status}`);
  return data;
}
window.cdmApi = api;
window.cdmToken = token;

function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------- Hero slider (diseno original) ----------
const slides = [
  { eyebrow: 'TU CAMINO COMIENZA AQUÍ', title: 'Conectando pueblos,<br><em>acercando destinos.</em>', description: 'Viaja con comodidad y confianza. Descubre el Perú con Cruz de Mayo Interprovinciales.', cta: 'Planifica tu próximo viaje', note: 'TRADICIÓN QUE NOS UNE', position: 'center 48%' },
  { eyebrow: 'RUTAS QUE NOS ACERCAN', title: 'Lima y Chiclayo,<br><em>más cerca.</em>', description: 'Consulta las salidas oficiales que la agencia publique para viajar entre Lima y Chiclayo.', cta: 'Descubre nuestras rutas', note: 'LIMA ↔ CHICLAYO', position: '30% 50%' },
  { eyebrow: 'VIAJA A TU RITMO', title: 'Tu asiento,<br><em>tu próximo recuerdo.</em>', description: 'Explora nuestros servicios de dos pisos y elige el lugar que te acompañará en el camino.', cta: 'Elige tu próximo asiento', note: 'COMODIDAD EN CADA TRAMO', position: '74% 48%' },
];
let activeSlide = 0;
function showSlide(index) {
  activeSlide = (index + slides.length) % slides.length;
  const s = slides[activeSlide];
  $('#heroEyebrow').textContent = s.eyebrow;
  $('#heroTitle').innerHTML = s.title;
  $('#heroDescription').textContent = s.description;
  $('#heroCta').textContent = s.cta;
  $('#heroNote').textContent = s.note;
  $('#slideNumber').textContent = `0${activeSlide + 1} / 03`;
  $('.hero-image').style.backgroundPosition = s.position;
  $$('.slider-dots button').forEach((dot, i) => dot.classList.toggle('active', i === activeSlide));
}
$('#slidePrev').addEventListener('click', () => showSlide(activeSlide - 1));
$('#slideNext').addEventListener('click', () => showSlide(activeSlide + 1));
$$('.slider-dots button').forEach((dot, i) => dot.addEventListener('click', () => showSlide(i)));
let carouselTimer = setInterval(() => showSlide(activeSlide + 1), 6500);
$('#inicio').addEventListener('mouseenter', () => clearInterval(carouselTimer));
$('#inicio').addEventListener('mouseleave', () => { clearInterval(carouselTimer); carouselTimer = setInterval(() => showSlide(activeSlide + 1), 6500); });
$('#language').addEventListener('change', (e) => {
  window.applySiteLanguage?.(e.target.value);
  toast(e.target.value === 'qu' ? 'Runasimi: simi akllasqayki wakichisqa.' : e.target.value === 'en' ? 'Language changed to English.' : 'Idioma cambiado a español.');
});

const query = encodeURIComponent('Hola, quisiera información sobre rutas, horarios y reservas de Cruz de Mayo.');
['#whatsTop', '#whatsAgency', '#footerWhatsapp'].forEach((s) => { const el = $(s); if (el) el.href = `https://wa.me/${WHATSAPP}?text=${query}`; });

// ---------- Fecha / configuracion ----------
const dateInput = $('#travelDate');
const todayPeru = peruDateStr();
dateInput.min = todayPeru;
dateInput.value = todayPeru;

async function loadConfig() {
  try {
    const cfg = await api('/config');
    salesOpen = Boolean(cfg.salesOpen);
  } catch { /* keep default */ }
}

// ---------- Rutas y destinos dinamicos desde la base de datos ----------
function routeEndpoints(route) {
  return `${route.origin.city}|${route.destination.city}`;
}

async function loadRoutes() {
  const data = await api('/routes');
  allRoutes = data.routes || [];
  destinations = data.destinations || [];
  salesOpen = Boolean(data.salesOpen);
  const originSel = $('#origin');
  const destSel = $('#destination');
  const prevOrigin = originSel.value;
  const prevDest = destSel.value;
  const options = (destinations.length ? destinations : allRoutes.map((r) => r.origin))
    .map((d) => `<option value="${d.id}">${escapeHtml(d.city)}</option>`).join('');
  originSel.innerHTML = options || '<option value="">Sin destinos</option>';
  destSel.innerHTML = options || '<option value="">Sin destinos</option>';
  if ([...originSel.options].some((o) => o.value === prevOrigin)) originSel.value = prevOrigin;
  if ([...destSel.options].some((o) => o.value === prevDest)) destSel.value = prevDest;
  if (!prevOrigin && allRoutes.length) {
    originSel.value = String(allRoutes[0].origin.id);
    destSel.value = String(allRoutes[0].destination.id);
  }
  if (originSel.value === destSel.value && destSel.options.length > 1) {
    const alt = [...destSel.options].find((o) => o.value !== originSel.value);
    if (alt) destSel.value = alt.value;
  }
  const hint = $('#routeHint');
  if (hint) {
    const list = [...new Set(allRoutes.map((r) => `${r.origin.city} ↔ ${r.destination.city}`))];
    const span = hint.querySelector('span');
    hint.textContent = list.length ? `Rutas activas: ${list.join(' · ')} ` : 'La agencia aún no publica rutas activas ';
    if (span) { const s = document.createElement('span'); s.textContent = 'Horarios y precios en vivo desde el sistema'; hint.append(s); }
  }
  renderRouteCards();
}

function renderRouteCards() {
  const container = $('#routeCards');
  if (!container) return;
  if (!allRoutes.length) {
    container.innerHTML = '<div class="live-empty">La agencia aún no publicó rutas activas. Consulta por WhatsApp.</div>';
    return;
  }
  const seen = new Set();
  const cards = [];
  for (const r of allRoutes) {
    const key = `${r.origin.id}|${r.destination.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const dest = r.stops[r.stops.length - 1];
    const stopList = r.stops.map((s) => s.city).join(' → ');
    cards.push(`<article class="route-card"><div class="route-photo lima"><img src="./assets/bus.jpg" alt="Autobús de la flota Cruz de Mayo"><span class="route-index">CDM · ${String(cards.length + 1).padStart(2, '0')} / ${r.direction}</span><div class="route-graphic-line"><i></i><b></b><i></i></div><strong class="route-banner-title">${escapeHtml(r.origin.city.toUpperCase())} <em>→</em> ${escapeHtml(dest.city.toUpperCase())}</strong><span class="route-banner-foot">CRUZ DE MAYO · VIAJES INTERPROVINCIALES</span></div><div class="route-card-info"><span>${r.direction} · ${Math.floor(r.durationMinutes / 60)} h ${r.durationMinutes % 60} min</span><h3>${escapeHtml(r.origin.city)} <b>↗</b> ${escapeHtml(r.destination.city)}</h3><p>${escapeHtml(stopList)}</p><p class="route-card-fare">Tarifa completa ${money(r.totalFare)}</p><a href="#buscar" data-route="${escapeHtml(routeEndpoints(r))}" data-origin-id="${r.origin.id}" data-destination-id="${r.destination.id}">Explorar ruta <span>↗</span></a></div></article>`);
  }
  container.innerHTML = cards.join('');
  $$('#routeCards [data-route]').forEach((link) => link.addEventListener('click', () => {
    if (link.dataset.originId) $('#origin').value = link.dataset.originId;
    if (link.dataset.destinationId) $('#destination').value = link.dataset.destinationId;
  }));
}

$('#swapRoute').addEventListener('click', () => {
  const a = $('#origin'), b = $('#destination');
  const v = a.value; a.value = b.value; b.value = v;
});

// ---------- Buscador de salidas ----------
const BOARD_LABEL = { PROGRAMADO: 'Programado', EMBARQUE_ABIERTO: 'Embarque abierto', ABORDANDO: 'Abordando', EN_RUTA: 'En ruta', FINALIZADO: 'Finalizado', CANCELADO: 'Cancelado', RETRASADO: 'Retrasado' };
function boardClass(state) {
  if (['EMBARQUE_ABIERTO', 'ABORDANDO'].includes(state)) return 'open';
  if (state === 'EN_RUTA') return 'route';
  if (state === 'FINALIZADO') return 'done';
  if (state === 'CANCELADO') return 'bad';
  return '';
}

$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const originId = $('#origin').value;
  const destinationId = $('#destination').value;
  const date = $('#travelDate').value;
  if (!originId || !destinationId || originId === destinationId) { toast('Selecciona un origen y un destino distintos.'); return; }
  if (!date) { toast('Selecciona la fecha de viaje.'); return; }
  $('#results').hidden = false;
  const originCity = $('#origin').selectedOptions[0]?.textContent || '';
  const destCity = $('#destination').selectedOptions[0]?.textContent || '';
  $('#resultsTitle').textContent = `${originCity} → ${destCity}`;
  $('#resultsDate').textContent = new Date(`${date}T12:00:00`).toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#tripList').innerHTML = '<p class="empty-trips">Consultando salidas publicadas por la agencia…</p>';
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const data = await api(`/departures?${new URLSearchParams({ date, originId, destinationId })}`);
    salesOpen = Boolean(data.salesOpen);
    renderTrips(data.departures || []);
  } catch (err) {
    $('#tripList').innerHTML = `<p class="empty-trips">${escapeHtml(err.message)} <a target="_blank" rel="noreferrer" href="https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Hola, quiero consultar las salidas disponibles.')}">Consultar por WhatsApp ↗</a></p>`;
  }
});

function renderTrips(departures) {
  const list = $('#tripList');
  list.innerHTML = '';
  tripsById = new Map(departures.map((d) => [String(d.id), d]));
  if (!departures.length) {
    list.innerHTML = `<div class="empty-trips"><strong>La agencia aún no ha publicado salidas para esta fecha y tramo.</strong><span>Consulta disponibilidad con ventas por WhatsApp.</span><a target="_blank" rel="noreferrer" href="https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Hola, quiero consultar salidas disponibles.')}">Consultar con ventas ↗</a></div>`;
    return;
  }
  if (!salesOpen) {
    const notice = document.createElement('p');
    notice.className = 'empty-trips';
    notice.textContent = 'La central pausó las ventas temporalmente. Puedes consultar las salidas, pero no reservar por ahora.';
    list.append(notice);
  }
  departures.forEach((d, index) => {
    const item = document.createElement('article');
    item.className = 'trip-card';
    const soldOut = d.seatsAvailable <= 0;
    item.innerHTML = `<div class="trip-time"><strong>${escapeHtml(d.departureTime)}</strong><small>Salida publicada</small></div><div class="trip-route">${escapeHtml(d.origin.city)} → ${escapeHtml(d.destination.city)}<small>Llegada ${escapeHtml(d.arrivalTime)} · Salida ${index + 1} · ${escapeHtml(BOARD_LABEL[d.boardingState] || d.boardingState)}</small></div><div class="trip-time"><strong>${escapeHtml(d.vehicle?.plate || 'Por asignar')}</strong><small>${Number(d.capacity)} asientos · ${d.seatsAvailable} libres</small></div><div class="trip-price"><strong>${money(d.fare)}</strong><small>por pasajero</small></div><button class="primary-btn choose-trip" ${!salesOpen || soldOut ? 'disabled' : ''}>${soldOut ? 'Sin asientos' : 'Elegir asientos'} <span>↗</span></button>`;
    item.querySelector('button').addEventListener('click', () => openSeats(d));
    list.append(item);
  });
}

// ---------- Seleccion de asientos (vista 3D + mapa por pisos) ----------
let seatPicker = null;
let seatRefreshTimer = null;
let seatsRequestId = 0;

function maxSeatsForTrip() {
  const idx = document.querySelector('#passengers')?.selectedIndex ?? 0;
  return Math.max(1, Math.min(Number(idx) + 1, 6));
}

function seatAvailable(n, info) {
  if (!info || n < 1 || n > info.capacity) return false;
  const decks = info.layout?.decks || [];
  if (decks.length && !decks.some((d) => n >= d.startNumber && n < d.startNumber + d.seatCount)) return false;
  if ((info.occupied || []).includes(n)) return false;
  if ((info.layout?.disabled || []).includes(n)) return false;
  return true;
}

function closeSeatPicker() {
  if (seatRefreshTimer) { clearInterval(seatRefreshTimer); seatRefreshTimer = null; }
  if (seatPicker) { try { seatPicker.destroy(); } catch { /* ignore */ } seatPicker = null; }
  const holder = document.querySelector('#seatPicker3D');
  if (holder) holder.innerHTML = '';
}

function closeSeatModal() {
  closeSeatPicker();
  document.querySelector('#seatModal').classList.remove('open');
}

function applySeatInfo(info) {
  seatInfo = info;
  salesOpen = Boolean(info.salesOpen);
  const before = selected.size;
  selected = new Set([...selected].filter((n) => seatAvailable(n, info)));
  if (selected.size !== before) toast('Un asiento que habías elegido se ocupó y fue retirado.');
  if (seatPicker) {
    seatPicker.update({ info, maxSeats: maxSeatsForTrip(), continueDisabled: !salesOpen });
  } else if (!document.querySelector('#seatFallback').hidden) {
    renderFallbackSeats();
  }
}

async function refreshSeatInfo() {
  if (!currentTrip || !document.querySelector('#seatModal').classList.contains('open')) return;
  const trip = currentTrip;
  const reqId = ++seatsRequestId;
  try {
    const info = await api(`/trips/${trip.id}/seats?${new URLSearchParams({ originStopId: trip.originStopId, destinationStopId: trip.destinationStopId })}`);
    if (reqId !== seatsRequestId || currentTrip !== trip || !document.querySelector('#seatModal').classList.contains('open')) return;
    applySeatInfo(info);
  } catch { /* keep current seats if the refresh fails */ }
}

function mountSeatPicker() {
  const holder = document.querySelector('#seatPicker3D');
  const fallback = document.querySelector('#seatFallback');
  if (window.CDMSeat3D && typeof window.CDMSeat3D.mount === 'function') {
    fallback.hidden = true;
    holder.hidden = false;
    try {
      seatPicker = window.CDMSeat3D.mount(holder, {
        info: seatInfo,
        maxSeats: maxSeatsForTrip(),
        continueDisabled: !salesOpen,
        onSelectionChange: (seats) => { selected = new Set(seats); },
        onContinue: continueBooking,
        onLimitReached: () => toast('Ya elegiste todos los asientos para tus pasajeros.'),
      });
      return;
    } catch {
      seatPicker = null;
      holder.innerHTML = '';
    }
  }
  // Fallback 2D si el navegador no puede cargar el visor 3D.
  holder.hidden = true;
  fallback.hidden = false;
  setupFallbackDecks();
  renderFallbackSeats();
}

function setupFallbackDecks() {
  if (!seatInfo) return;
  const decks = seatInfo.layout?.decks || [];
  const lower = Math.min(12, seatInfo.capacity);
  const upper = Math.max(0, seatInfo.capacity - lower);
  const lowerTab = document.querySelector('.deck-tab[data-deck="lower"]');
  const upperTab = document.querySelector('.deck-tab[data-deck="upper"]');
  lowerTab.innerHTML = `${escapeHtml(decks[0]?.name || 'Piso inferior')} <small>${decks[0]?.seatCount ?? lower} asientos</small>`;
  upperTab.innerHTML = `${escapeHtml(decks[1]?.name || 'Piso superior')} <small id="upperCount">${decks[1]?.seatCount ?? upper} asientos</small>`;
  upperTab.hidden = (decks.length ? decks.length : upper > 0 ? 2 : 1) < 2;
  if (upperTab.hidden) deck = 'lower';
  document.querySelectorAll('.deck-tab').forEach((x) => x.classList.toggle('active', x.dataset.deck === deck));
}

function renderFallbackSeats() {
  const grid = document.querySelector('#seatGrid');
  if (!seatInfo || !grid || document.querySelector('#seatFallback').hidden) return;
  grid.innerHTML = '';
  const decks = seatInfo.layout?.decks || [];
  const lower = Math.min(12, seatInfo.capacity);
  const upper = Math.max(0, seatInfo.capacity - lower);
  let count = deck === 'lower' ? lower : upper;
  let offset = deck === 'lower' ? 0 : lower;
  let cols = Number(seatInfo.layout?.cols) || 4;
  let aisleAfter = Math.floor(cols / 2);
  if (decks.length) {
    const d = decks[deck === 'lower' ? 0 : 1] || decks[0];
    count = d.seatCount; offset = d.startNumber - 1; cols = d.cols; aisleAfter = d.aisleAfter;
    document.querySelector('#deckLabel').textContent = `${d.name.toUpperCase()} · MAPA DE ASIENTOS`;
    grid.style.gridTemplateColumns = `repeat(${cols + 1}, 1fr)`;
  } else {
    document.querySelector('#deckLabel').textContent = `${deck === 'lower' ? 'PISO INFERIOR' : 'PISO SUPERIOR'} · MAPA DE ASIENTOS`;
  }
  const maxSeats = maxSeatsForTrip();
  for (let i = 1; i <= count; i++) {
    const col = (i - 1) % cols;
    if (col === aisleAfter) {
      const aisle = document.createElement('span');
      aisle.className = 'seat-aisle';
      grid.append(aisle);
    }
    const num = i + offset;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seat';
    btn.textContent = String(num).padStart(2, '0');
    btn.setAttribute('aria-label', `Asiento ${num}`);
    if (!seatAvailable(num, seatInfo)) {
      btn.classList.add('taken');
      btn.disabled = true;
    }
    if (selected.has(num)) btn.classList.add('selected');
    btn.addEventListener('click', () => {
      if (selected.has(num)) selected.delete(num);
      else if (selected.size >= maxSeats) { toast('Ya elegiste todos los asientos para tus pasajeros.'); return; }
      selected.add(num);
      renderFallbackSeats();
    });
    grid.append(btn);
  }
  document.querySelector('#selectedSeatsText').textContent = selected.size ? [...selected].sort((a, b) => a - b).map((x) => String(x).padStart(2, '0')).join(', ') : 'Ninguno';
  document.querySelector('#continueBooking').disabled = selected.size === 0 || !salesOpen;
}
document.querySelectorAll('.deck-tab').forEach((b) => b.addEventListener('click', () => { deck = b.dataset.deck; document.querySelectorAll('.deck-tab').forEach((x) => x.classList.toggle('active', x === b)); renderFallbackSeats(); }));

async function openSeats(trip) {
  closeSeatPicker();
  currentTrip = trip;
  selected = new Set();
  seatInfo = null;
  deck = 'lower';
  document.querySelector('#seatTripInfo').textContent = `${trip.origin.city} → ${trip.destination.city} · ${trip.date} · Salida ${trip.departureTime} · ${trip.vehicle?.plate || ''}`;
  document.querySelector('#seatModal').classList.add('open');
  const holder = document.querySelector('#seatPicker3D');
  const fallback = document.querySelector('#seatFallback');
  fallback.hidden = true;
  holder.hidden = false;
  holder.innerHTML = '<p class="empty-trips" style="padding:18px 0">Cargando el bus y los asientos…</p>';
  const reqId = ++seatsRequestId;
  try {
    const info = await api(`/trips/${trip.id}/seats?${new URLSearchParams({ originStopId: trip.originStopId, destinationStopId: trip.destinationStopId })}`);
    if (reqId !== seatsRequestId || currentTrip !== trip || !document.querySelector('#seatModal').classList.contains('open')) return;
    seatInfo = info;
    salesOpen = Boolean(info.salesOpen);
    mountSeatPicker();
  } catch (err) {
    holder.innerHTML = `<p class="empty-trips" style="padding:18px 0">${escapeHtml(err.message)}</p>`;
  }
  if (seatRefreshTimer) clearInterval(seatRefreshTimer);
  seatRefreshTimer = setInterval(refreshSeatInfo, 8000);
}

function continueBooking() {
  if (!currentTrip || !seatInfo || !selected.size) return;
  const seats = [...selected].sort((a, b) => a - b);
  document.querySelector('#bookingSummary').textContent = `${seatInfo.originName} → ${seatInfo.destinationName} · ${peruDateTime(seatInfo.departureAt)} · Asientos ${seats.join(', ')} · Total referencial ${money(seatInfo.fare * seats.length)}`;
  closeSeatModal();
  openBooking();
}

// ---------- Cuenta de pasajero ----------
function renderSessionUi() {
  window.currentCustomer = currentUser;
  $('#myTrip').textContent = currentUser ? 'Mi cuenta' : 'Ingresar / Mi cuenta';
}

async function refreshSession() {
  if (!token()) { currentUser = null; renderSessionUi(); return; }
  try {
    const data = await api('/me');
    currentUser = data.user;
    localStorage.setItem(USER_KEY, JSON.stringify(currentUser));
  } catch {
    currentUser = null;
  }
  renderSessionUi();
}

function openAuth(mode = 'login') {
  authMode = mode;
  setAuthMode();
  $('#authModal').classList.add('open');
}
function setAuthMode() {
  const register = authMode === 'register';
  $('#authTitle').textContent = register ? 'Crear cuenta de pasajero' : 'Inicia sesión';
  $('#authDescription').textContent = register ? 'Completa tus datos para crear una cuenta y reservar.' : 'Ingresa con tu usuario o correo y contraseña.';
  $('#authLoginWrap').hidden = register;
  $('#authLoginWrap [name=login]').required = !register;
  $('#authNameWrap').hidden = !register;
  $('#authIdentityWrap').hidden = !register;
  $('#authUsernameWrap').hidden = !register;
  $('#authEmailWrap').hidden = !register;
  $('#authNameWrap [name=firstName]').required = register;
  $('#authNameWrap [name=lastName]').required = register;
  $('#authIdentityWrap [name=documentNumber]').required = register;
  $('#authIdentityWrap [name=phone]').required = register;
  $('#authUsernameWrap [name=username]').required = register;
  $('#authEmailWrap [name=email]').required = register;
  $('#privacyConsentWrap').hidden = !register;
  $('#privacyConsentWrap input').required = register;
  $('#authForm [name=password]').autocomplete = register ? 'new-password' : 'current-password';
  $('#authSubmit').innerHTML = `${register ? 'Crear cuenta' : 'Iniciar sesión'} <span>↗</span>`;
  $('#switchAuth').textContent = register ? '¿Ya tienes cuenta? Iniciar sesión' : '¿No tienes cuenta? Crear cuenta';
}
window.requestCustomerLogin = () => {
  if (currentUser) return true;
  pendingCheckout = false;
  openAuth('login');
  toast('Inicia sesión o crea una cuenta para continuar.');
  return false;
};
$('#myTrip').addEventListener('click', () => { if (currentUser) showAccount(); else openAuth('login'); });
$('#switchAuth').addEventListener('click', () => { authMode = authMode === 'login' ? 'register' : 'login'; setAuthMode(); });

$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(e.currentTarget));
  const register = authMode === 'register';
  let payload;
      const form = e.currentTarget;
    if (register) {
      payload = {
        firstName: values.firstName, lastName: values.lastName, username: values.username,
        documentNumber: values.documentNumber, phone: values.phone, email: values.email,
        password: values.password, privacyConsent: Boolean(form.elements.privacyConsent.checked),
      };
    } else {
      payload = { login: values.login, password: values.password };
    }
    try {
      const data = await api(register ? '/auth/register' : '/auth/login', { method: 'POST', body: payload });
      localStorage.setItem(TOKEN_KEY, data.token);
      currentUser = data.user;
      localStorage.setItem(USER_KEY, JSON.stringify(currentUser));
      renderSessionUi();
      $('#authModal').classList.remove('open');
      form.reset();
    setAuthMode();
    toast(`Hola, ${currentUser.name}`);
    const wasCheckout = pendingCheckout;
    pendingCheckout = false;
    if (wasCheckout && selected.size) openBooking();
    else await showAccount();
  } catch (err) {
    toast(err.message);
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  currentUser = null;
  renderSessionUi();
  $('#accountModal').classList.remove('open');
  toast('Sesión cerrada');
});

async function showAccount() {
  try {
    const data = await api('/account');
    currentUser = data.user;
    window.currentCustomer = currentUser;
    const box = $('#accountContents');
    const reservations = data.reservations || [];
    box.innerHTML = `<p>Hola, <strong>${escapeHtml(data.user.name)}</strong> · ${escapeHtml(data.user.email)}</p>
      <p>DNI ${escapeHtml(data.user.documentNumber || '—')} · Teléfono ${escapeHtml(data.user.phone || '—')} · Usuario ${escapeHtml(data.user.username || '—')}</p>
      <h3>Mis viajes y boletos</h3>
      ${reservations.length ? reservations.map((s) => `
        <article class="account-trip">
          <b>${escapeHtml(s.number)} · ${escapeHtml(s.trip.route.name)}</b>
          <span>${peruDateTime(s.trip.departureAt)} (hora Perú) · Bus ${escapeHtml(s.trip.vehicle?.plate || '—')} · Total ${money(s.total)}</span>
          ${s.tickets.map((t) => `<div class="account-ticket"><span>${escapeHtml(t.code)} · Asiento ${t.seatNumber} · ${escapeHtml(t.passengerName)} · ${escapeHtml(t.originName)} → ${escapeHtml(t.destinationName)}</span>
            <small>${escapeHtml(t.statusLabel)}</small>
            <button class="print-ticket" data-print="${escapeHtml(t.code)}">${t.status === 'ANULADO' ? 'Ver constancia' : t.status === 'RESERVADO' ? 'Imprimir constancia provisional' : t.boardedAt ? 'Ver boleto abordado' : 'Imprimir boleto validado'} ↗</button></div>`).join('')}
          <small>Estado de la reserva: ${s.status === 'PAGADO' ? 'PAGADO Y VALIDADO' : s.status === 'RESERVADO' ? 'PENDIENTE DE PAGO EN AGENCIA' : 'ANULADO'} · Código ${escapeHtml(s.number)}</small>
        </article>`).join('') : '<p>Aún no tienes viajes reservados.</p>'}
      <h3>Mis consultas de tours</h3>
      ${(data.tourInquiries || []).length ? data.tourInquiries.map((x) => `<article class="account-trip"><b>${escapeHtml(x.code)} · ${escapeHtml(x.packageLabel)}</b><span>${escapeHtml(x.country)} · ${escapeHtml(x.origin)} · llegada ${escapeHtml(x.arrival)} · ${escapeHtml(x.travellers)} viajero(s)</span><small>Solicitud registrada · pendiente de contacto de la agencia</small></article>`).join('') : '<p>Aún no tienes consultas de tours.</p>'}
      <h3>Reclamos e incidentes</h3>
      <p>${(data.complaints || []).length} reclamo(s) · ${(data.incidents || []).length} incidente(s) registrados.</p>`;
    $('#accountModal').classList.add('open');
  } catch (err) {
    toast(err.message);
  }
}

$('#accountContents').addEventListener('click', (e) => {
  const code = e.target.dataset.print;
  if (!code) return;
  window.open(`${API}/tickets/${encodeURIComponent(code)}/print`, '_blank');
});

// ---------- Reserva web (pago en agencia) ----------
function openBooking() {
  if (!currentUser) {
    pendingCheckout = true;
    openAuth('login');
    toast('Inicia sesión o crea una cuenta para continuar.');
    return;
  }
  if (!salesOpen) { toast('La agencia pausó temporalmente las ventas.'); return; }
  const seats = [...selected].sort((a, b) => a - b);
  const form = $('#reservationForm');
  form.hidden = false;
  $('#reservationDone').hidden = true;
  form.elements.name.value = currentUser.name || '';
  form.elements.email.value = currentUser.email || '';
  form.elements.phone.value = currentUser.phone || '';
  const fields = $('#passengerFields');
  fields.innerHTML = seats.map((n, i) => `<div class="form-pair passenger-row" data-seat="${n}">
      <label>Pasajero asiento ${String(n).padStart(2, '0')}<input name="passengerName" value="${escapeHtml(typeField(currentUser.name, i, 'name'))}" required minlength="2" maxlength="120"></label>
      <label>DNI / documento<input name="passengerDoc" value="${escapeHtml(typeField(currentUser.documentNumber, i, 'doc'))}" required minlength="4" maxlength="20"></label>
    </div>`).join('');
  closeSeatModal();
  document.querySelector('#bookingModal').classList.add('open');
}
function typeField(defaultValue, index, kind) {
  if (index === 0 && defaultValue) return defaultValue;
  return defaultValue && kind === 'name' ? defaultValue : '';
}

$('#reservationForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!currentTrip || !seatInfo) return;
  const values = Object.fromEntries(new FormData(e.currentTarget));
  const rows = $$('#passengerFields .passenger-row');
  const seats = [...selected].sort((a, b) => a - b);
  const items = rows.map((row) => ({
    seatNumber: Number(row.dataset.seat),
    passengerName: row.querySelector('[name=passengerName]').value.trim(),
    passengerDoc: row.querySelector('[name=passengerDoc]').value.trim(),
  }));
  if (items.length !== seats.length) { toast('Completa los datos de cada asiento.'); return; }
  const btn = e.currentTarget.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    const sale = await api('/reservations', {
      method: 'POST',
      body: {
        tripId: currentTrip.id,
        originStopId: currentTrip.originStopId,
        destinationStopId: currentTrip.destinationStopId,
        phone: values.phone,
        agency: values.agency,
        items,
      },
    });
    const codes = sale.tickets.map((t) => t.code);
    const message = encodeURIComponent(`Hola, registré la reserva ${sale.number}. Ruta ${sale.trip.route.name}, salida ${peruDateTime(sale.trip.departureAt)}, asientos ${sale.tickets.map((t) => t.seatNumber).join(', ')}. Quiero coordinar el pago en agencia.`);
    $('#reservationForm').hidden = true;
    const done = $('#reservationDone');
    done.hidden = false;
    done.innerHTML = `<strong>Reserva provisional creada · ${escapeHtml(sale.number)}</strong><br>
      Boletos: ${sale.tickets.map((t) => `${escapeHtml(t.code)} (asiento ${t.seatNumber})`).join(', ')}<br>
      Total ${money(sale.total)} · pendiente de pago y validación en agencia.<br>
      <a target="_blank" rel="noreferrer" href="${API}/tickets/${encodeURIComponent(codes[0])}/print">Imprimir constancia provisional ↗</a> ·
      <a target="_blank" rel="noreferrer" href="https://wa.me/${WHATSAPP}?text=${message}">Notificar al equipo por WhatsApp ↗</a>`;
    toast('Reserva registrada. El asiento quedó bloqueado hasta el pago.');
    selected = new Set();
    await refreshSession();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

// ---------- Tablero en vivo: salidas y embarques ----------
async function loadLive() {
  try {
    const data = await api('/live');
    salesOpen = Boolean(data.salesOpen);
    const s = data.summary;
    const sum = $('#liveSummary');
    if (sum) {
      sum.innerHTML = [
        [s.departures, 'Salidas hoy'], [s.boarding, 'Embarque abierto'], [s.enRoute, 'En ruta'],
        [s.sold, 'Boletos vendidos'], [s.boarded, 'Pasajeros abordados'], [s.reserved, 'Reservas por pagar'], [s.seatsAvailable, 'Asientos libres'],
      ].map(([n, l]) => `<span class="live-chip"><b>${n}</b>${l}</span>`).join('');
    }
    const upd = $('#liveUpdated');
    if (upd) upd.textContent = `Actualizado ${peruDateTime(data.generatedAt)} (hora Perú) · cada 10 s`;
    const list = $('#liveList');
    if (list) {
      list.innerHTML = data.departures.length ? data.departures.map((d) => `<article class="live-row">
        <time>${escapeHtml(d.departureTime)}</time>
        <div class="live-route">${escapeHtml(d.origin.city)} → ${escapeHtml(d.destination.city)} <small>${escapeHtml(d.route.name)} · Bus ${escapeHtml(d.vehicle?.plate || 'por asignar')} · Llegada ${escapeHtml(d.arrivalTime)}</small></div>
        <div class="live-seats">${d.boarded}/${d.sold} abordados<br>${d.seatsAvailable} asientos libres</div>
        <span class="live-state ${boardClass(d.boardingState)}">${escapeHtml(BOARD_LABEL[d.boardingState] || d.boardingState)}</span>
      </article>`).join('') : '<div class="live-empty">No hay salidas programadas para hoy.</div>';
    }
  } catch {
    const upd = $('#liveUpdated');
    if (upd) upd.textContent = 'Sin conexión con el tablero en vivo';
  }
}
loadLive();
setInterval(loadLive, 10000);

// ---------- Libro de Reclamaciones / incidentes ----------
const localToday = peruDateStr();
$('#complaintForm [name=date]').value = localToday;
$('#openComplaint').addEventListener('click', () => $('#complaintModal').classList.add('open'));
$('#openIncident').addEventListener('click', () => $('#incidentModal').classList.add('open'));

$('#complaintForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(e.currentTarget));
  values.minor = Boolean(values.minor);
  values.privacyConsent = Boolean(e.currentTarget.elements.privacyConsent.checked);
  values.amount = Number(values.amount || 0);
  const rep = e.currentTarget.elements.representative;
  rep.required = values.minor;
  if (values.minor && !rep.value.trim()) { toast('Indica el nombre del representante legal del menor.'); rep.focus(); return; }
  try {
    const data = await api('/complaints', { method: 'POST', body: values });
    const c = data.complaint;
    $('#complaintReceipt').hidden = false;
    $('#complaintReceipt').innerHTML = `<div class="print-copy"><strong>HOJA DE RECLAMACIÓN · CONSTANCIA DEL CONSUMIDOR</strong><br>EMPRESA DE TRANSPORTE Y SERVICIOS CRUZ DE MAYO S.A.C. · RUC 20516884577<br>Agencia de atención: Gran Terminal Terrestre Plaza Norte, Independencia, Lima (ventanilla por confirmar)<br>Hoja correlativa: ${String(c.correlative).padStart(5, '0')} · Código: <b>${escapeHtml(c.code)}</b> · Fecha: ${escapeHtml(c.date)}<br>Tipo: ${escapeHtml(c.type)} · Plazo máximo: 15 días hábiles<br>Consumidor: ${escapeHtml(c.consumerName)} · Documento: ${escapeHtml(c.documentNumber)}<br>Teléfono: ${escapeHtml(c.phone)} · Correo: ${escapeHtml(c.email)} · Domicilio: ${escapeHtml(c.address)}<br>Servicio: ${escapeHtml(c.serviceDescription)} · Monto reclamado: ${money(c.amount)}<br><b>Detalle:</b> ${escapeHtml(c.detail)}<br><b>Pedido:</b> ${escapeHtml(c.request)}<br><br>Conserva este código para solicitar seguimiento.<br><button type="button" class="print-button" id="printComplaint">Imprimir / guardar copia</button></div>`;
    $('#complaintForm').hidden = true;
    $('#printComplaint').addEventListener('click', () => window.print());
    if (currentUser) showAccount();
  } catch (err) {
    toast(err.message);
  }
});

$('#incidentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  values.privacyConsent = Boolean(form.elements.privacyConsent.checked);
  if (!values.email) values.email = '';
  try {
    const data = await api('/incidents', { method: 'POST', body: values });
    $('#incidentReceipt').hidden = false;
    $('#incidentReceipt').textContent = `Reporte registrado con código ${data.incident.code}. El equipo revisará el incidente.`;
    form.hidden = true;
  } catch (err) {
    toast(err.message);
  }
});

// ---------- Modales / popups ----------
$$('[data-close]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.close; if (id === 'seatModal') closeSeatModal(); else $('#' + id).classList.remove('open'); }));
['seatModal', 'bookingModal'].forEach((id) => $('#' + id).addEventListener('click', (e) => { if (e.target.id === id) { if (id === 'seatModal') closeSeatModal(); else e.currentTarget.classList.remove('open'); } }));
$('#closePopup').addEventListener('click', () => { $('#popup').classList.remove('open'); $('#storyPopup').classList.add('open'); });
$('#startBooking').addEventListener('click', () => { $('#popup').classList.remove('open'); $('#buscar').scrollIntoView({ behavior: 'smooth' }); });
$('#closeStoryPopup').addEventListener('click', () => $('#storyPopup').classList.remove('open'));
$('#storyContinue').addEventListener('click', () => { $('#storyPopup').classList.remove('open'); $('#buscar').scrollIntoView({ behavior: 'smooth' }); });
$('#storyPopup').addEventListener('click', (e) => { if (e.target.id === 'storyPopup') e.currentTarget.classList.remove('open'); });
$('#popup').classList.add('open');

// ---------- Asistente hibrido (reglas + datos en vivo) ----------
const assistantPanel = $('#assistantPanel');
const assistantToggle = $('#assistantToggle');
const assistantMessages = $('#assistantMessages');
assistantToggle.addEventListener('click', () => {
  const opening = assistantPanel.hidden;
  assistantPanel.hidden = !opening;
  assistantToggle.setAttribute('aria-expanded', String(opening));
  if (opening) $('#assistantInput').focus();
});
$('#assistantClose').addEventListener('click', () => { assistantPanel.hidden = true; assistantToggle.setAttribute('aria-expanded', 'false'); });

function addAssistantMessage(text, kind) {
  const p = document.createElement('p');
  p.className = kind === 'user' ? 'user-message' : 'bot-message';
  p.style.whiteSpace = 'pre-line';
  p.textContent = text;
  assistantMessages.append(p);
  assistantMessages.scrollTop = assistantMessages.scrollHeight;
  return p;
}

async function answerQuestion(question) {
  const q = question.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/asesor|whatsapp|persona|humano|llamar|telefono|contact/.test(q)) {
    return { answer: `Puedes escribir con el equipo de ventas por WhatsApp al 950 838 517 (wa.me/${WHATSAPP}).`, sources: [] };
  }
  try {
    return await api('/assistant', { method: 'POST', body: { message: question } });
  } catch {
    if (/ruta|destino/.test(q)) return { answer: 'Consulta la sección de rutas publicadas en esta web o escríbenos por WhatsApp al 950 838 517.', sources: [] };
    return { answer: 'No pude consultar el sistema en este momento. Escribe a ventas por WhatsApp al 950 838 517.', sources: [] };
  }
}
function submitAssistantQuestion(question) {
  if (!question.trim()) return;
  addAssistantMessage(question, 'user');
  const pending = addAssistantMessage('Consultando datos en vivo del sistema…', 'bot');
  answerQuestion(question).then((reply) => {
    const used = (reply.sources || []).map((s) => s.type).join(', ');
    pending.textContent = used ? `${reply.answer}\n\nFuentes en vivo: ${used}` : reply.answer;
    assistantMessages.scrollTop = assistantMessages.scrollHeight;
  });
}
$('#assistantForm').addEventListener('submit', (e) => {
  e.preventDefault();
  submitAssistantQuestion($('#assistantInput').value);
  e.currentTarget.reset();
});
$$('.assistant-quick button').forEach((b) => b.addEventListener('click', () => submitAssistantQuestion(b.dataset.question)));

const heroLogo = $('.hero-brand-relief');
if (heroLogo && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(() => { heroLogo.classList.remove('sweep-active'); void heroLogo.offsetWidth; heroLogo.classList.add('sweep-active'); }, 1500);
}

// ---------- Inicio ----------
(async () => {
  await refreshSession();
  await loadConfig();
  try { await loadRoutes(); } catch (e) { toast(e.message); }
})();
