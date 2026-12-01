/* HYPE // APP.JS + SUPABASE
   Banco: Supabase/PostgreSQL
   O SQL correspondente está em supabase_schema.sql.
*/

const HYPE_EXPECTED_SUPABASE_URL = "https://txxoqfcwqncqyiqgzboz.supabase.co";
const HYPE_EXPECTED_SUPABASE_KEY = "sb_publishable_dLUCTdk5joZpsHlMtpfTyA_TXF7ujCT";

const HYPE = {
  sb: null,
  user: null,
  pass: null,
  role: null,
  lots: [],
  tickets: [],
  guestLists: [],
  promoters: [],
  promoterLinkCode: "",
  promoterLinkEventId: null,
  promoterLinkInvalid: false,
  currentQuote: null,
  pixKey: "",
  events: [],
  adminEvents: [],
  event: null,
  selectedEventId: null,
  adminEditingEventId: null,
  adminEventImageData: "",
  themeCache: {},
  appliedThemeSignature: "",
  themeApplyToken: 0,
  ticketLoadSource: "",
  currentEntryCode: null,
  eventImageData: null,
  refreshTimer: null,
  scannerStream: null,
  scannerTimer: null,
  portariaSearchTimer: null,
  currentEntryId: null
};

// HYPE V16.3 - taxa de serviço fixa repassada no PIX.
// Base usada: ingresso R$ 15,00 -> líquido observado R$ 13,02, diferença R$ 1,98.
const HYPE_SERVICE_FEE = 1.98;

function hypeTotalWithServiceFee(ticketValue) {
  const base = Number(ticketValue || 0);
  if (!(base > 0)) return 0;
  return Math.round((base + HYPE_SERVICE_FEE) * 100) / 100;
}

function hypePriceLabel(value) {
  return Number(value || 0) <= 0 ? "FREE" : hypeFormatMoney(value);
}

function updateServiceFeeInfo(ticketValue) {
  const el = document.getElementById("serviceFeeInfo");
  if (!el) return;
  const base = Number(ticketValue || 0);
  if (!(base > 0)) { el.innerHTML = ""; return; }
  const total = hypeTotalWithServiceFee(base);
  el.innerHTML = `
    <div class="fee-title">Resumo do pagamento</div>
    <div class="fee-row"><span>Valor do ingresso</span><b>${hypeFormatMoney(base)}</b></div>
    <div class="fee-row fee-service"><span>Taxa de serviço</span><b>${hypeFormatMoney(HYPE_SERVICE_FEE)}</b></div>
    <div class="fee-row fee-total"><span>Total do pedido</span><b>${hypeFormatMoney(total)}</b></div>
    <div class="fee-note">A taxa de serviço é exibida antes de criar o pedido. FREE por horário não gera PIX nem taxa.</div>`;
}

function hypeCfg() {
  const cfg = window.HYPE_SUPABASE_CONFIG || {};
  if (cfg.url !== HYPE_EXPECTED_SUPABASE_URL) {
    return { url: HYPE_EXPECTED_SUPABASE_URL, anonKey: HYPE_EXPECTED_SUPABASE_KEY };
  }
  if (!cfg.url || cfg.url.includes("COLE_AQUI") || !cfg.anonKey || cfg.anonKey.includes("COLE_AQUI")) {
    throw new Error("Configure supabase-config.js com a URL e a chave pública do seu projeto.");
  }
  return cfg;
}

function hypeClient() {
  if (!HYPE.sb) {
    if (!window.supabase?.createClient) throw new Error("Biblioteca do Supabase não carregada.");
    const cfg = hypeCfg();
    HYPE.sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false } });
  }
  return HYPE.sb;
}

function hypeEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[char]));
}

function hypeUserMessage(error, fallback = "Não foi possível concluir a operação. Tente novamente.") {
  const message = String(error?.message || error || "").trim();
  if (!message) return fallback;
  const technical = /PGRST|PostgREST|schema cache|permission denied|relation .* does not exist|function .* does not exist|Failed to fetch|NetworkError|TypeError:/i;
  if (technical.test(message) || message.length > 240) return fallback;
  return message;
}

function hypeNotify(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2800);
}

function hypeFormatMoney(value) {
  return `R$ ${Number(value || 0).toFixed(2).replace(".", ",")}`;
}

function hypePad(n) { return String(n).padStart(2, "0"); }

function hypeFormatDateTime(value) {
  if (!value) return "Sem horário definido";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Data inválida";
  return d.toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit" });
}

/* ========================= V37 • VIRADA + MOBILE =========================
   - A área pública deixa de destacar eventos encerrados depois das 08:00
     do dia seguinte, usando o fuso oficial de São Paulo.
   - Nenhum evento/ingresso é apagado: histórico continua no Supabase/Admin.
   - A virada de lote continua sendo definida pelo Supabase via auto_locked.
*/
function hypeIsClientPageV37() {
  return Boolean(document.getElementById("ticketForm"));
}

function hypeSaoPauloNowPartsV37(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(value).reduce((out, item) => {
    if (item.type !== "literal") out[item.type] = item.value;
    return out;
  }, {});
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour || 0) * 60 + Number(parts.minute || 0)
  };
}

function hypeAddDaysToDateKeyV37(value, days = 1) {
  const key = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return "";
  const d = new Date(`${key}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

function hypeEventStillPublicV37(event) {
  const eventDate = String(event?.event_date || "").slice(0, 10);
  if (!eventDate) return true;
  const cutoffDate = hypeAddDaysToDateKeyV37(eventDate, 1);
  if (!cutoffDate) return true;
  const now = hypeSaoPauloNowPartsV37();
  if (now.date < cutoffDate) return true;
  if (now.date > cutoffDate) return false;
  return now.minutes < 8 * 60;
}

function hypeListOnlyEventV235(event) {
  // Festa de convidados da Lista/Promoter: não anunciar como ingresso à venda.
  // Deve permanecer visível no ADM e na Portaria para a conferência.
  return /\(Lista\/Promoter\)/i.test(String(event?.name || ""));
}
function hypeClientVisibleEventsV37() {
  const events = Array.isArray(HYPE.events) ? HYPE.events : [];
  if (!hypeIsClientPageV37()) return events;
  return events.filter(e => !hypeListOnlyEventV235(e) && hypeEventStillPublicV37(e));
}

/* HYPE V202: seletor de operação mostra apenas festas em andamento ou futuras.
   Festa anterior permanece disponível no histórico, sem exclusão de dados. */
function hypeVisibleOperationalEventsV202(events) {
  return (Array.isArray(events) ? events : [])
    .filter(e => e && Number(e.event_id || e.id) &&
      e.active !== false && /^\d{4}-\d{2}-\d{2}$/.test(String(e.event_date || "").slice(0,10)) &&
      hypeEventStillPublicV37(e))
    .sort((a,b) =>
      String(a.event_date).localeCompare(String(b.event_date)) ||
      Number(a.sort_order || 0) - Number(b.sort_order || 0));
}
window.HypeVisibleOperationalEventsV202=hypeVisibleOperationalEventsV202;

function hypeChooseClientEventV37(events, promoterLink = {}) {
  const visible = Array.isArray(events)
    ? events.filter(e => !hypeListOnlyEventV235(e) && hypeEventStillPublicV37(e))
    : [];
  if (!visible.length) return null;

  if (promoterLink?.eventId) {
    const linked = visible.find(e => Number(e.id) === Number(promoterLink.eventId));
    if (linked) return linked;
  }

  const current = visible.find(e => Number(e.id) === Number(HYPE.selectedEventId));
  if (current) return current;

  const nowKey = hypeSaoPauloNowPartsV37().date;
  const dated = visible.filter(e => /^\d{4}-\d{2}-\d{2}$/.test(String(e.event_date || "").slice(0,10)));
  const currentNight = dated
    .filter(e => String(e.event_date).slice(0,10) <= nowKey)
    .sort((a,b) => String(b.event_date).localeCompare(String(a.event_date)))[0];
  if (currentNight) return currentNight;

  return dated.sort((a,b) => String(a.event_date).localeCompare(String(b.event_date)))[0] || visible[0];
}

function hypeClientRefreshEveryV37() {
  if (document.hidden) return 60000;
  const lots = Array.isArray(HYPE.lots) ? HYPE.lots : [];
  const closeToTurn = lots.some(lot => {
    const state = hypeStatus(lot);
    const available = lot.quantity_total > 0 ? Number(lot.quantity_available || 0) : null;
    return state.code === "auto_locked"
      || (state.code === "active" && available !== null && available <= 20)
      || hypeFemaleFreeUntilActiveV38(lot);
  });
  return closeToTurn ? 8000 : 30000;
}

function hypeStatus(ticket, now = new Date()) {
  const nowMs = now.getTime();
  const startMs = ticket.starts_at ? new Date(ticket.starts_at).getTime() : null;
  const endMs = ticket.ends_at ? new Date(ticket.ends_at).getTime() : null;
  if (startMs !== null && !Number.isFinite(startMs)) return {code:"invalid",label:"CONFIGURAÇÃO INVÁLIDA",canBuy:false};
  if (endMs !== null && !Number.isFinite(endMs)) return {code:"invalid",label:"CONFIGURAÇÃO INVÁLIDA",canBuy:false};
  if (startMs !== null && endMs !== null && endMs <= startMs) return {code:"invalid",label:"HORÁRIO INVÁLIDO",canBuy:false};
  if (!ticket.active) return {code:"expired",label:"ENCERRADO",canBuy:false,at:endMs};
  if (ticket.auto_locked) return {code:"auto_locked",label:"AGUARDANDO LOTE ANTERIOR",canBuy:false};
  if (ticket.quantity_total > 0 && Number(ticket.quantity_available || 0) <= 0) return {code:"soldout",label:"ESGOTADO",canBuy:false};
  if (startMs !== null && nowMs < startMs) return {code:"upcoming",label:"EM BREVE",canBuy:false,at:startMs};
  if (endMs !== null && nowMs >= endMs) return {code:"expired",label:"ENCERRADO",canBuy:false,at:endMs};
  return {code:"active",label:"ABERTO",canBuy:true,at:endMs};
}

function hypeCountdownText(ticket) {
  const state = hypeStatus(ticket);
  if (state.code === "soldout") return "Lote esgotado";
  if (state.code === "auto_locked") return "Libera automaticamente quando o lote anterior esgotar";
  if (state.code === "upcoming" && state.at) {
    const diff = Math.max(0, state.at - Date.now());
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    return `Começa em ${days}d ${hypePad(hours)}h ${hypePad(mins)}m ${hypePad(secs)}s`;
  }
  if (state.code === "active" && state.at) {
    const diff = Math.max(0, state.at - Date.now());
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    return `Encerra em ${days}d ${hypePad(hours)}h ${hypePad(mins)}m ${hypePad(secs)}s`;
  }
  if (state.code === "expired") return "Prazo encerrado";
  if (state.code === "invalid") return "Corrija a data/hora no painel";
  return "Sem horário de expiração";
}

function sessionSave(user, pass, role) {
  HYPE.user = user; HYPE.pass = pass; HYPE.role = role;
  sessionStorage.setItem("hype_staff", JSON.stringify({ user, pass, role }));
}

function sessionLoad() {
  try {
    const data = JSON.parse(sessionStorage.getItem("hype_staff") || "null");
    if (data?.user && data?.pass) {
      HYPE.user = data.user; HYPE.pass = data.pass; HYPE.role = data.role || null;
      return true;
    }
  } catch (_) {}
  return false;
}

function sessionClear() {
  HYPE.user = HYPE.pass = HYPE.role = null;
  sessionStorage.removeItem("hype_staff");
}

async function sbRpc(name, params = {}) {
  try {
    const { data, error } = await hypeClient().rpc(name, params);
    if (error) throw new Error(error.message || "Erro do Supabase");
    return data;
  } catch (err) {
    console.error(`[HYPE][${name}]`, err);
    throw err;
  }
}

function hypeWithTimeout(promise, ms = 8000, label = "Operação") {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} demorou demais para responder.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}


/* ========================= TEMA DINÂMICO DO EVENTO (V13) ========================= */

function hypeNormalizeHexColor(value, fallback = "") {
  const raw = String(value || "").trim();
  const short = raw.match(/^#?([0-9a-f]{3})$/i);
  if (short) {
    const h = short[1].split("").map(ch => ch + ch).join("");
    return `#${h.toUpperCase()}`;
  }
  const full = raw.match(/^#?([0-9a-f]{6})$/i);
  return full ? `#${full[1].toUpperCase()}` : fallback;
}

function hypeHexToRgb(hex) {
  const h = hypeNormalizeHexColor(hex, "#D8D8DC").slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16)
  };
}

function hypeRgbToHex(r, g, b) {
  const c = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0").toUpperCase();
  return `#${c(r)}${c(g)}${c(b)}`;
}

function hypeColorFromName(text) {
  const palette = ["#FF2F8F", "#8B5CF6", "#06B6D4", "#F97316", "#22C55E", "#E11D48", "#3B82F6"];
  const str = String(text || "HYPE");
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

function hypeRgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hypeExtractAccentFromImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    if (!String(src).startsWith("data:") && !String(src).startsWith("blob:")) img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const size = 48;
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const bins = Array.from({ length: 24 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 180) continue;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const hsv = hypeRgbToHsv(r, g, b);
          // Ignora preto/cinza/branco para pegar a cor visual da arte.
          if (hsv.v < 0.20 || hsv.v > 0.97 || hsv.s < 0.24) continue;
          const bin = Math.min(23, Math.floor(hsv.h / 15));
          const weight = Math.pow(hsv.s, 1.7) * (0.55 + hsv.v);
          bins[bin].weight += weight;
          bins[bin].r += r * weight;
          bins[bin].g += g * weight;
          bins[bin].b += b * weight;
        }

        const winner = bins.reduce((best, current) => current.weight > best.weight ? current : best, bins[0]);
        if (!winner || winner.weight < 0.2) return resolve(null);
        let r = winner.r / winner.weight;
        let g = winner.g / winner.weight;
        let b = winner.b / winner.weight;

        // Dá um pouco mais de presença à cor para o glow, sem estourar o visual.
        const hsv = hypeRgbToHsv(r, g, b);
        if (hsv.v < 0.52) {
          const boost = 0.52 / Math.max(hsv.v, 0.01);
          r *= boost; g *= boost; b *= boost;
        }
        resolve(hypeRgbToHex(r, g, b));
      } catch (_) {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function hypeResolveEventTheme(event) {
  if (!event) return "#D8D8DC";
  const manual = hypeNormalizeHexColor(event.theme_color);
  if (manual) return manual;

  const cacheKey = `${event.id || "x"}:${String(event.cover_image || "").slice(0, 80)}`;
  if (HYPE.themeCache[cacheKey]) return HYPE.themeCache[cacheKey];

  const extracted = event.cover_image ? await hypeExtractAccentFromImage(event.cover_image) : null;
  const color = extracted || hypeColorFromName(event.artist_name || event.name);
  HYPE.themeCache[cacheKey] = color;
  return color;
}

async function applyEventTheme(event, force = false) {
  if (!document?.documentElement) return;
  const token = ++HYPE.themeApplyToken;
  const signature = event ? `${event.id}|${event.theme_color || ""}|${String(event.cover_image || "").slice(0, 60)}` : "none";
  if (!force && signature === HYPE.appliedThemeSignature) return;

  const ambient = document.getElementById("eventAmbient");
  if (ambient) ambient.style.opacity = "0";

  const color = await hypeResolveEventTheme(event);
  if (token !== HYPE.themeApplyToken) return;
  const rgb = hypeHexToRgb(color);
  const root = document.documentElement;
  root.style.setProperty("--event-accent", color);
  root.style.setProperty("--event-accent-rgb", `${rgb.r}, ${rgb.g}, ${rgb.b}`);
  root.style.setProperty("--event-accent-soft", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, .18)`);
  root.style.setProperty("--event-accent-glow", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, .32)`);
  document.body?.setAttribute("data-theme-color", color);

  if (ambient) {
    if (event?.cover_image) {
      ambient.style.backgroundImage = `linear-gradient(180deg, rgba(5,5,5,.06), rgba(5,5,5,.82)), url(${JSON.stringify(event.cover_image)})`;
    } else {
      ambient.style.backgroundImage = "none";
    }
    requestAnimationFrame(() => { ambient.style.opacity = event?.cover_image ? ".18" : ".08"; });
  }

  HYPE.appliedThemeSignature = signature;
}

async function hypeAutoThemeFromAdminCover(showMessage = true) {
  const src = HYPE.adminEventImageData || document.getElementById("adminEventPreviewImg")?.src || "";
  if (!src) {
    if (showMessage) alert("Escolha uma imagem do evento primeiro.");
    return null;
  }
  const color = await hypeExtractAccentFromImage(src);
  if (!color) {
    if (showMessage) alert("Não consegui identificar uma cor forte nessa imagem. Você pode escolher manualmente.");
    return null;
  }
  const picker = document.getElementById("adminEventThemeColor");
  const hex = document.getElementById("adminEventThemeHex");
  if (picker) picker.value = color.toLowerCase();
  if (hex) hex.value = color;
  const preview = document.getElementById("adminEventThemePreview");
  if (preview) preview.style.background = color;
  if (showMessage) hypeNotify(`Cor da arte detectada: ${color}`);
  return color;
}

function hypeSyncAdminTheme(source = "picker") {
  const picker = document.getElementById("adminEventThemeColor");
  const hex = document.getElementById("adminEventThemeHex");
  const preview = document.getElementById("adminEventThemePreview");
  if (!picker || !hex) return;
  let color = source === "hex" ? hypeNormalizeHexColor(hex.value) : hypeNormalizeHexColor(picker.value);
  if (!color) return;
  picker.value = color.toLowerCase();
  hex.value = color;
  if (preview) preview.style.background = color;
}


function hypeReadPromoterLinkV16() {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const code = String(params.get("promoter") || "").trim().toUpperCase();
    const eventId = Number(params.get("event") || 0) || null;
    HYPE.promoterLinkCode = code;
    HYPE.promoterLinkInvalid = false;
    // V18: promoter é global. Links antigos com ?event= continuam válidos,
    // mas a venda acompanha o promoter em qualquer evento atual ou futuro.
    HYPE.promoterLinkEventId = null;
    return { code, eventId };
  } catch (_) {
    HYPE.promoterLinkCode = "";
    HYPE.promoterLinkEventId = null;
    HYPE.promoterLinkInvalid = false;
    return { code: "", eventId: null };
  }
}

async function hypeValidatePromoterLinkV56(code) {
  const normalized = String(code || "").trim().toUpperCase();
  if (!normalized) {
    HYPE.promoterLinkInvalid = false;
    return true;
  }
  try {
    const rows = await hypeWithTimeout(sbRpc("public_promoter_link_status_v56", { p_code: normalized }), 10000, "Validação do promoter");
    const row = Array.isArray(rows) ? rows[0] : rows;
    HYPE.promoterLinkInvalid = !(row && row.valid === true);
    return !HYPE.promoterLinkInvalid;
  } catch (err) {
    console.warn("[HYPE][promoter-link]", err);
    // Falha de validação não transforma um promoter em compra direta.
    HYPE.promoterLinkInvalid = true;
    return false;
  }
}

function hypeApplyPromoterLinkV16() {
  const input = document.getElementById("clientPromoter");
  const status = document.getElementById("clientPromoterStatus");
  const form = document.getElementById("ticketForm");
  const sticky = document.getElementById("v14StickyBuy");
  const activeCode = String(HYPE.promoterLinkCode || "").trim().toUpperCase();
  if (input) input.value = activeCode;

  let blockedBox = document.getElementById("promoterInvalidBox");
  if (activeCode && HYPE.promoterLinkInvalid) {
    if (status) {
      status.textContent = activeCode.startsWith("CONV-") ? "❌ Este é um código da Lista/Promoter, não um link de vendas. Peça o link oficial de ingressos." : "❌ Este link de vendas não foi validado. Solicite o link oficial atualizado do promoter.";
      status.className = "v16-coupon-status error";
    }
    if (!blockedBox && form?.parentNode) {
      blockedBox = document.createElement("div");
      blockedBox.id = "promoterInvalidBox";
      blockedBox.style.cssText = "margin:18px 0;padding:18px;border:1px solid rgba(255,77,103,.45);background:rgba(255,77,103,.10);border-radius:16px;color:#ffd7de;font-weight:800;line-height:1.5;text-align:center";
      form.parentNode.insertBefore(blockedBox, form);
    }
    if (blockedBox) {
      blockedBox.innerHTML = activeCode.startsWith("CONV-") ? "❌ <strong>LINK DE CONVIDADOS, NÃO DE VENDAS</strong><br><span style=\"font-weight:600;font-size:12px\">Este código pertence à Lista/Promoter. Para comprar ou retirar ingresso pelo link de promoter, peça o link de vendas oficial.</span>" : "❌ <strong>LINK DE VENDAS NÃO VALIDADO</strong><br><span style=\"font-weight:600;font-size:12px\">O código pode estar antigo, inativo ou temporariamente indisponível. Peça o link de vendas atualizado à equipe HYPE.</span>";
      blockedBox.style.display = "block";
    }
    if (form) {
      form.dataset.promoterBlocked = "1";
      form.style.display = "none";
    }
    if (sticky) sticky.style.display = "none";
    return;
  }

  if (blockedBox) blockedBox.style.display = "none";
  if (form?.dataset.promoterBlocked === "1") {
    delete form.dataset.promoterBlocked;
    form.style.display = "";
  }

  if (status) {
    if (activeCode) {
      status.innerHTML = `✅ Compra vinculada ao promoter <b>${hypeEscape(activeCode)}</b> pelo link oficial.`;
      status.className = "v16-coupon-status ok";
    } else {
      status.textContent = "Compra direta: nenhum promoter vinculado.";
      status.className = "v16-coupon-status";
    }
  }
}

function hypeMergeFreeRulesV38(lots, rules) {
  const map = new Map((Array.isArray(rules) ? rules : []).map(r => [Number(r.lot_id), r]));
  return (Array.isArray(lots) ? lots : []).map(l => {
    const r = map.get(Number(l.id));
    return r ? {...l, female_free_until:r.female_free_until || null, male_free_until:r.male_free_until || null} : {...l, female_free_until:null, male_free_until:null};
  });
}

async function hypeLoadPublicLotsV38(eventId) {
  const [lotsResult, rulesResult] = await Promise.allSettled([
    sbRpc("public_lots_by_event_v16", { p_event_id:Number(eventId) }),
    sbRpc("public_lot_free_rules_v38", { p_event_id:Number(eventId) })
  ]);
  const lots = lotsResult.status === "fulfilled" && Array.isArray(lotsResult.value) ? lotsResult.value : [];
  const rules = rulesResult.status === "fulfilled" && Array.isArray(rulesResult.value) ? rulesResult.value : [];
  return hypeMergeFreeRulesV38(lots, rules);
}

function hypeFemaleFreeUntilActiveV38(lot) {
  if (!lot?.female_free_until) return false;
  const at = new Date(lot.female_free_until).getTime();
  return Number.isFinite(at) && Date.now() < at;
}

function hypeFemaleFreeUntilLabelV38(lot) {
  if (!hypeFemaleFreeUntilActiveV38(lot)) return "";
  const d = new Date(lot.female_free_until);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
}

function hypeGenderFreeUntilActiveV407(lot, gender) {
  const key = String(gender || "").trim().toLowerCase().startsWith("m") ? "male_free_until" : "female_free_until";
  const value = lot?.[key];
  if (!value) return false;
  const at = new Date(value).getTime();
  return Number.isFinite(at) && Date.now() < at;
}

function hypeGenderFreeUntilLabelV407(lot, gender) {
  const key = String(gender || "").trim().toLowerCase().startsWith("m") ? "male_free_until" : "female_free_until";
  if (!hypeGenderFreeUntilActiveV407(lot, gender)) return "";
  const d = new Date(lot?.[key]);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
}

async function loadPublicState() {
  const [eventResult, pix] = await Promise.all([
    (async () => {
      try { return await sbRpc("public_events_v13"); }
      catch (_) { return await sbRpc("public_events"); }
    })(),
    sbRpc("public_pix_key")
  ]);

  HYPE.events = Array.isArray(eventResult) ? eventResult : [];
  HYPE.pixKey = typeof pix === "string" ? pix : "";

  const promoterLink = hypeReadPromoterLinkV16();
  await hypeValidatePromoterLinkV56(promoterLink.code);
  if (hypeIsClientPageV37()) {
    const chosen = hypeChooseClientEventV37(HYPE.events, promoterLink);
    HYPE.selectedEventId = chosen?.id ? Number(chosen.id) : null;
  } else if (promoterLink.eventId && HYPE.events.some(e => Number(e.id) === Number(promoterLink.eventId))) {
    HYPE.selectedEventId = Number(promoterLink.eventId);
  } else if (!HYPE.selectedEventId || !HYPE.events.some(e => Number(e.id) === Number(HYPE.selectedEventId))) {
    HYPE.selectedEventId = HYPE.events[0]?.id || null;
  }

  HYPE.event = HYPE.events.find(e => Number(e.id) === Number(HYPE.selectedEventId)) || null;
  applyEventTheme(HYPE.event).catch(() => {});

  if (HYPE.selectedEventId) {
    HYPE.lots = await hypeLoadPublicLotsV38(HYPE.selectedEventId);
  } else {
    HYPE.lots = [];
  }

  return HYPE.lots;
}

function hypeEventDate(event) {
  if (!event?.event_date) return "Data a confirmar";
  const d = new Date(`${event.event_date}T12:00:00`);
  return d.toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit"
  }).replace(".", "");
}

function renderEventCarousel() {
  const target = document.getElementById("eventCarousel");
  const dots = document.getElementById("eventDots");
  if (!target) return;

  const events = hypeIsClientPageV37() ? hypeClientVisibleEventsV37() : (HYPE.events || []);
  if (!events.length) {
    target.innerHTML = `<div class="event-empty">Nenhum evento disponível no momento.</div>`;
    if (dots) dots.innerHTML = "";
    return;
  }

  target.innerHTML = events.map((e, index) => {
    const selected = Number(e.id) === Number(HYPE.selectedEventId);
    const cardColor = hypeNormalizeHexColor(e.theme_color, selected ? (document.body?.getAttribute("data-theme-color") || "#D8D8DC") : "#D8D8DC");
    const cardRgb = hypeHexToRgb(cardColor);
    const meta = [
      hypeEventDate(e),
      e.opening_time ? `Abertura ${String(e.opening_time).slice(0,5)}` : "",
      e.venue || ""
    ].filter(Boolean).join(" • ");

    const image = e.cover_image
      ? `<img src="${hypeEscape(e.cover_image)}" alt="Capa do evento ${hypeEscape(e.name || "")}">`
      : `<div class="event-card-placeholder">HYPE</div>`;

    return `
      <article class="event-card ${selected ? "selected" : ""}" data-event-id="${Number(e.id)}" style="--card-accent:${cardColor};--card-accent-rgb:${cardRgb.r},${cardRgb.g},${cardRgb.b}">
        <div class="event-card-image">
          ${image}
          <div class="event-card-overlay"></div>
          <span class="event-card-day">${hypeEscape(hypeEventDate(e))}</span>
        </div>
        <div class="event-card-body">
          <small>${selected ? "EVENTO SELECIONADO" : "PRÓXIMO EVENTO"}</small>
          <h2>${hypeEscape(e.artist_name || e.name || "HYPE")}</h2>
          <h3>${hypeEscape(e.name || "Evento HYPE")}</h3>
          <div class="event-card-meta">${hypeEscape(meta)}</div>
          <p>${hypeEscape(e.description || "")}</p>
          <button type="button" class="event-select-btn" onclick="selectEvent(${Number(e.id)})">
            ${selected ? "✓ SELECIONADO" : "ESCOLHER ESTE EVENTO"}
          </button>
        </div>
      </article>
    `;
  }).join("");

  if (dots) {
    dots.innerHTML = events.map(e =>
      `<button type="button" class="event-dot ${Number(e.id) === Number(HYPE.selectedEventId) ? "active" : ""}" onclick="selectEvent(${Number(e.id)})" aria-label="Selecionar evento"></button>`
    ).join("");
  }

  requestAnimationFrame(() => {
    target.querySelector(`[data-event-id="${Number(HYPE.selectedEventId)}"]`)?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest"
    });
  });
}

async function selectEvent(eventId) {
  HYPE.selectedEventId = Number(eventId);
  HYPE.event = HYPE.events.find(e => Number(e.id) === Number(eventId)) || null;
  applyEventTheme(HYPE.event, true).catch(() => {});

  try {
    HYPE.lots = await hypeLoadPublicLotsV38(eventId);
    renderEventCarousel();
    renderClientTickets();
    hypeApplyPromoterLinkV16();
    updateClientTicketState();
    hypeV14Render();
    document.getElementById("v14Spotlight")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível carregar os ingressos deste evento."));
  }
}

/* Compatibilidade com páginas antigas */
function renderPublicEvent() {
  renderEventCarousel();
}

// A sincronização automática de funcionários é contingência, não polling a cada segundo.
// O webhook e o agendamento no Supabase continuam sendo as fontes principais.
const hypeAsaasSyncLastAttemptV166 = new Map();
async function hypeSyncPendingAsaasV64(tickets) {
  if (!HYPE.user || !HYPE.pass) return 0;
  if (typeof document !== "undefined" && document.hidden) return 0;
  const now = Date.now();
  const RETRY_MS = 5 * 60 * 1000;
  const pending = (tickets || []).filter(item =>
    item &&
    Number(item.event_id) === hypeActiveEventIdV171() &&
    item.payment_status === "Pendente" &&
    item.asaas_payment_id &&
    /asaas/i.test(String(item.payment_method || "")) &&
    now - (hypeAsaasSyncLastAttemptV166.get(Number(item.id)) || 0) >= RETRY_MS
  ).slice(0, 5);
  if (!pending.length) return 0;

  // Registra antes de executar chamadas assíncronas, evitando requisições
  // sobrepostas quando diferentes partes do Admin atualizam simultaneamente.
  pending.forEach(item => hypeAsaasSyncLastAttemptV166.set(Number(item.id), now));
  const cfg = hypeCfg();
  let changed = 0;
  await Promise.allSettled(pending.map(async item => {
    const response = await fetch(`${cfg.url}/functions/v1/asaas-sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`
      },
      body: JSON.stringify({
        username: HYPE.user,
        password: HYPE.pass,
        ticket_id: Number(item.id)
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) return;
    if (data?.paid === true && item.payment_status !== "Pago") {
      item.payment_status = "Pago";
      item.paid_at = data.paid_at || new Date().toISOString();
      item.payment_method = "PIX Asaas";
      changed += 1;
    }
  }));
  return changed;
}

async function loadStaffTickets(search = "") {
  if (!HYPE.user || !HYPE.pass) throw new Error("Usuário não autenticado.");

  const params = {
    p_username: HYPE.user,
    p_password: HYPE.pass,
    // No ADM, a busca é local para não substituir os dados dos totais financeiros.
    p_search: document.getElementById("adminTableBody") ? "" : search
  };

  // V172: o Admin busca somente a festa atual. A consulta histórica completa
  // fica reservada ao clique explícito em VER HISTÓRICO ANTERIOR.
  const activeEventId = hypeActiveEventIdV171();
  const includeHistory = Boolean(HYPE.showClientHistoryV171);
  let rows = [];
  if (!activeEventId && !includeHistory) {
    // Nenhuma festa operacional: a visão atual deve estar vazia, nunca
    // carregar tickets/listas históricos por falta de um event_id.
    HYPE.tickets = [];
    HYPE.guestLists = [];
    HYPE.ticketLoadSource = "nenhuma-festa-atual-v263";
    const status = document.getElementById("adminOrdersStatus");
    if (status) {
      status.textContent = "0 registro(s) da festa atual — nenhuma festa ativa • atualizado " +
        new Date().toLocaleTimeString("pt-BR");
      status.className = "admin-sync-status ok";
    }
    return HYPE.tickets;
  }
  if (!includeHistory) {
    try {
      const current = await sbRpc("staff_list_tickets_current_v172", {
        ...params, p_event_id:activeEventId
      });
      if (!Array.isArray(current)) throw new Error("Resposta inválida da lista da festa atual.");
      rows = current;
    } catch (error) {
      // Contingência segura caso a RPC nova ainda esteja propagando: os dados
      // antigos são filtrados no cliente e nunca aparecem como vendas da nova festa.
      const fallback = await sbRpc("staff_list_tickets_v54", params);
      if (!Array.isArray(fallback)) throw error;
      rows = fallback.filter(t => Number(t.event_id)===activeEventId);
    }
  } else {
    // Apenas solicitação manual do histórico: nenhuma busca de eventos antigos
    // nem sincronização de pagamentos antigos é feita durante o auto-refresh.
    const all = await sbRpc("staff_list_tickets_v54", params);
    if (!Array.isArray(all)) throw new Error("Não foi possível consultar o histórico.");
    rows = all;
  }
  HYPE.tickets = rows.sort((a,b)=>
    new Date(b.purchased_at||0).getTime()-new Date(a.purchased_at||0).getTime()
  );

  // V64: corrige automaticamente pagamentos PIX que o Asaas marcou como pagos
  // mas cujo webhook não conseguiu atualizar o ingresso.
  try {
    await hypeSyncPendingAsaasV64(HYPE.tickets);
  } catch (_) {
    // Mantém o Admin carregando mesmo se o Asaas estiver temporariamente indisponível.
  }

  const events = (Array.isArray(HYPE.adminEvents) && HYPE.adminEvents.length
    ? HYPE.adminEvents
    : HYPE.events || [])
    .filter(event => event && event.id != null && (includeHistory || Number(event.id) === activeEventId));
  const guestResults = await Promise.allSettled(events.map(async event => {
    const args = {p_username:HYPE.user,p_password:HYPE.pass,p_event_id:Number(event.id)};
    try { return await sbRpc("staff_guest_simple_list_v67", args); }
    catch (_) { return await sbRpc("staff_guest_simple_list_v406", args); }
  }));
  HYPE.guestLists = guestResults.flatMap((result, index) => {
    if (result.status !== "fulfilled" || !Array.isArray(result.value)) return [];
    const event = events[index] || {};
    return result.value.map(row => ({
      record_type: "guest_list",
      list_id: Number(row.list_id),
      customer_name: row.name || "SEM NOME",
      gender: row.gender || "N/I",
      phone: row.phone || "",
      cpf: row.cpf || "",
      email: row.email || "",
      event_id: Number(event.id),
      event_name: event.name || "Evento HYPE",
      event_date: event.event_date || "",
      guest_status: row.status || "Liberado",
      created_at: row.created_at || null,
      entered_at: row.entered_at || null,
      added_by: row.added_by || "",
      source: row.source || "Admin",
      payment_status: "Lista",
      entry_status: row.status === "Entrou" ? "Entrada utilizada" : "Lista liberada",
      lot_name: "Lista HYPE",
      sector: "Lista",
      payment_method: row.payment_method || "Lista",
      price: 0
    }));
  }).sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

  HYPE.ticketLoadSource = includeHistory ? "histórico-sob-demanda-v172" : "evento-atual-v172";
  const status = document.getElementById("adminOrdersStatus");
  if (status) {
    const visibleCount = HYPE.tickets.length + HYPE.guestLists.length;
    const scopeLabel = includeHistory ? "incluindo histórico" : "da festa atual — "+hypeTicketEventNameV200(activeEventId);
    status.textContent = `${visibleCount} registro(s) ${scopeLabel} • atualizado ${new Date().toLocaleTimeString("pt-BR", {hour:"2-digit",minute:"2-digit",second:"2-digit"})}`;
    status.className = "admin-sync-status ok";
  }

  return HYPE.tickets;
}

async function refreshAdminOrders(showToast = true) {
  try {
    await loadStaffTickets(document.getElementById("searchInput")?.value || "");
    renderClientsTable();
    renderV16Dashboard();
    if (showToast) hypeNotify("Pedidos atualizados.");
  } catch (err) {
    const status = document.getElementById("adminOrdersStatus");
    if (status) {
      status.textContent = hypeUserMessage(err, "Não foi possível carregar os pedidos. Verifique sua conexão.");
      status.className = "admin-sync-status error";
    }
    if (showToast) alert(hypeUserMessage(err, "Não foi possível atualizar os pedidos."));
  }
}

async function verifyStaff(username, password) {
  const rows = await sbRpc("verify_staff", { p_username: username, p_password: password });
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function requireLogin(kind) {
  if (sessionLoad()) {
    try {
      const found = await verifyStaff(HYPE.user, HYPE.pass);
      if (found) {
        const allowed = kind === "portaria"
          ? ["admin", "portaria"]
          : ["admin", "gerente", "caixa"];
        if (allowed.includes(found.role)) {
          HYPE.role = found.role;
          return true;
        }
      }
    } catch (_) {}
    sessionClear();
  }
  return false;
}

function hideLogin() {
  const el = document.getElementById("loginScreen");
  if (el) el.style.display = "none";
}

function showLogin() {
  const el = document.getElementById("loginScreen");
  if (el) el.style.display = "grid";
}

function applyStaffRoleUI() {
  // V21: quem conseguiu entrar no painel Admin com um perfil autorizado
  // (admin, gerente ou caixa) pode usar as funções administrativas visíveis.
  const hasAdminAccess = ["admin","gerente","caixa"].includes(HYPE.role);
  const isOwnerAdmin = HYPE.role === "admin";

  // Os atalhos entre Compra/Admin/Portaria foram removidos do layout.
  const navPortaria = document.getElementById("navPortariaLink");
  if (navPortaria) navPortaria.style.display = "none";
  const navAdmin = document.getElementById("navAdminLink");
  if (navAdmin) navAdmin.style.display = "none";
  const navCompraPortaria = document.getElementById("navCompraPortariaLink");
  if (navCompraPortaria) navCompraPortaria.style.display = "none";

  // A gestão de funcionários foi retirada da interface na V21.
  const teamPanel = document.getElementById("teamAdminPanel");
  if (teamPanel) teamPanel.style.display = "none";

  const purgeBtn = document.getElementById("purgeTicketsBtn");
  if (purgeBtn) purgeBtn.style.display = isOwnerAdmin ? "inline-flex" : "none";

  const v16Management = document.getElementById("v16ManagementPanel");
  if (v16Management) v16Management.style.display = hasAdminAccess ? "block" : "none";

  const v18Control = document.getElementById("v18ControlPanel");
  if (v18Control) v18Control.style.display = hasAdminAccess ? "block" : "none";
}

async function checkLogin() {
  const username = document.getElementById("adminUser")?.value.trim() || "";
  const password = document.getElementById("adminPass")?.value || "";
  if (!username || !password) return alert("Informe usuário e senha.");
  try {
    const found = await verifyStaff(username, password);
    if (!found) return alert("Usuário ou senha incorretos.");
    if (!['admin','gerente','caixa'].includes(found.role)) return alert("Esta conta não possui acesso ao Admin.");
    sessionSave(found.username, password, found.role);
    hideLogin();
    await initAdmin(true);
  } catch (err) { alert(hypeUserMessage(err, "Não foi possível entrar no Admin.")); }
}

async function checkPortariaLogin() {
  const username = document.getElementById("portariaUser")?.value.trim() || "";
  const password = document.getElementById("portariaPass")?.value || "";
  if (!username || !password) return alert("Informe usuário e senha.");
  try {
    const found = await verifyStaff(username, password);
    if (!found) return alert("Usuário ou senha incorretos.");
    if (!['admin','portaria'].includes(found.role)) return alert("Esta conta não possui acesso à portaria.");
    sessionSave(found.username, password, found.role);
    hideLogin();
    applyStaffRoleUI();
    await portariaInitProDashboard();
    document.getElementById("portariaSearch")?.focus();
  } catch (err) { alert(hypeUserMessage(err, "Não foi possível entrar na Portaria.")); }
}

function logoutStaff() {
  sessionClear();
  location.reload();
}

/* ========================= CLIENTE ========================= */

let clientTicker = null;
let clientCatalogLastRefresh = 0;

function hypeClientCatalogSignatureV91() {
  const eventSig = (HYPE.events || []).map(e => [
    e.id,e.name,e.event_date,e.description,e.image_url,e.theme_color,e.active
  ]);
  const lotSig = (HYPE.lots || []).map(l => [
    l.id,l.name,l.sector,l.price,l.price_female,l.price_male,l.active,
    l.starts_at,l.ends_at,l.female_free_until,l.male_free_until,l.auto_locked
  ]);
  return JSON.stringify([HYPE.selectedEventId,eventSig,lotSig]);
}

function hypeAdminPeopleSignatureV91() {
  const tickets = (HYPE.tickets || []).map(t => [
    t.id,t.payment_status,t.entry_status,t.price,t.paid_at,t.entry_at,t.email_sent_at
  ]);
  const guests = (HYPE.guestLists || []).map(g => [
    g.list_id,g.guest_status,g.entered_at,g.phone,g.cpf,g.email,g.source
  ]);
  return JSON.stringify([tickets,guests]);
}

function clientIsEditingForm() {
  const active = document.activeElement;
  if (!active || !active.closest) return false;
  return Boolean(
    active.closest("#ticketForm") &&
    ["INPUT", "SELECT", "TEXTAREA"].includes(active.tagName)
  );
}

async function refreshClientCatalogSafely() {
  if (clientIsEditingForm()) return;

  const selectedLot = document.getElementById("ticketType")?.value || "";
  const previousEventId = Number(HYPE.selectedEventId || 0);
  const previousLot = (HYPE.lots || []).find(l => String(l.id) === String(selectedLot));
  const currentScroll = window.scrollY;
  const beforeSignature = hypeClientCatalogSignatureV91();

  await loadPublicState();
  const afterSignature = hypeClientCatalogSignatureV91();
  const catalogChanged = beforeSignature !== afterSignature;

  if (catalogChanged) {
    renderEventCarousel();
    renderClientTickets(selectedLot);
    hypeApplyPromoterLinkV16();
    hypeV14Render();
  }
  updateClientTicketState();

  const newLotId = document.getElementById("ticketType")?.value || "";
  const newLot = (HYPE.lots || []).find(l => String(l.id) === String(newLotId));
  const eventChanged = previousEventId && Number(HYPE.selectedEventId || 0) !== previousEventId;
  const lotChanged = !eventChanged && selectedLot && newLotId && String(selectedLot) !== String(newLotId);

  if (eventChanged) {
    hypeNotify(`🎫 Evento atualizado: ${HYPE.event?.name || "próximo evento HYPE"}`);
  } else if (lotChanged && previousLot && newLot) {
    hypeNotify(`🔥 Lote virou: agora ${newLot.name || newLot.sector || "próximo lote"}`);
  }

  clientCatalogLastRefresh = Date.now();

  // Impede a tela de pular quando o catálogo é atualizado.
  requestAnimationFrame(() => window.scrollTo(0, currentScroll));
}

async function initClient() {
  try {
    await loadPublicState();
    renderEventCarousel();
    renderClientTickets();
    hypeApplyPromoterLinkV16();
    updateClientTicketState();
    hypeV14Render();
    clientCatalogLastRefresh = Date.now();

    // Se o cliente voltou do app do banco ou recarregou a página,
    // recuperar seu pedido anterior sem gerar uma nova cobrança.
    await hypeRecoverClientOrderV168().catch(err=>
      console.warn("[HYPE][restaurar compra] Não foi possível consultar pedido salvo",err)
    );

    clearInterval(clientTicker);
    clientTicker = setInterval(async () => {
      try {
        // Atualiza contagem/status sem reconstruir os campos enquanto o cliente digita.
        updateClientTicketState();
        hypeV14Tick();
        await refreshCurrentOrderStatus(false);

        // V37: perto da virada de lote atualiza em ~8s; fora disso em ~30s.
        // Em aba oculta reduz trabalho/bateria. Nunca reconstrói os campos durante a digitação.
        if (Date.now() - clientCatalogLastRefresh >= hypeClientRefreshEveryV37()) {
          await refreshClientCatalogSafely();
        }
      } catch (_) {
        /* mantém a última tela */
      }
    }, 1000);
  } catch (err) {
    console.error("[HYPE][catálogo]", err);
    const target = document.getElementById("eventCarousel");
    if (target) {
      target.innerHTML = `<div class="event-empty backend-error">Não foi possível carregar o catálogo. Verifique sua conexão e tente novamente.<br><button type="button" class="event-select-btn" onclick="initClient()">TENTAR NOVAMENTE</button></div>`;
    }
    const select = document.getElementById("ticketType");
    if (select) {
      select.innerHTML = `<option value="">Catálogo temporariamente indisponível</option>`;
      select.disabled = true;
    }
  }
}

function getLotGenderPrice(lot, gender = null) {
  const selectedGender = String(gender || document.getElementById("clientGender")?.value || "Feminino").toLowerCase();
  const female = hypeGenderFreeUntilActiveV407(lot, "Feminino") ? 0 : Number(lot?.price_female ?? lot?.price ?? 0);
  const male = hypeGenderFreeUntilActiveV407(lot, "Masculino") ? 0 : Number(lot?.price_male ?? lot?.price ?? female);
  return selectedGender === "masculino" ? male : female;
}

function renderClientTickets(keepId = null) {
  const select = document.getElementById("ticketType");
  if (!select) return;
  const lots = HYPE.lots || [];
  const gender = document.getElementById("clientGender")?.value || "Feminino";
  select.innerHTML = lots.map(t => {
    const state = hypeStatus(t);
    const unavailable = !state.canBuy;
    const suffix = state.code === "upcoming" ? " — EM BREVE" : state.code === "auto_locked" ? " — AGUARDANDO LOTE ANTERIOR" : state.code === "expired" ? " — ENCERRADO" : state.code === "soldout" ? " — ESGOTADO" : state.code === "invalid" ? " — CONFIGURAÇÃO INVÁLIDA" : "";
    const remaining = t.quantity_total > 0 ? Math.max(0, Number(t.quantity_available || 0)) : null;
    const stock = remaining !== null && remaining > 0 && remaining <= 20 ? " • ÚLTIMOS INGRESSOS" : "";
    const price = getLotGenderPrice(t, gender);
    return `<option value="${t.id}" data-price-female="${Number(t.price_female ?? t.price ?? 0)}" data-price-male="${Number(t.price_male ?? t.price ?? 0)}" ${unavailable ? "disabled" : ""}>${hypeEscape(t.sector || t.name)} • ${hypeEscape(t.name)} - ${hypePriceLabel(price)}${stock}${suffix}</option>`;
  }).join("");
  const available = lots.filter(t => hypeStatus(t).canBuy);
  if (keepId && available.some(t => String(t.id) === String(keepId))) select.value = keepId;
  else if (available.length) select.value = String(available[0].id);
  updatePrice();
  hypeV14RenderLots();
}

async function updatePrice() {
  const select = document.getElementById("ticketType");
  const display = document.getElementById("ticketPriceDisplay");
  const lot = (HYPE.lots || []).find(t => String(t.id) === String(select?.value));
  HYPE.currentQuote = null;
  if (!lot) {
    if (display) display.value = "NENHUMA CATEGORIA DISPONÍVEL";
    updateServiceFeeInfo(0);
    updateClientTicketState();
    return;
  }

  const basePrice = getLotGenderPrice(lot);
  if (display) display.value = basePrice <= 0 ? "FREE" : hypeFormatMoney(hypeTotalWithServiceFee(basePrice));
  updateServiceFeeInfo(basePrice);
  updateClientTicketState();
  hypeV14RenderLots();
}

function updateClientTicketState() {
  const select = document.getElementById("ticketType");
  const button = document.querySelector('#ticketForm button[type="submit"]');
  const info = document.getElementById("ticketScheduleInfo");
  const ticket = (HYPE.lots || []).find(t => String(t.id) === String(select?.value));
  if (!ticket) {
    if (button) button.disabled = true;
    if (info) info.innerHTML = `<strong>Nenhum lote disponível.</strong>`;
    return;
  }
  const state = hypeStatus(ticket);
  if (button) button.disabled = !state.canBuy || !!HYPE.checkoutBusyV261 || !!document.getElementById("clientIsMinor")?.checked || document.getElementById("clientAgeDeclaration")?.value === "menor";
  if (info) {
    const cls = state.code === "active" ? "active" : state.code === "upcoming" ? "upcoming" : "expired";
    info.className = `ticket-schedule ${cls}`;
    info.innerHTML = `<div><b>🕒 ${hypeEscape(state.label)}</b></div><div>${hypeEscape(hypeCountdownText(ticket))}</div><small>Categoria: ${hypeEscape(ticket.sector || "Pista")} • Feminino: ${hypePriceLabel(ticket.price_female ?? ticket.price)} • Masculino: ${hypePriceLabel(ticket.price_male ?? ticket.price)}<br>Vendidos: ${Number(ticket.quantity_sold || 0)}${ticket.quantity_total ? ` / ${Number(ticket.quantity_total)}` : ""} • Início: ${ticket.starts_at ? hypeFormatDateTime(ticket.starts_at) : "imediato"} • Fim: ${ticket.ends_at ? hypeFormatDateTime(ticket.ends_at) : "sem limite"}</small>`;
  }
}

const HYPE_WHATSAPP = "555496956070";

function normalizePhone(value) {
  return String(value || "").replace(/\D/g, "");
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function currentSelectedLot() {
  const select = document.getElementById("ticketType");
  return (HYPE.lots || []).find(t => String(t.id) === String(select?.value)) || null;
}

function buildWhatsAppMessage(entry) {
  const event = HYPE.events.find(e => Number(e.id) === Number(entry.event_id)) || HYPE.event || {};
  const lines = [
    "🧾 *COMPROVANTE PIX — HYPE LOUNGE CLUB*",
    "",
    `🔖 Pedido: ${entry.ticket_code || ""}`,
    `👤 Nome: ${entry.customer_name || ""}`,
    `🎤 Evento: ${event.name || "HYPE"}`,
    `🎫 Ingresso: ${entry.lot_name || ""}`,
    `💰 Valor pago: ${hypeFormatMoney(entry.price)}`,
    "",
    "📎 Vou anexar o comprovante do PIX nesta conversa para confirmação do Admin."
  ].filter(Boolean);

  return lines.join("\n");
}

function openOrderWhatsApp(entry) {
  const message = buildWhatsAppMessage(entry);
  const url = `https://wa.me/${HYPE_WHATSAPP}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

/* Atendimento após gerar o QR Code PIX. Não altera confirmação do Asaas. */
const HYPE_PIX_SUPPORT_WHATSAPP = "5554996776514";

function hypeOpenPixSupportWhatsApp() {
  const entry = window.__hypeCurrentManualEntry || {};
  const code = String(HYPE.currentEntryCode || entry.ticket_code ||
    document.getElementById("pixOrderCode")?.textContent || "").trim();
  const event = (HYPE.events || []).find(e => Number(e.id) === Number(entry.event_id)) || HYPE.event || {};
  const message = [
    "Olá! Gerei um QR Code PIX no site da Hype Lounge Club e preciso de atendimento.",
    code ? `Pedido: ${code}` : "",
    event.name ? `Evento: ${event.name}` : ""
  ].filter(Boolean).join("\n");
  window.open(`https://wa.me/${HYPE_PIX_SUPPORT_WHATSAPP}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
}

// HYPE V26 - PIX estático gerado no navegador usando a chave salva no Admin.
// O pagamento permanece manual: cliente paga, envia o comprovante e o Admin confirma.
function hypePixField(id, value) {
  const data = String(value ?? "");
  return `${id}${String(data.length).padStart(2, "0")}${data}`;
}

function hypePixCleanText(value, maxLength) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 .\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, maxLength);
}

function hypePixCrc16(payload) {
  let crc = 0xFFFF;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xFFFF;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function buildPixPayloadFromAdmin(entry) {
  const key = String(HYPE.pixKey || "").trim();
  if (!key) throw new Error("A chave PIX ainda não foi cadastrada no Admin.");

  const amount = Number(entry?.price || 0);
  if (!(amount > 0)) throw new Error("Valor do pedido inválido para gerar o PIX.");

  const event = HYPE.events.find(e => Number(e.id) === Number(entry?.event_id)) || HYPE.event || {};
  const merchantName = hypePixCleanText("HYPE LOUNGE CLUB", 25) || "HYPE";
  const merchantCity = hypePixCleanText(event.city || event.venue_city || "PASSO FUNDO", 15) || "PASSO FUNDO";
  const description = hypePixCleanText(`HYPE ${entry?.ticket_code || "INGRESSO"}`, 25);

  const gui = hypePixField("00", "br.gov.bcb.pix");
  const keyField = hypePixField("01", key);
  let merchantAccount = gui + keyField;
  const descField = description ? hypePixField("02", description) : "";
  if ((merchantAccount + descField).length <= 99) merchantAccount += descField;

  let payload = "";
  payload += hypePixField("00", "01");
  payload += hypePixField("26", merchantAccount);
  payload += hypePixField("52", "0000");
  payload += hypePixField("53", "986");
  payload += hypePixField("54", amount.toFixed(2));
  payload += hypePixField("58", "BR");
  payload += hypePixField("59", merchantName);
  payload += hypePixField("60", merchantCity);
  payload += hypePixField("62", hypePixField("05", "***"));
  payload += "6304";
  return payload + hypePixCrc16(payload);
}

async function renderAdminPixPayment(entry) {
  const area = document.getElementById("pixArea");
  const form = document.getElementById("ticketForm");
  const manualArea = document.getElementById("manualArea");
  const qrImg = document.getElementById("qrImg");
  const pixText = document.getElementById("pixKeyText");
  const code = document.getElementById("pixOrderCode");
  const status = document.getElementById("pixPaymentStatus");
  const total = document.getElementById("pixTotalValue");

  const payload = buildPixPayloadFromAdmin(entry);
  window.__hypeCurrentPixCode = payload;

  if (code) code.textContent = entry.ticket_code || "";
  if (total) total.textContent = hypeFormatMoney(entry.price);
  if (status) status.textContent = "AGUARDANDO COMPROVANTE / CONFIRMAÇÃO";
  if (pixText) pixText.textContent = payload;

  if (qrImg) {
    qrImg.removeAttribute("src");
    if (window.QRCode?.toDataURL) {
      try {
        qrImg.src = await window.QRCode.toDataURL(payload, { width: 260, margin: 2, errorCorrectionLevel: "M" });
      } catch (_) {}
    }
    if (!qrImg.src) {
      qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=${encodeURIComponent(payload)}`;
    }
  }

  if (form) form.style.display = "none";
  if (manualArea) manualArea.style.display = "none";
  if (area) area.style.display = "block";
}

function sendReceiptWhatsApp() {
  const entry = window.__hypeCurrentManualEntry;
  if (!entry) return alert("Pedido não encontrado nesta tela.");
  openOrderWhatsApp(entry);
}

// Compatibilidade com formulários antigos: todo checkout HYPE usa o PIX Asaas.
// Não exigir chave PIX manual e não desviar venda para WhatsApp.
async function createManualOrder(e) {
  return createPixOrder(e);
}

async function createAsaasPix(ticketId, ticketToken) {
  const cfg = window.HYPE_SUPABASE_CONFIG;
  if (!cfg?.url || !cfg?.anonKey) throw new Error("Supabase não configurado.");

  const response = await fetch(`${cfg.url}/functions/v1/asaas-pix`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`
    },
    body: JSON.stringify({
      ticket_id: Number(ticketId),
      ticket_token: String(ticketToken || "")
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false) {
    throw new Error(data?.error || "Não foi possível gerar o PIX no Asaas.");
  }
  if (!data?.qr_code) throw new Error("O Asaas não retornou o PIX Copia e Cola.");
  return data;
}

function renderAsaasPayment(entry, payment) {
  const area = document.getElementById("pixArea");
  const form = document.getElementById("ticketForm");
  const manualArea = document.getElementById("manualArea");
  const qrImg = document.getElementById("qrImg");
  const pixText = document.getElementById("pixKeyText");
  const code = document.getElementById("pixOrderCode");
  const status = document.getElementById("pixPaymentStatus");
  const total = document.getElementById("pixTotalValue");

  if (code) code.textContent = entry.ticket_code || "";
  if (total) total.textContent = hypeFormatMoney(entry.price);
  if (status) status.textContent = "AGUARDANDO PAGAMENTO NO ASAAS";
  if (pixText) pixText.textContent = payment.qr_code || "";

  if (pixText) {
    let recipientInfo = document.getElementById("pixOfficialRecipientInfo");
    if (!recipientInfo) {
      recipientInfo = document.createElement("div");
      recipientInfo.id = "pixOfficialRecipientInfo";
      recipientInfo.style.cssText = "margin:10px 0 14px;padding:13px 14px;border:1px solid rgba(40,209,124,.32);background:rgba(40,209,124,.08);border-radius:14px;font-size:12px;line-height:1.6;color:#d9f8e6;text-align:left";
      pixText.insertAdjacentElement("afterend", recipientInfo);
    }
    recipientInfo.innerHTML = '<strong style="display:block;color:#a8f3c4;margin-bottom:4px">✅ PIX OFICIAL HYPE</strong>O recebedor poderá aparecer como <strong>IGOR ANDRIEL GARCIA RIBAS DE OLIVEIRA</strong>. Ele é responsável pelo <strong>financeiro</strong> e também é o <strong>desenvolvedor</strong> da HYPE Lounge Club.';
  }

  if (qrImg) {
    if (payment.qr_code_base64) {
      const raw = String(payment.qr_code_base64);
      qrImg.src = raw.startsWith("data:") ? raw : `data:image/png;base64,${raw}`;
    } else {
      qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(payment.qr_code)}`;
    }
  }

  if (form) form.style.display = "none";
  if (manualArea) manualArea.style.display = "none";
  if (area) area.style.display = "block";
}

async function autoSendFreeTicketEmail(entry) {
  const cfg = hypeCfg();
  const response = await fetch(`${cfg.url}/functions/v1/send-ticket-email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": cfg.anonKey,
      "Authorization": `Bearer ${cfg.anonKey}`
    },
    body: JSON.stringify({
      action: "free_ticket_auto",
      ticket_id: Number(entry?.id || 0),
      qr_token: String(entry?.qr_token || "")
    })
  });

  let data = null;
  try { data = await response.json(); } catch (_) {}
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Não foi possível enviar o ingresso FREE por e-mail.");
  }
  return data || { ok: true };
}

function renderFreeEntry(entry) {
  // O ingresso FREE já está marcado Pago no banco; mostrar seu QR imediatamente.
  // Não depender da entrega por e-mail nem exigir uma segunda ação do comprador.
  window.__hypeTicketOpened = true;
  fillTicketCard(entry);
  const form = document.getElementById("ticketForm");
  const pixArea = document.getElementById("pixArea");
  const manualArea = document.getElementById("manualArea");
  const successArea = document.getElementById("paymentSuccessArea");
  const card = document.getElementById("ticketCard");
  if (form) form.style.display = "none";
  if (pixArea) pixArea.style.display = "none";
  if (manualArea) manualArea.style.display = "none";
  if (successArea) successArea.style.display = "none";
  if (card) {
    card.style.display = "block";
    requestAnimationFrame(() => card.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  const emailNotice = document.getElementById("ticketEmailNotice");
  if (emailNotice) emailNotice.textContent = "✅ Ingresso FREE confirmado! Este QR Code já é válido na portaria. Você pode tirar um print para apresentar com seu documento. Envio por e-mail em processamento.";
}

function hypeCheckoutStatusV261(message, error = false) {
  const form = document.getElementById("ticketForm");
  if (!form) return;
  let box = document.getElementById("hypeCheckoutStatusV261");
  if (!box) {
    box = document.createElement("div"); box.id = "hypeCheckoutStatusV261";
    box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite");
    box.style.cssText = "margin:12px 0;padding:12px;border-radius:10px;font-size:14px;font-weight:600;line-height:1.5";
    form.appendChild(box);
  }
  box.textContent = message; box.style.color = error ? "#ffbec9" : "#c9f7da";
  box.style.background = error ? "#3d1823" : "#153329"; box.hidden = !message;
}
async function createPixOrder(e) {
  e.preventDefault();
  if (HYPE.checkoutBusyV261) return;
  hypeCheckoutStatusV261("");

  // No checkout PIX, a confirmação de idade é obrigatória antes de gerar pedido.
  // Menores dependem da avaliação do responsável; não emitir PIX antecipado.
  const ageDeclaration = document.getElementById('clientAgeDeclaration');
  const minorCheckbox = document.getElementById('clientIsMinor');
  // Nova compra oficial: desmarcado = fluxo adulto; marcado = autorização, sem PIX.
  // Mantém a seleção antiga como compatibilidade nas outras páginas.
  if (!minorCheckbox && ageDeclaration && !ageDeclaration.value) {
    alert('Confirme se o ingresso será utilizado por maior ou menor de 18 anos.');
    ageDeclaration.focus();
    ageDeclaration.scrollIntoView({behavior:'smooth',block:'center'});
    return;
  }
  if (minorCheckbox?.checked || ageDeclaration?.value === 'menor') {
    const warning = document.getElementById('hypeMinorPurchaseWarning');
    if (warning) warning.hidden = false;
    alert('Antes de pagar o ingresso de um menor, o responsável deve preencher a autorização e a HYPE precisa analisar a admissão. O pagamento será tratado com a equipe após a análise.');
    warning?.scrollIntoView({behavior:'smooth',block:'center'});
    return;
  }

  const lot = currentSelectedLot();
  if (!lot) return alert("Escolha um ingresso disponível.");
  const state = hypeStatus(lot);
  if (!state.canBuy) return alert(`Este lote está ${state.label.toLowerCase()}.`);

  const name = document.getElementById("clientName")?.value.trim() || "";
  const phone = document.getElementById("clientPhone")?.value.trim() || "";
  const email = document.getElementById("clientEmail")?.value.trim() || "";
  const confirmation = document.getElementById("clientEmailConfirm");
  if (confirmation && email.toLowerCase() !== confirmation.value.trim().toLowerCase()) {
    alert("Os dois e-mails estão diferentes. Confira o endereço completo para receber seu ingresso com QR Code.");
    confirmation.focus();
    return;
  }
  const cpf = document.getElementById("clientCpf")?.value.trim() || "";
  const gender = document.getElementById("clientGender")?.value || "";

  if (!name) return alert("Informe seu nome completo.");
  if (normalizePhone(phone).length < 10) return alert("Informe um WhatsApp válido.");
  if (!validEmail(email)) return alert("Informe um e-mail válido.");

  const submit = document.querySelector('#ticketForm button[type="submit"]');
  const oldText = "GERAR PIX";
  HYPE.checkoutBusyV261 = true;
  if (submit) {
    submit.disabled = true;
    submit.textContent = "GERANDO PIX...";
  }

  try {
    const promoterCode = String(HYPE.promoterLinkCode || document.getElementById("clientPromoter")?.value || "").trim().toUpperCase();
    if (promoterCode) {
      hypeCheckoutStatusV261("Validando link do promoter...");
      const result = await hypeWithTimeout(sbRpc("public_promoter_link_status_v56", {p_code: promoterCode}), 10000, "Validação do promoter");
      const row = Array.isArray(result) ? result[0] : result;
      if (!row?.valid) throw new Error("Link de vendas inválido. Solicite o link oficial ao promoter.");
      HYPE.promoterLinkInvalid = false;
    }
    hypeCheckoutStatusV261("Criando seu pedido...");
    // Usa o RPC manual porque ele já grava o e-mail do cliente no ticket.
    // O pagamento, porém, é criado no Asaas logo em seguida.
    const checkoutKey = JSON.stringify([Number(lot.id), name, phone, email.toLowerCase(), cpf, gender, promoterCode]);
    const retry = HYPE.checkoutPendingV261;
    if (retry && retry.key !== checkoutKey) throw new Error("Já existe um pedido pendente nesta tela. Confira o pedido anterior antes de iniciar outro.");
    const rows = retry ? [retry.entry] : await sbRpc("create_manual_order_v16", {
      p_name: name,
      p_phone: phone,
      p_email: email,
      p_cpf: cpf,
      p_gender: gender,
      p_lot_id: Number(lot.id),
      p_coupon_code: null,
      p_promoter_code: promoterCode
    });

    const entry = Array.isArray(rows) ? rows[0] : rows;
    if (!entry?.id) throw new Error("Não foi possível criar o pedido.");
    HYPE.checkoutPendingV261 = {key: checkoutKey, entry};

    HYPE.currentEntryId = entry.id;
    HYPE.currentEntryCode = entry.ticket_code;
    window.__hypeCurrentManualEntry = entry;
    hypeOrderPaidV168=false;
    window.__hypeTicketOpened=false;
    hypeSaveClientOrderV168(entry);

    if (entry.payment_status === "Pago" && Number(entry.price || 0) <= 0) {
      renderFreeEntry(entry);
      HYPE.checkoutPendingV261 = null;
      try {
        const emailResult = await autoSendFreeTicketEmail(entry);
        const emailNotice = document.getElementById("ticketEmailNotice");
        if (emailNotice && (emailResult?.email_sent || emailResult?.already_sent)) {
          emailNotice.textContent = "✅ Ingresso FREE e QR Code liberados! O serviço aceitou o envio do e-mail, mas a entrega ainda não está confirmada. Salve este QR Code ou apresente seu documento na portaria.";
        }
        hypeNotify(`Ingresso ${entry.gender || gender || "FREE"} FREE ${entry.ticket_code} liberado e enviado por e-mail.`);
      } catch (emailErr) {
        console.warn("[HYPE][free-email]", emailErr);
        const emailNotice = document.getElementById("ticketEmailNotice");
        if (emailNotice) {
          emailNotice.textContent = "⚠️ O e-mail não pôde ser enviado agora, mas seu ingresso FREE e QR Code já estão liberados! Salve um print do QR Code ou apresente seu nome e documento na portaria.";
        }
        hypeNotify(`Ingresso ${entry.gender || gender || "FREE"} FREE ${entry.ticket_code} liberado.`);
      }
      return;
    }

    hypeCheckoutStatusV261("Pedido criado. Gerando o Pix...");
    const payment = await createAsaasPix(entry.id, entry.qr_token);
    window.__hypeCurrentPix = payment;
    hypeSaveClientOrderV168(entry,payment);
    renderAsaasPayment(entry, payment);
    HYPE.checkoutPendingV261 = null;
    document.getElementById("pixArea")?.scrollIntoView({behavior:"smooth",block:"start"});
    await refreshCurrentOrderStatus(false); // Caso webhook tenha confirmado durante a criação.
    hypeNotify(`PIX do pedido ${entry.ticket_code} gerado.`);
  } catch (err) {
    const msg = hypeUserMessage(err, "Não foi possível concluir. Confira sua conexão e tente novamente.");
    hypeCheckoutStatusV261(msg + (HYPE.checkoutPendingV261 ? " Seu pedido já foi criado; tente novamente nesta mesma tela, sem alterar os dados." : ""), true);
    console.warn("[HYPE][checkout]", err);
  } finally {
    HYPE.checkoutBusyV261 = false;
    if (submit) { submit.textContent = HYPE.checkoutPendingV261 ? "TENTAR GERAR PIX NOVAMENTE" : oldText; }
    updateClientTicketState();
  }
}

async function copyPixCode() {
  const value = document.getElementById("pixKeyText")?.textContent?.trim() || "";
  if (!value) return alert("PIX Copia e Cola não encontrado.");
  try {
    await navigator.clipboard.writeText(value);
    hypeNotify("PIX Copia e Cola copiado.");
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    hypeNotify("PIX Copia e Cola copiado.");
  }
}

/* Mantém compatibilidade com as páginas atuais */
async function generatePix(e) {
  // V27: cria o pedido e gera a cobrança PIX diretamente no Asaas.
  return createPixOrder(e);
}

function reopenOrderWhatsApp() {
  const entry = window.__hypeCurrentManualEntry;
  if (!entry) return alert("Pedido não encontrado nesta tela.");
  openOrderWhatsApp(entry);
}

// V168: preserva o pedido deste aparelho ao voltar do aplicativo do banco.
// O código fica apenas no navegador do comprador por até 24 horas, sem CPF/email.
const HYPE_CLIENT_ORDER_KEY_V168 = "hype_client_recent_order_v168";
function hypeSaveClientOrderV168(entry, pix = null) {
  const code=String(entry?.ticket_code||"").trim();
  if(!/^HYPE-[A-Z0-9]{6,24}$/i.test(code))return;
  const payload={
    id:Number(entry.id)||0, ticket_code:code,
    event_id:Number(entry.event_id)||0,
    price:Number(entry.price)||0,
    lot_name:String(entry.lot_name||"").slice(0,100),
    qr_code:String(pix?.qr_code||"").slice(0,1100),
    created:Date.now()
  };
  try{localStorage.setItem(HYPE_CLIENT_ORDER_KEY_V168,JSON.stringify(payload));}catch(_){}
}
function hypeGetClientOrderV168() {
  try{
    const item=JSON.parse(localStorage.getItem(HYPE_CLIENT_ORDER_KEY_V168)||"null");
    if(!item||!/^HYPE-[A-Z0-9]{6,24}$/i.test(String(item.ticket_code||""))||
       !Number.isFinite(Number(item.created))||Date.now()-Number(item.created)>24*60*60*1000||
       Number(item.created)>Date.now()+30000){localStorage.removeItem(HYPE_CLIENT_ORDER_KEY_V168);return null;}
    return item;
  }catch(_){return null;}
}
async function hypeRecoverClientOrderV168(inputCode=null) {
  const saved=inputCode?null:hypeGetClientOrderV168();
  // Link individual do Brevo: recuperar no banco sem gerar outro Pix ou ingresso.
  const linkedCode=inputCode?null:new URLSearchParams(location.search).get("ticket");
  const code=String(inputCode||linkedCode||saved?.ticket_code||"").trim().toUpperCase();
  if(!/^HYPE-[A-Z0-9]{6,24}$/.test(code))return false;
  // Não mostrar ingresso com dados locais: apenas após consulta do Supabase.
  const rows=await sbRpc("public_get_ticket",{p_code:code});
  const entry=Array.isArray(rows)?rows[0]:rows;
  if(!entry||String(entry.ticket_code||"").toUpperCase()!==code)throw Error("Pedido não encontrado. Confira o código.");
  HYPE.currentEntryCode=entry.ticket_code;
  HYPE.currentEntryId=entry.id;
  window.__hypeCurrentManualEntry={...(window.__hypeCurrentManualEntry||{}),...entry};
  hypeSaveClientOrderV168(entry,saved?.qr_code?{qr_code:saved.qr_code}:null);
  if(entry.payment_status==="Pago"){
    await refreshCurrentOrderStatus(false);
    const target=document.getElementById("paymentSuccessArea");
    if(target&&target.style.display!=="none")target.scrollIntoView({block:"center",behavior:"smooth"});
    return true;
  }
  // Se ainda estiver pendente, restaurar o Pix já gerado sem criar segunda cobrança.
  if(saved?.qr_code&&inputCode==null){
    renderAsaasPayment(entry,{qr_code:saved.qr_code});
    const status=document.getElementById("pixPaymentStatus");
    if(status)status.textContent="AGUARDANDO CONFIRMAÇÃO DO PIX";
  }else if(inputCode){
    hypeNotify("Pedido encontrado. Pagamento ainda não confirmado; não gere outro Pix.");
  }
  return false;
}
async function hypeFindOrderByCodeV168(){
  const input=document.getElementById("hypeFindOrderCodeV168");
  const code=String(input?.value||"").trim().toUpperCase();
  if(!/^HYPE-[A-Z0-9]{6,24}$/.test(code)){
    alert("Informe o código do pedido no formato HYPE-XXXXXXXXXX.");
    return;
  }
  const btn=document.getElementById("hypeFindOrderBtnV168");
  if(btn){btn.disabled=true;btn.textContent="CONSULTANDO PAGAMENTO...";}
  try{
    const paid=await hypeRecoverClientOrderV168(code);
    if(!paid)alert("Pedido localizado, mas ainda não consta como PAGO no Supabase. Se você já pagou, não pague novamente. Procure a Hype com o comprovante.");
  }catch(err){alert(hypeUserMessage(err,"Não foi possível consultar o ingresso."));}
  finally{if(btn){btn.disabled=false;btn.textContent="🔎 CONSULTAR MEU INGRESSO";}}
}

let hypeOrderCheckingV168=false;
let hypeOrderPaidV168=false;
async function refreshCurrentOrderStatus(showMessage = true) {
  const code = HYPE.currentEntryCode;
  if (!code||hypeOrderCheckingV168)return;
  hypeOrderCheckingV168=true;

  try {
    const rows = await sbRpc("public_get_ticket", { p_code: code });
    const entry = Array.isArray(rows) ? rows[0] : rows;
    if (!entry) return;

    const localOrder = window.__hypeCurrentManualEntry || {};
    const mergedEntry = {
      ...entry,
      email: entry.email || localOrder.email || "",
      qr_token: entry.qr_token || localOrder.qr_token || entry.ticket_code,
      email_sent: Boolean(entry.email_sent_at||entry.email_sent)
    };

    const statusEls = [
      document.getElementById("manualPaymentStatus"),
      document.getElementById("pixPaymentStatus")
    ].filter(Boolean);
    statusEls.forEach(statusEl => {
      statusEl.textContent = entry.payment_status === "Pago"
        ? (Number(entry.price || 0) <= 0 ? "INGRESSO FREE LIBERADO ✅" : "PAGAMENTO CONFIRMADO ✅")
        : entry.payment_status === "Cancelado"
          ? "PEDIDO CANCELADO"
          : "AGUARDANDO PAGAMENTO";
    });

    if (entry.payment_status === "Pago") {
      const firstConfirmation=!hypeOrderPaidV168;
      hypeOrderPaidV168=true;
      fillTicketCard(mergedEntry);

      const manualArea = document.getElementById("manualArea");
      const pixArea = document.getElementById("pixArea");
      const successArea = document.getElementById("paymentSuccessArea");
      const card = document.getElementById("ticketCard");

      if (manualArea) manualArea.style.display = "none";
      if (pixArea) pixArea.style.display = "none";

      // Depois do Pix confirmado, abrir o QR automaticamente como no ingresso FREE.
      const needsReveal = !window.__hypeTicketOpened || card?.style.display !== "block";
      window.__hypeTicketOpened = true;
      if (successArea) successArea.style.display = "none";
      if (card) card.style.display = "block";
      if (needsReveal && card) requestAnimationFrame(() => card.scrollIntoView({behavior:"smooth",block:"start"}));

      const successEmail = document.getElementById("paymentSuccessEmail");
      if (successEmail) {
        const isFreeConfirmed = Number(entry.price || 0) <= 0;
        successEmail.textContent = isFreeConfirmed
          ? "🎟️ FREE confirmado! Salve um print do QR e apresente documento na portaria."
          : "✅ PIX CONFIRMADO! Os e-mails estão apresentando falhas. Se não receber o QR, informe seu NOME COMPLETO na portaria e apresente DOCUMENTO COM FOTO; a equipe conferirá o pagamento no sistema. Não compre novamente.";
      }

      if (showMessage||firstConfirmation) hypeNotify(Number(entry.price || 0) <= 0 ? "Ingresso FREE liberado! QR exibido na tela." : "✅ PIX CONFIRMADO! Seu QR está disponível na tela.");
    } else if (showMessage) {
      hypeNotify("Pagamento ainda não foi confirmado.");
    }
  } catch (err) {
    console.warn("[HYPE][consulta compra] Falha em public_get_ticket",err);
    if (showMessage) alert(hypeUserMessage(err, "Não foi possível consultar o pedido. Tente novamente."));
  } finally {
    hypeOrderCheckingV168=false;
  }
}

function fillTicketCard(entry) {
  const set = (id, value) => { const el = document.getElementById(id); if (el) el.innerText = value ?? ""; };
  const localOrder = window.__hypeCurrentManualEntry || {};
  const customerEmail = entry.email || localOrder.email || "";

  set("tClientName", entry.customer_name);
  set("tClientPhone", entry.phone || localOrder.phone || "Não informado");
  set("tClientEmail", customerEmail || "E-mail informado na compra");
  set("tClientGender", entry.gender || localOrder.gender || "Não especificado");
  set("tTicketName", entry.lot_name || localOrder.lot_name || "");
  set("tTicketPrice", Number(entry.price || 0) <= 0 ? "FREE" : hypeFormatMoney(entry.price));
  set("tTicketStatus", entry.payment_status === "Pago" ? (Number(entry.price || 0) <= 0 ? "CONFIRMADO (FREE ✅)" : "CONFIRMADO (PAGO ✅)") : entry.payment_status === "Cancelado" ? "CANCELADO ❌" : "Pendente de Confirmação ADM");
  set("tTicketId", entry.ticket_code || `#${entry.id}`);

  // Aviso somente quando houver ingresso PAGO e valor positivo confirmado
  // pelo Supabase; nunca mostrar como liberado durante PIX pendente/cancelado.
  const fallbackNotice = document.getElementById("ticketEntryFallbackNotice");
  if (fallbackNotice) fallbackNotice.hidden = !(entry.payment_status === "Pago" && Number(entry.price || 0) > 0);

  const emailNotice = document.getElementById("ticketEmailNotice");
  if (emailNotice) {
    emailNotice.textContent = entry.payment_status === "Pago" && Number(entry.price || 0) > 0
      ? "📧 Os e-mails podem falhar ou atrasar. Se não receber o QR, informe seu nome completo e apresente documento com foto na portaria para conferência do pagamento. Não compre novamente."
      : "🎟️ Se tiver o QR Code, salve um print e apresente na portaria com documento.";
  }

  const qr = document.getElementById("ticketQrImg");
  if (qr) {
    const code=String(entry.qr_token||entry.ticket_code||"").trim();
    // Não regenerar o mesmo QR a cada segundo enquanto se verifica o Pix.
    if(qr.dataset.hypeRenderedCode===code && qr.getAttribute("src"))return;
    if(code) qr.dataset.hypeRenderedCode=code;
    if(code&&window.QRCode?.toDataURL){
      // Gerar QR localmente para o ingresso não depender do Gmail nem de um
      // site externo de QR Code quando a rede do cliente oscilar.
      window.QRCode.toDataURL(code,{width:260,margin:2,errorCorrectionLevel:"M"})
        .then(url=>{if(qr.isConnected)qr.src=url;})
        .catch(()=>{if(qr.isConnected)qr.src="https://api.qrserver.com/v1/create-qr-code/?size=240x240&data="+encodeURIComponent(code);});
    }else if(code)qr.src="https://api.qrserver.com/v1/create-qr-code/?size=240x240&data="+encodeURIComponent(code);
  }
}

async function openPaidTicket() {
  // Nunca abrir QR usando só o estado do navegador: confirmar pagamento no banco.
  if(!HYPE.currentEntryCode){
    alert("Pedido não encontrado nesta aba. Pesquise o código no campo CONSULTAR INGRESSO.");
    return;
  }
  const btn=document.getElementById("hypeOpenPaidTicketBtn");
  if(btn){btn.disabled=true;btn.textContent="VERIFICANDO INGRESSO...";}
  try {
    const rows=await sbRpc("public_get_ticket",{p_code:HYPE.currentEntryCode});
    const entry=Array.isArray(rows)?rows[0]:rows;
    if(!entry||entry.payment_status!=="Pago"){
      alert("Pagamento ainda não consta como confirmado. Não faça outro Pix. Verifique novamente em instantes.");
      return;
    }
    fillTicketCard({...entry,qr_token:entry.qr_token||window.__hypeCurrentManualEntry?.qr_token||entry.ticket_code});
    window.__hypeTicketOpened = true;
    const successArea=document.getElementById("paymentSuccessArea");
    const card=document.getElementById("ticketCard");
    if(successArea)successArea.style.display="none";
    if(card)card.style.display="block";
    requestAnimationFrame(()=>card?.scrollIntoView({behavior:"smooth",block:"start"}));
  }catch(err){alert(hypeUserMessage(err,"Não foi possível confirmar o ingresso. Tente novamente."));}
  finally{if(btn){btn.disabled=false;btn.textContent="🎟️ ACESSAR MEU INGRESSO";}}
}

async function showTicketCard() {
  if (!HYPE.currentEntryId) return;
  try {
    const codeEl = document.getElementById("tTicketId");
    const currentCode = codeEl?.innerText || "";
    let entry;
    if (currentCode) {
      const rows = await sbRpc("public_get_ticket", { p_code: currentCode });
      entry = Array.isArray(rows) ? rows[0] : rows;
    }
    if (entry) fillTicketCard({ ...entry, lot_name: entry.lot_name });
    document.getElementById("pixArea").style.display = "none";
    document.getElementById("ticketCard").style.display = "block";
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível abrir o ingresso."));
  }
}

/* ========================= ADMIN ========================= */

async function loadAdminEvents() {
  // Sempre começa com os eventos públicos já carregados. Assim o painel nunca fica
  // preso em “Carregando...” se a RPC administrativa estiver lenta ou ausente.
  const publicFallback = Array.isArray(HYPE.events) ? [...HYPE.events] : [];
  HYPE.adminEvents = publicFallback;

  if (!HYPE.user || !HYPE.pass || !["admin","gerente"].includes(HYPE.role)) {
    return HYPE.adminEvents;
  }

  try {
    const rows = await hypeWithTimeout(
      (async () => {
        try {
          return await sbRpc("staff_list_events_v13", {
            p_username: HYPE.user,
            p_password: HYPE.pass
          });
        } catch (_) {
          return await sbRpc("staff_list_events", {
            p_username: HYPE.user,
            p_password: HYPE.pass
          });
        }
      })(),
      8000,
      "Carregamento dos eventos"
    );
    if (Array.isArray(rows) && rows.length) HYPE.adminEvents = rows;
  } catch (err) {
    console.warn("[HYPE][staff_list_events] usando fallback público:", err);
  }

  if (!HYPE.selectedEventId || !HYPE.adminEvents.some(e => Number(e.id) === Number(HYPE.selectedEventId))) {
    const firstActive = HYPE.adminEvents.find(e => e.active !== false) || HYPE.adminEvents[0];
    HYPE.selectedEventId = firstActive?.id || null;
  }

  return HYPE.adminEvents;
}

async function loadAdminLots(eventId = HYPE.selectedEventId) {
  if (!eventId) {
    HYPE.lots = [];
    return HYPE.lots;
  }
  const rows = await hypeWithTimeout(
    sbRpc("staff_list_lots_v16", {
      p_username: HYPE.user,
      p_password: HYPE.pass,
      p_event_id: Number(eventId)
    }),
    8000,
    "Carregamento das categorias"
  );
  let rules = [];
  try {
    rules = await sbRpc("staff_lot_free_rules_v38", {
      p_username:HYPE.user,
      p_password:HYPE.pass,
      p_event_id:Number(eventId)
    });
  } catch (_) {
    rules = [];
  }
  HYPE.lots = hypeMergeFreeRulesV38(Array.isArray(rows) ? rows : [], rules);
  return HYPE.lots;
}

function adminEventDateLabel(e) {
  if (!e?.event_date) return "Data a definir";
  const d = new Date(`${e.event_date}T12:00:00`);
  return d.toLocaleDateString("pt-BR", {weekday:"short",day:"2-digit",month:"2-digit",year:"numeric"}).replace(".", "");
}


// HYPE V200: próxima festa (não a data mais distante), respeitando a madrugada.
 // Preserva o histórico dos eventos e não altera vendas ou ingressos.
function hypeActiveEventIdV171() {
  const records = new Map();
  // Lista administrativa tem prioridade sobre versões públicas do mesmo evento.
  for (const e of [...(HYPE.events || []), ...(HYPE.adminEvents || [])]) {
    if (e && Number(e.id)) records.set(Number(e.id), e);
  }
  const active = [...records.values()].filter(e => e.active !== false && /^\d{4}-\d{2}-\d{2}$/.test(String(e.event_date || "").slice(0, 10)));
  const now = hypeSaoPauloNowPartsV37();
  const available = active.filter(e => {
    const day = String(e.event_date).slice(0, 10);
    return day >= now.date ||
      (hypeAddDaysToDateKeyV37(day, 1) === now.date && now.minutes < 8 * 60);
  }).sort((a,b) => String(a.event_date).localeCompare(String(b.event_date)) || Number(a.sort_order||0)-Number(b.sort_order||0));
  if (available.length) return Number(available[0].id);
  // Sem evento ativo e atual/futuro: jamais reutilizar uma festa arquivada.
  // O histórico continua disponível somente após o clique explícito.
  return 0;
}

function hypeTicketEventNameV200(eventId) {
  const all = [...(HYPE.adminEvents||[]), ...(HYPE.events||[])];
  const selected=all.find(e => Number(e.id)===Number(eventId));
  return selected?.name ? String(selected.name) : 'festa atual';
}

async function hypeToggleClientHistoryV171() {
  const previous=Boolean(HYPE.showClientHistoryV171);
  HYPE.showClientHistoryV171=!previous;
  const button=document.getElementById("hypeHistoryTicketsToggleV171");
  if(button){button.disabled=true;button.textContent=HYPE.showClientHistoryV171?"CARREGANDO HISTÓRICO...":"VOLTANDO À FESTA ATUAL...";}
  try{
    await loadStaffTickets(document.getElementById("searchInput")?.value || "");
    renderClientsTable();
    renderV16Dashboard();
  }catch(error){
    HYPE.showClientHistoryV171=previous;
    alert(hypeUserMessage(error,"Não foi possível carregar os ingressos."));
    renderClientsTable();
  }finally{
    if(button)button.disabled=false;
  }
}
function hypeToggleArchivedEventsV171() {
  HYPE.showArchivedEventsV171=!Boolean(HYPE.showArchivedEventsV171);
  renderAdminEvents();
}
async function hypeDeleteEventSafeV171(eventId) {
  if(HYPE.role!=="admin")return alert("Somente o Admin pode excluir eventos.");
  const id=Number(eventId);
  const item=(HYPE.adminEvents||[]).find(e=>Number(e.id)===id);
  if(!id||!item)return alert("Evento não encontrado.");
  if(!confirm("Excluir definitivamente o evento "+(item.name||"#"+id)+"?\n\nSomente eventos SEM ingressos e SEM histórico podem ser excluídos. Eventos com registros serão protegidos."))return;
  try{
    await sbRpc("staff_delete_event_safe_v171",{
      p_username:HYPE.user,p_password:HYPE.pass,p_event_id:id
    });
    HYPE.adminEditingEventId=null;
    await loadPublicState();
    await loadAdminEvents();
    HYPE.selectedEventId=hypeActiveEventIdV171()||HYPE.adminEvents?.[0]?.id||null;
    if(HYPE.selectedEventId)await loadAdminLots(HYPE.selectedEventId).catch(()=>{});
    renderAdminEvents();
    renderConfigTickets();
    renderClientsTable();
    renderV16Dashboard();
    hypeNotify("Evento sem histórico excluído com segurança.");
  }catch(error){
    alert(hypeUserMessage(error,"Não foi possível excluir: há registros que precisam ser preservados."));
  }
}

function renderAdminEvents() {
  const listEl = document.getElementById("adminEventsList");
  if (!listEl) return;

  const events = HYPE.adminEvents || HYPE.events || [];
  const showingArchived=Boolean(HYPE.showArchivedEventsV171);
  const operational=hypeVisibleOperationalEventsV202(events);
  const operationalIds=new Set(operational.map(e=>Number(e.id)));
  const visibleEvents=showingArchived?events:operational;
  const archivedCount=events.filter(e=>!operationalIds.has(Number(e.id))).length;
  const archiveToggle=archivedCount
    ? '<div style="grid-column:1/-1;padding:6px 0 13px"><button class="btn-action" onclick="hypeToggleArchivedEventsV171()">'+
      (showingArchived?'OCULTAR FESTAS ANTERIORES':'VER '+archivedCount+' FESTA(S) ANTERIOR(ES)')+'</button></div>'
    : '';
  const selected = events.find(e => Number(e.id) === Number(HYPE.selectedEventId));
  const selectedName = document.getElementById("adminSelectedEventName");
  if (selectedName) selectedName.textContent = selected
    ? `${selected.name || "Evento"}${selected.event_date ? ` • ${adminEventDateLabel(selected)}` : ""}`
    : (events.length ? "Selecione um evento" : "Nenhum evento cadastrado");

  if (!["admin","gerente"].includes(HYPE.role)) {
    listEl.innerHTML = `<div class="admin-event-empty">Seu perfil não pode criar ou editar eventos.</div>`;
    return;
  }

  if (!events.length) {
    listEl.innerHTML = `<div class="admin-event-empty">Nenhum evento cadastrado. Clique em <b>+ NOVO EVENTO</b>.</div>`;
  } else {
    listEl.innerHTML = archiveToggle+visibleEvents.map(e => {
      const selected = Number(e.id) === Number(HYPE.selectedEventId);
      const active = e.active !== false;
      return `
        <div class="admin-event-card ${selected ? "selected" : ""}">
          <div class="admin-event-card-main">
            <div>
              <span class="admin-event-state ${active ? "on" : "off"}">${active ? "ATIVO" : "INATIVO"}</span>
              <span class="admin-event-color-dot" style="background:${hypeNormalizeHexColor(e.theme_color, "#D8D8DC")}"></span>
              <strong>${hypeEscape(e.artist_name || e.name || "Evento HYPE")}</strong>
              <small>${hypeEscape(e.name || "Evento HYPE")} • ${hypeEscape(adminEventDateLabel(e))}${e.venue ? ` • ${hypeEscape(e.venue)}` : ""}</small>
            </div>
          </div>
          <div class="admin-event-actions">
            <button class="btn-action" onclick="selectAdminEvent(${Number(e.id)})">${selected ? "✓ LOTES DESTE EVENTO" : "VER LOTES"}</button>
            <button class="btn-action" onclick="openAdminEventEditor(${Number(e.id)})">EDITAR</button>
            ${HYPE.role==="admin"?`<button class="btn-action btn-del" onclick="hypeDeleteEventSafeV171(${Number(e.id)})">EXCLUIR</button>`:""}
          </div>
        </div>`;
    }).join("");
  }

}

async function selectAdminEvent(eventId) {
  HYPE.selectedEventId = Number(eventId);
  HYPE.event = (HYPE.adminEvents || []).find(e => Number(e.id) === Number(eventId)) || null;
  try {
    await loadAdminLots(eventId);
    renderAdminEvents();
    renderConfigTickets();
    await loadV16AdminData().catch(() => {});
    renderV16Dashboard();
    if (typeof window.loadRaffleV18 === "function") window.loadRaffleV18().catch?.(() => {});
    document.getElementById("lotsAdminPanel")?.scrollIntoView({behavior:"smooth",block:"start"});
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível carregar os ingressos deste evento."));
  }
}

function resetAdminEventImagePreview(src = "") {
  HYPE.adminEventImageData = src || "";
  const img = document.getElementById("adminEventPreviewImg");
  if (!img) return;
  if (src) {
    img.src = src;
    img.style.display = "block";
  } else {
    img.removeAttribute("src");
    img.style.display = "none";
  }
}

function openAdminEventEditor(eventId = null) {
  if (!["admin","gerente"].includes(HYPE.role)) return alert("Sem permissão.");
  const editor = document.getElementById("adminEventEditor");
  if (!editor) return;
  const e = eventId ? (HYPE.adminEvents || []).find(x => Number(x.id) === Number(eventId)) : null;

  HYPE.adminEditingEventId = e?.id || null;
  const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value ?? ""; };
  set("adminEventName", e?.name || "");
  set("adminEventArtist", e?.artist_name || "");
  set("adminEventDate", e?.event_date || "");
  set("adminEventOpening", e?.opening_time ? String(e.opening_time).slice(0,5) : "");
  set("adminEventClosing", e?.closing_time ? String(e.closing_time).slice(0,5) : "");
  set("adminEventVenue", e?.venue || "");
  set("adminEventDescription", e?.description || "");
  set("adminEventSort", e?.sort_order ?? (HYPE.adminEvents?.length || 0) + 1);
  const startColor = hypeNormalizeHexColor(e?.theme_color, "#D8D8DC");
  set("adminEventThemeHex", startColor);
  const picker = document.getElementById("adminEventThemeColor");
  if (picker) picker.value = startColor.toLowerCase();
  const themePreview = document.getElementById("adminEventThemePreview");
  if (themePreview) themePreview.style.background = startColor;
  const active = document.getElementById("adminEventActive");
  if (active) active.checked = e ? e.active !== false : true;
  const title = document.getElementById("adminEventEditorTitle");
  if (title) title.textContent = e ? "EDITAR EVENTO" : "NOVO EVENTO";
  const file = document.getElementById("adminEventImageFile");
  if (file) file.value = "";
  resetAdminEventImagePreview(e?.cover_image || "");
  editor.style.display = "block";
  editor.scrollIntoView({behavior:"smooth",block:"center"});
  if (e?.cover_image && !hypeNormalizeHexColor(e?.theme_color)) {
    setTimeout(() => hypeAutoThemeFromAdminCover(false), 60);
  }
}

function closeAdminEventEditor() {
  const editor = document.getElementById("adminEventEditor");
  if (editor) editor.style.display = "none";
  HYPE.adminEditingEventId = null;
  HYPE.adminEventImageData = "";
}

function previewAdminEventImage(input) {
  const file = input?.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) return alert("Escolha uma imagem válida.");
  if (file.size > 8 * 1024 * 1024) return alert("A imagem deve ter no máximo 8 MB.");

  const reader = new FileReader();
  reader.onload = () => {
    const original = new Image();
    original.onload = () => {
      const maxW = 1400, maxH = 1400;
      const scale = Math.min(1, maxW / original.width, maxH / original.height);
      const w = Math.max(1, Math.round(original.width * scale));
      const h = Math.max(1, Math.round(original.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(original, 0, 0, w, h);
      const data = canvas.toDataURL("image/jpeg", 0.80);
      resetAdminEventImagePreview(data);
      hypeAutoThemeFromAdminCover(false).catch(() => {});
    };
    original.src = reader.result;
  };
  reader.readAsDataURL(file);
}

async function saveAdminEvent() {
  if (!["admin","gerente"].includes(HYPE.role)) return alert("Sem permissão.");
  const val = id => document.getElementById(id)?.value?.trim?.() || document.getElementById(id)?.value || "";
  const name = val("adminEventName");
  if (!name) return alert("Informe o nome do evento.");

  const btn = document.getElementById("saveAdminEventBtn");
  if (btn) { btn.disabled = true; btn.textContent = "SALVANDO..."; }
  try {
    const baseEventParams = {
      p_username: HYPE.user,
      p_password: HYPE.pass,
      p_event_id: HYPE.adminEditingEventId ? Number(HYPE.adminEditingEventId) : null,
      p_name: name,
      p_artist_name: val("adminEventArtist"),
      p_event_date: val("adminEventDate") || null,
      p_opening_time: val("adminEventOpening") || null,
      p_closing_time: val("adminEventClosing") || null,
      p_venue: val("adminEventVenue"),
      p_description: val("adminEventDescription"),
      p_cover_image: HYPE.adminEventImageData || "",
      p_active: document.getElementById("adminEventActive")?.checked !== false,
      p_sort_order: Number(val("adminEventSort") || 0)
    };
    let saved;
    try {
      saved = await sbRpc("staff_save_event_v13", {
        ...baseEventParams,
        p_theme_color: hypeNormalizeHexColor(val("adminEventThemeHex"), "#D8D8DC")
      });
    } catch (v13Error) {
      const missingFunction = /staff_save_event_v13|schema cache|function/i.test(String(v13Error?.message || ""));
      if (!missingFunction) throw v13Error;
      saved = await sbRpc("staff_save_event_v2", baseEventParams);
      hypeNotify("Evento salvo. Rode o SQL da V13 para gravar a cor personalizada.");
    }

    const eventSaved = Array.isArray(saved) ? saved[0] : saved;
    if (eventSaved?.id) HYPE.selectedEventId = Number(eventSaved.id);
    await loadPublicState();
    await loadAdminEvents();
    if (HYPE.selectedEventId) await loadAdminLots(HYPE.selectedEventId);
    renderAdminEvents();
    renderConfigTickets();
    closeAdminEventEditor();
    hypeNotify("Evento salvo e publicado.");
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível salvar o evento."));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "SALVAR EVENTO"; }
  }
}

async function initAdmin(fromLogin = false) {
  if (!fromLogin && !(await requireLogin("admin"))) { showLogin(); return; }
  if (!["admin","gerente","caixa"].includes(HYPE.role)) {
    sessionClear();
    showLogin();
    return;
  }
  hideLogin();
  applyStaffRoleUI();
  try {
    await loadPublicState();
    await loadStaffTickets("");
    if (["admin","gerente"].includes(HYPE.role)) {
      await loadAdminEvents();
      // Mostra o evento imediatamente, antes de buscar os lotes.
      renderAdminEvents();
      if (HYPE.selectedEventId) {
        try {
          await loadAdminLots(HYPE.selectedEventId);
        } catch (lotErr) {
          console.warn("[HYPE][public_lots_by_event]", lotErr);
          HYPE.lots = [];
          const lotTarget = document.getElementById("ticketConfigList");
          if (lotTarget) lotTarget.innerHTML = `<div class="empty-lots">Não foi possível carregar os lotes. Use ↻ ATUALIZAR e tente novamente.<br><small>${hypeEscape(lotErr.message || "Erro ao carregar lotes")}</small></div>`;
        }
      }
    }

    // O link público da lista pode apontar para outro evento que o padrão do Admin.
    // Recarrega as configurações depois do login para alinhar a lista manual e a Portaria.
    try { await window.HypeV49Registration?.loadListSettings?.(); } catch (listErr) { console.warn("[HYPE][lista pública]", listErr); }

    renderAdminEvents();
    renderConfigTickets();
    renderClientsTable();
    await loadV16AdminData().catch(err => console.warn("[HYPE][V16 admin]", err));
    renderV16Dashboard();
    const pix = document.getElementById("pixKeyInput");
    if (pix) pix.value = HYPE.pixKey || "";
    if (typeof window.hypeV18AdminInit === "function") await window.hypeV18AdminInit();
    startAdminTicker();

    clearInterval(HYPE.refreshTimer);
    HYPE.refreshTimer = setInterval(async () => {
      try {
        if (document.hidden || hypeAutoSyncEditing() || HYPE.showClientHistoryV171) return;
        const before = hypeAdminPeopleSignatureV91();
        await loadStaffTickets(document.getElementById("searchInput")?.value || "");
        const after = hypeAdminPeopleSignatureV91();
        if (before !== after) {
          renderClientsTable();
          renderV16Dashboard();
        }
      } catch (_) {}
    }, 6000);
  } catch (err) {
    const status = document.getElementById("adminOrdersStatus");
    if (status) {
      status.textContent = hypeUserMessage(err, "Não foi possível carregar o Admin. Verifique sua conexão e tente novamente.");
      status.className = "admin-sync-status error";
    }
    alert(hypeUserMessage(err, "Não foi possível carregar o Admin."));
  }
}

function renderConfigTickets() {
  const target = document.getElementById("ticketConfigList");
  if (!target) return;
  if (!["admin","gerente"].includes(HYPE.role)) {
    target.innerHTML = `<div class="info-note">Seu perfil não pode alterar categorias.</div>`;
    return;
  }

  const selected = (HYPE.adminEvents || HYPE.events || []).find(e => Number(e.id) === Number(HYPE.selectedEventId));
  const selectedName = document.getElementById("adminSelectedEventName");
  if (selectedName) selectedName.textContent = selected ? `${selected.name || "Evento"}${selected.event_date ? ` • ${adminEventDateLabel(selected)}` : ""}` : "Nenhum evento selecionado";

  if (!HYPE.selectedEventId) {
    target.innerHTML = `<div class="empty-lots">Crie ou selecione um evento primeiro.</div>`;
    return;
  }

  if (!(HYPE.lots || []).length) {
    target.innerHTML = `<div class="empty-lots">Este evento ainda não tem categorias. Use o formulário acima para criar Pista, VIP, Camarote ou outra categoria.</div>`;
    return;
  }

  target.innerHTML = (HYPE.lots || []).map((t, i) => `
    <div class="ticket-admin-card">
      <div class="ticket-admin-head"><strong>${hypeEscape(t.sector || t.name)}</strong><span data-admin-status="${i}" class="schedule-badge ${t.active === false ? "expired" : hypeStatus(t).code === "active" ? "active" : hypeStatus(t).code === "upcoming" ? "upcoming" : "expired"}">${t.active === false ? "INATIVO" : hypeEscape(hypeStatus(t).label)}</span></div>
      <div class="ticket-admin-grid ticket-admin-grid-wide">
        <div class="form-group"><label>Nome do lote</label><input id="tName_${i}" value="${hypeEscape(t.name)}"></div>
        <div class="form-group"><label>Categoria / Setor</label><input id="tSector_${i}" value="${hypeEscape(t.sector || "")}" placeholder="Pista / VIP / Camarote"></div>
        <div class="form-group"><label>Preço Feminino <small style="color:var(--green)">0 = FREE</small></label><div style="display:grid;grid-template-columns:1fr auto;gap:6px"><input id="tPriceFemale_${i}" type="number" step="0.01" min="0" value="${Number(t.price_female ?? t.price ?? 0).toFixed(2)}"><button type="button" class="btn-action" onclick="document.getElementById('tPriceFemale_${i}').value='0'">♀ FREE</button></div></div>
        <div class="form-group"><label>Preço Masculino <small style="color:var(--green)">0 = FREE</small></label><div style="display:grid;grid-template-columns:1fr auto;gap:6px"><input id="tPriceMale_${i}" type="number" step="0.01" min="0" value="${Number(t.price_male ?? t.price ?? 0).toFixed(2)}"><button type="button" class="btn-action" onclick="document.getElementById('tPriceMale_${i}').value='0'">♂ FREE</button></div></div>
        <div class="form-group"><label>Quantidade</label><input id="tQty_${i}" type="number" min="0" value="${Number(t.quantity_total || 0)}"></div>
        <div class="form-group"><label>Início</label><input id="tStart_${i}" type="datetime-local" value="${toDateTimeLocal(t.starts_at)}"></div>
        <div class="form-group"><label>Expiração</label><input id="tEnd_${i}" type="datetime-local" value="${toDateTimeLocal(t.ends_at)}"></div>
        <div class="form-group"><label>♀ Feminino FREE até <small style="color:var(--green)">opcional</small></label><input id="tFemaleFreeUntil_${i}" type="datetime-local" value="${toDateTimeLocal(t.female_free_until)}"><small style="display:block;color:var(--muted);font-size:9px;margin-top:5px">Até esse horário o feminino fica FREE. Depois volta ao preço feminino acima.</small></div>
        <div class="form-group"><label>♂ Masculino FREE até <small style="color:var(--green)">opcional</small></label><input id="tMaleFreeUntil_${i}" type="datetime-local" value="${toDateTimeLocal(t.male_free_until)}"><small style="display:block;color:var(--muted);font-size:9px;margin-top:5px">Até esse horário o masculino fica FREE. Depois volta ao preço masculino acima.</small></div>
        <div class="form-group"><label>Status</label><select id="tActive_${i}"><option value="true" ${t.active !== false ? "selected" : ""}>ATIVO</option><option value="false" ${t.active === false ? "selected" : ""}>INATIVO</option></select></div>
        <div class="form-group"><label>Lote automático</label><select id="tAuto_${i}"><option value="false" ${!t.auto_sequence ? "selected" : ""}>NÃO</option><option value="true" ${t.auto_sequence ? "selected" : ""}>SIM</option></select></div>
      </div>
      <div class="ticket-admin-preview"><span>Feminino: <b>${hypeGenderFreeUntilActiveV407(t, "Feminino") ? "FREE AGORA" : hypePriceLabel(t.price_female ?? t.price)}</b>${hypeGenderFreeUntilActiveV407(t, "Feminino") ? `<small class="v38-free-until-note">FREE até ${hypeEscape(hypeGenderFreeUntilLabelV407(t, "Feminino"))}</small>` : ""}</span><span>Masculino: <b>${hypeGenderFreeUntilActiveV407(t, "Masculino") ? "FREE AGORA" : hypePriceLabel(t.price_male ?? t.price)}</b>${hypeGenderFreeUntilActiveV407(t, "Masculino") ? `<small class="v38-free-until-note">FREE até ${hypeEscape(hypeGenderFreeUntilLabelV407(t, "Masculino"))}</small>` : ""}</span><span>Vendidos: <b>${Number(t.quantity_sold || 0)}</b></span><span>Disponíveis: <b>${t.quantity_total ? Math.max(0, Number(t.quantity_available || 0)) : "∞"}</b></span><span>Auto: <b>${t.auto_sequence ? (t.auto_locked ? "AGUARDANDO" : "LIBERADO") : "NÃO"}</b></span><span data-admin-countdown="${i}">${t.active === false ? "Categoria oculta no site" : hypeEscape(hypeCountdownText(t))}</span></div>
      <div class="ticket-admin-actions"><button class="btn-action" onclick="updateTicket(${i})">SALVAR CATEGORIA</button><button class="btn-action" onclick="clearTicketSchedule(${i})">REMOVER HORÁRIOS</button></div>
    </div>`).join("");
}

function toDateTimeLocal(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const p = n => String(n).padStart(2,"0");
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fromDateTimeLocal(value) { return value ? new Date(value).toISOString() : null; }

async function createAdminLot() {
  if (!HYPE.selectedEventId) return alert("Selecione um evento primeiro.");
  const name = document.getElementById("newLotName")?.value.trim() || "1º Lote";
  const sector = document.getElementById("newLotSector")?.value.trim() || "Pista";
  const priceFemale = Number(document.getElementById("newLotPriceFemale")?.value || 0);
  const priceMale = Number(document.getElementById("newLotPriceMale")?.value || 0);
  const qty = Number(document.getElementById("newLotQty")?.value || 0);
  const startAt = fromDateTimeLocal(document.getElementById("newLotStart")?.value || "");
  const endAt = fromDateTimeLocal(document.getElementById("newLotEnd")?.value || "");
  const femaleFreeUntil = fromDateTimeLocal(document.getElementById("newLotFemaleFreeUntil")?.value || "");
  const maleFreeUntil = fromDateTimeLocal(document.getElementById("newLotMaleFreeUntil")?.value || "");
  const active = (document.getElementById("newLotActive")?.value || "true") === "true";
  const autoSequence = (document.getElementById("newLotAutoSequence")?.value || "false") === "true";
  if (!sector) return alert("Informe a categoria/setor.");
  if (priceFemale < 0 || priceMale < 0) return alert("Informe valores válidos.");

  try {
    const savedLot = await sbRpc("staff_upsert_lot_v16", {
      p_username: HYPE.user,
      p_password: HYPE.pass,
      p_event_id: Number(HYPE.selectedEventId),
      p_id: 0,
      p_name: name,
      p_sector: sector,
      p_price_female: priceFemale,
      p_price_male: priceMale,
      p_quantity_total: qty,
      p_starts_at: startAt,
      p_ends_at: endAt,
      p_active: active,
      p_sort_order: (HYPE.lots?.length || 0) + 1,
      p_auto_sequence: autoSequence
    });
    const savedRow = Array.isArray(savedLot) ? savedLot[0] : savedLot;
    if (savedRow?.id) {
      await sbRpc("staff_set_lot_free_until_v38", {
        p_username:HYPE.user,
        p_password:HYPE.pass,
        p_lot_id:Number(savedRow.id),
        p_female_free_until:femaleFreeUntil,
        p_male_free_until:maleFreeUntil
      });
    }
    ["newLotName","newLotSector","newLotPriceFemale","newLotPriceMale","newLotQty","newLotStart","newLotEnd","newLotFemaleFreeUntil","newLotMaleFreeUntil"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
    const a = document.getElementById("newLotActive"); if (a) a.value = "true";
    const au = document.getElementById("newLotAutoSequence"); if (au) au.value = "false";
    await loadAdminLots(HYPE.selectedEventId);
    renderConfigTickets();
    hypeNotify("Categoria criada para o evento selecionado.");
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível salvar a categoria."));
  }
}

async function updateTicket(index) {
  const t = HYPE.lots[index];
  if (!t || !HYPE.selectedEventId) return;
  try {
    const name = document.getElementById(`tName_${index}`).value.trim() || "1º Lote";
    const sector = document.getElementById(`tSector_${index}`).value.trim();
    const priceFemale = Number(document.getElementById(`tPriceFemale_${index}`).value);
    const priceMale = Number(document.getElementById(`tPriceMale_${index}`).value);
    const qty = Number(document.getElementById(`tQty_${index}`).value);
    const startAt = fromDateTimeLocal(document.getElementById(`tStart_${index}`).value);
    const endAt = fromDateTimeLocal(document.getElementById(`tEnd_${index}`).value);
    const femaleFreeUntil = fromDateTimeLocal(document.getElementById(`tFemaleFreeUntil_${index}`)?.value || "");
    const maleFreeUntil = fromDateTimeLocal(document.getElementById(`tMaleFreeUntil_${index}`)?.value || "");
    const active = document.getElementById(`tActive_${index}`).value === "true";
    const autoSequence = document.getElementById(`tAuto_${index}`)?.value === "true";
    await sbRpc("staff_upsert_lot_v16", {
      p_username:HYPE.user,p_password:HYPE.pass,p_event_id:Number(HYPE.selectedEventId),p_id:t.id,
      p_name:name,p_sector:sector,p_price_female:priceFemale,p_price_male:priceMale,p_quantity_total:qty,p_starts_at:startAt,p_ends_at:endAt,p_active:active,p_sort_order:index+1,p_auto_sequence:autoSequence
    });
    await sbRpc("staff_set_lot_free_until_v38", {
      p_username:HYPE.user,
      p_password:HYPE.pass,
      p_lot_id:Number(t.id),
      p_female_free_until:femaleFreeUntil,
      p_male_free_until:maleFreeUntil
    });
    await loadAdminLots(HYPE.selectedEventId);
    renderConfigTickets();
    hypeNotify("Categoria atualizada.");
  } catch (err) { alert(hypeUserMessage(err, "Não foi possível atualizar a categoria.")); }
}

async function clearTicketSchedule(index) {
  const t = HYPE.lots[index];
  if (!t || !HYPE.selectedEventId) return;
  try {
    await sbRpc("staff_upsert_lot_v16", {
      p_username:HYPE.user,p_password:HYPE.pass,p_event_id:Number(HYPE.selectedEventId),p_id:t.id,
      p_name:t.name,p_sector:t.sector,p_price_female:Number(t.price_female ?? t.price ?? 0),p_price_male:Number(t.price_male ?? t.price ?? 0),p_quantity_total:Number(t.quantity_total),p_starts_at:null,p_ends_at:null,p_active:t.active !== false,p_sort_order:index+1,p_auto_sequence:Boolean(t.auto_sequence)
    });
    await sbRpc("staff_set_lot_free_until_v38", {
      p_username:HYPE.user,
      p_password:HYPE.pass,
      p_lot_id:Number(t.id),
      p_female_free_until:null,
      p_male_free_until:null
    }).catch(()=>{});
    await loadAdminLots(HYPE.selectedEventId);
    renderConfigTickets();
    hypeNotify("Horários removidos.");
  } catch (err) { alert(hypeUserMessage(err, "Não foi possível remover os horários.")); }
}

async function savePixKey() {
  try {
    const key = document.getElementById("pixKeyInput")?.value.trim() || "";
    await sbRpc("staff_save_pix", {p_username:HYPE.user,p_password:HYPE.pass,p_pix:key});
    HYPE.pixKey = key; hypeNotify("Chave PIX atualizada.");
  } catch (err) { alert(hypeUserMessage(err, "Não foi possível salvar a chave PIX.")); }
}

/* HYPE V271 — atalhos de ingressos APROVADOS, sem alterar o visual ou pagamentos */
function hypeApprovedTicketRecordV271(id) {
  const ticket=(HYPE.tickets||[]).find(t=>Number(t.id)===Number(id));
  if(!ticket||String(ticket.payment_status)!=="Pago")return null;
  if(!/^HYPE-[A-Z0-9]{6,24}$/i.test(String(ticket.ticket_code||"")))return null;
  return ticket;
}
function hypeApprovedTicketUrlV271(ticket) {
  return "https://hypeloungeclub.com.br/cliente.html?ticket="+
    encodeURIComponent(String(ticket.ticket_code).trim().toUpperCase());
}
function hypeApprovedWhatsappNumberV271(raw) {
  const digits=String(raw||"").replace(/\D/g,"");
  const local=digits.startsWith("55")&&(digits.length===12||digits.length===13)?digits.slice(2):digits;
  if(!/^[1-9]\d(?:9\d{8}|\d{8})$/.test(local))return "";
  return "55"+local;
}
async function hypeCopyApprovedTicketLinkV271(id) {
  const ticket=hypeApprovedTicketRecordV271(id);
  if(!ticket){hypeNotify("Este ingresso não está confirmado ou não foi encontrado. Atualize a lista.");return}
  const url=hypeApprovedTicketUrlV271(ticket);
  try{
    if(!navigator.clipboard?.writeText)throw Error("clipboard unavailable");
    await navigator.clipboard.writeText(url);
    hypeNotify("Link do ingresso copiado. Envie ao cliente pelo WhatsApp.");
  }catch(_){
    window.prompt("Copie o link do ingresso:",url);
  }
}
function hypeOpenApprovedTicketWhatsAppV271(id) {
  const ticket=hypeApprovedTicketRecordV271(id);
  if(!ticket){hypeNotify("Ingresso não confirmado. Atualize a lista.");return}
  const phone=hypeApprovedWhatsappNumberV271(ticket.phone);
  if(!phone){hypeNotify("WhatsApp do cliente não informado ou inválido.");return}
  const firstName=String(ticket.customer_name||"").trim().split(/\s+/)[0].slice(0,45)||"cliente";
  const link=hypeApprovedTicketUrlV271(ticket);
  const message="Olá, "+firstName+"! Aqui é a equipe da HYPE Lounge Club. "+
    "Seu ingresso está confirmado! 🎟️\nAcesse seu ingresso com QR Code: "+link+
    "\nNa entrada, apresente o QR Code e um documento com foto.";
  window.open("https://wa.me/"+phone+"?text="+encodeURIComponent(message),
    "_blank","noopener,noreferrer");
}

/* HYPE V272 — contato manual de pedidos pendentes */
function hypeOpenPendingTicketWhatsAppV272(id) {
  if (!['admin','gerente','caixa'].includes(HYPE.role)) return;
  const ticket=(HYPE.tickets||[]).find(t=>Number(t.id)===Number(id));
  if(!ticket||String(ticket.payment_status)!=="Pendente"){
    hypeNotify("Este pedido não está mais pendente. Atualize a lista.");return;
  }
  const phone=hypeApprovedWhatsappNumberV271(ticket.phone);
  if(!phone){hypeNotify("WhatsApp do cliente não informado ou inválido.");return;}
  const firstName=String(ticket.customer_name||"").trim().split(/\s+/)[0].slice(0,45)||"cliente";
  const event=String(ticket.event_name||"").trim().slice(0,120);
  const message="Olá, "+firstName+"! Aqui é a equipe da HYPE Lounge Club. "+
    "Seu pedido de ingresso"+(event?" para "+event:"")+" consta como pendente. "+
    "Você conseguiu realizar o pagamento? Se precisar de ajuda, estamos à disposição. "+
    "Se já pagou, desconsidere esta mensagem.";
  window.open("https://wa.me/"+phone+"?text="+encodeURIComponent(message),
    "_blank","noopener,noreferrer");
}

// Fechamento parcial da HYPE CITY VI: apenas visão gerencial, sem alterar ingressos ou pagamentos.
const HYPE_SALES_CUTOFF_V280 = Object.freeze({37:"2026-12-01T02:48:02.343Z"});
function hypeInSalesPeriodV280(row, history=false) {
  if(history || !row) return true;
  const cutoff=HYPE_SALES_CUTOFF_V280[Number(row.event_id)];
  if(!cutoff) return true;
  const stamp=row.payment_status==="Pago" ? (row.paid_at || row.purchased_at || row.created_at) : (row.purchased_at || row.created_at);
  const ms=Date.parse(stamp || "");
  return !Number.isFinite(ms) || ms>=Date.parse(cutoff);
}
function hypeSalesPeriodLabelV280(eventId) {
  const cutoff=HYPE_SALES_CUTOFF_V280[Number(eventId)];
  if(!cutoff) return "";
  return "Novo período desde "+new Date(cutoff).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" (RS)";
}

async function renderClientsTable() {
  const tbody = document.getElementById("adminTableBody");
  if (!tbody) return;
  const term = (document.getElementById("searchInput")?.value || "").trim().toLowerCase();
  const showHistory=Boolean(HYPE.showClientHistoryV171);
  const activeEventId=hypeActiveEventIdV171();
  const allRecords=[...(HYPE.tickets || []), ...(HYPE.guestLists || [])];
  const records=(showHistory ? allRecords : activeEventId ? allRecords.filter(x=>Number(x.event_id)===activeEventId && (term || hypeInSalesPeriodV280(x))) : []).sort((a,b)=>{
    const time = item => new Date(item.entered_at || item.paid_at || item.purchased_at || item.created_at || 0).getTime() || 0;
    return time(b) - time(a);
  });
  const fold = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const digits = value => String(value || "").replace(/\D/g,"");
  const list = records.filter(item => !term || [item.customer_name,item.lot_name,item.ticket_code,item.phone,item.email,item.event_name,item.promoter_code,item.coupon_code,item.cpf].some(value=>fold(value).includes(fold(term))) || (/^[\d.()\s+-]+$/.test(term)&&digits(term)&&[item.phone,item.cpf].some(value=>digits(value).includes(digits(term)))));
  const historyToggle=document.getElementById("hypeHistoryTicketsToggleV171");
  if(historyToggle)historyToggle.textContent=showHistory?"OCULTAR HISTÓRICO":"VER HISTÓRICO ANTERIOR / VENDAS ANTES DO CORTE";
  const ticketStatus=document.getElementById("adminOrdersStatus");
  if(ticketStatus){
    ticketStatus.textContent=list.length+" registro(s) "+(term?"encontrado(s) na busca • ":"")+(showHistory?"incluindo histórico":activeEventId?"do evento atual — "+hypeTicketEventNameV200(activeEventId):"da festa atual — nenhuma festa ativa")+(showHistory?"":(hypeSalesPeriodLabelV280(activeEventId)?" • "+hypeSalesPeriodLabelV280(activeEventId)+" • Vendas anteriores preservadas no histórico":""))+" • atualizado "+new Date().toLocaleTimeString("pt-BR");
    ticketStatus.className="admin-sync-status ok";
  }
  if (!list.length) tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:30px">${term||showHistory?"Nenhum cliente encontrado.":"Nenhum ingresso no período atual. Busque por nome, CPF ou código para localizar também os ingressos anteriores ao corte."}</td></tr>`;
  else tbody.innerHTML = list.map(item => {
    if (item.record_type === "guest_list") {
      const entered = item.guest_status === "Entrou";
      const guestState = entered ? "ENTROU" : "LISTA LIBERADA";
      const guestStateColor = entered ? "#ff9bab" : "#a8f3c4";
      const savedAt = item.created_at ? `Salvo ${hypeFormatDateTime(item.created_at)}` : "";
      const deleteGuest = HYPE.role === "admin" && item.list_id && window.HypeV49Registration?.deleteGuest
        ? `<button class="btn-action btn-del" onclick="HypeV49Registration.deleteGuest(${Number(item.list_id)})">🗑 EXCLUIR</button>`
        : "";
      const source = String(item.source || "").toLowerCase();
      const fromPortaria = source.includes("portaria");
      const fromAdminList = source === "admin";
      const sourceLabel = fromPortaria ? "CADASTRO PORTARIA" : fromAdminList ? "LISTA MANUAL" : "LISTA HYPE";
      const paymentInfo = item.payment_method && item.payment_method !== "Lista" ? `<br>Forma registrada: ${hypeEscape(item.payment_method)}` : "";
      const whatsappInfo = `<br>📱 NÚMERO / WHATS: ${hypeEscape(item.phone || "Não informado")}`;
      return `<tr><td><strong>${hypeEscape(item.customer_name || "SEM NOME")}</strong><br><span class="badge gender">${hypeEscape(item.gender || "N/I")}</span><small style="display:block;color:var(--muted);line-height:1.55">👤 ${sourceLabel}${whatsappInfo}${item.cpf ? `<br>CPF: ${hypeEscape(item.cpf)}` : ""}${item.email ? `<br>📧 ${hypeEscape(item.email)}` : ""}${paymentInfo}</small></td><td>${fromPortaria ? "CADASTRO" : "LISTA"}<br><small style="color:var(--muted)">Sem cobrança no cadastro</small><small style="display:block;color:var(--muted)">🎤 ${hypeEscape(item.event_name || "Evento HYPE")}</small>${savedAt ? `<small style="display:block;color:var(--muted)">${hypeEscape(savedAt)}</small>` : ""}</td><td><span class="badge lista">${fromPortaria ? "CADASTRO" : "LISTA"}</span><br><small style="color:${guestStateColor}">${guestState}</small></td><td><div class="actions-cell"><small style="color:var(--muted)">${entered ? "Entrada já registrada" : "Consultar e confirmar na Portaria"}</small>${deleteGuest}</div></td></tr>`;
    }
    const isFree = item.payment_status === 'Pago' && Number(item.price || 0) <= 0;
    const status = isFree ? 'free' : item.payment_status === 'Pago' ? 'pago' : item.payment_status === 'Cancelado' ? 'cancelado' : 'pendente';
    const entry = item.entry_status === 'Entrada utilizada' ? ` • Entrada ${hypeFormatDateTime(item.entry_at)}` : '';
    const canPay = ['admin','gerente','caixa'].includes(HYPE.role);
    const paymentStatus = String(item.payment_status || "Pendente");
    const displayStatus = isFree ? "FREE" : paymentStatus.toUpperCase();
    const priorPeriodLabel = !hypeInSalesPeriodV280(item) ? '<small style="display:block;color:var(--muted);margin-top:4px">VENDA ANTERIOR AO CORTE • preservada no histórico</small>' : "";
    const cpf = item.cpf ? hypeEscape(item.cpf) : "—";
    const emailState = item.email_sent_at
      ? `<small style="display:block;color:var(--green);margin-top:4px">📧 ENVIO REALIZADO (ENTREGA NÃO CONFIRMADA)</small>`
      : paymentStatus === "Pago" && item.email
        ? `<small style="display:block;color:#ffcc00;margin-top:4px">📧 E-MAIL AINDA NÃO ENVIADO</small>`
        : "";
    return `<tr><td><strong>${hypeEscape(item.customer_name || "SEM NOME")}</strong><br><span class="badge gender">${hypeEscape(item.gender || "N/I")}</span><small style="color:var(--muted)">${hypeEscape(item.ticket_code || "")} ${entry}</small><small style="display:block;color:var(--muted);line-height:1.55">📱 ${hypeEscape(item.phone || "—")}<br>📧 ${hypeEscape(item.email || "—")}<br>CPF: ${cpf}</small>${emailState}${priorPeriodLabel}</td><td>${isFree ? "FREE" : hypeFormatMoney(item.price)}<br><small style="color:var(--muted)">${hypeEscape(item.lot_name || "")}</small><small style="display:block;color:var(--muted)">${hypeEscape(item.sector || "")} • ${hypeEscape(item.payment_method || "Manual")}</small>${item.event_name ? `<small style="display:block;color:var(--muted)">🎤 ${hypeEscape(item.event_name)}</small>` : ""}${item.promoter_code ? `<small style="display:block;color:#7dd3fc">Promoter: ${hypeEscape(item.promoter_code)}</small>` : ""}${item.coupon_code ? `<small style="display:block;color:#86efac">Cupom: ${hypeEscape(item.coupon_code)} • -${hypeFormatMoney(item.discount_amount || 0)}</small>` : ""}</td><td><span class="badge ${status}">${hypeEscape(displayStatus)}</span>${paymentStatus === "Pendente" && /asaas/i.test(String(item.payment_method || "")) ? (item.asaas_payment_id ? '<small style="display:block;color:#a8f3c4;margin-top:5px;font-weight:800">✅ PIX GERADO NO ASAAS • AGUARDANDO CLIENTE PAGAR</small>' : '<small style="display:block;color:#ff8da0;margin-top:5px;font-weight:900">⚠️ PIX NÃO GERADO NO ASAAS • NÃO HÁ COBRANÇA</small>') : ''}<br><small>${hypeEscape(item.entry_status || "Não utilizado")}</small></td><td><div class="actions-cell">${canPay && paymentStatus !== "Pago" ? `<button class="btn-action btn-confirm" onclick="setPayment(${item.id},'Pago')">✅ CONFIRMAR</button>` : ""}${canPay && paymentStatus === "Pendente" && hypeApprovedWhatsappNumberV271(item.phone) ? `<button class="btn-action" type="button" style="color:#86efac;border-color:#22c55e" onclick="hypeOpenPendingTicketWhatsAppV272(${Number(item.id)})">💬 WHATSAPP</button>` : ""}${canPay && paymentStatus === "Pago" && item.email ? `<button class="btn-action" onclick="resendTicketEmailFromAdmin(${Number(item.id)})">📧 REENVIAR QR</button>` : ""}${canPay && paymentStatus === "Pago" && /^HYPE-[A-Z0-9]{6,24}$/i.test(String(item.ticket_code||"")) ? `<button class="btn-action" type="button" onclick="hypeCopyApprovedTicketLinkV271(${Number(item.id)})">🔗 COPIAR LINK DO INGRESSO</button>` : ""}${canPay && paymentStatus === "Pago" && /^HYPE-[A-Z0-9]{6,24}$/i.test(String(item.ticket_code||"")) && hypeApprovedWhatsappNumberV271(item.phone) ? `<button class="btn-action" type="button" onclick="hypeOpenApprovedTicketWhatsAppV271(${Number(item.id)})">💬 WHATSAPP</button>` : ""}${canPay && paymentStatus === "Pago" ? `<button class="btn-action" onclick="setPayment(${item.id},'Pendente')">PENDENTE</button>` : ""}${canPay && paymentStatus !== "Cancelado" ? `<button class="btn-action btn-del" onclick="setPayment(${item.id},'Cancelado')">CANCELAR</button>` : ""}${HYPE.role === "admin" ? `<button class="btn-action btn-del" style="border-color:#ff4d67;background:rgba(255,22,61,.18)" onclick="purgeSingleTicketV25(${item.id})">🧪 EXCLUIR TESTE</button>` : ""}</div></td></tr>`;
  }).join('');

  const financeSelect=document.getElementById("v94SalesEvent");
  const financeReady=financeSelect?.dataset.hypeFinanceInitializedV170==="1";
  // "TODOS OS EVENTOS" é consulta opcional, não o fechamento inicial.
  const showFinanceHistory=Boolean(HYPE.showFinanceHistoryV202);
  const financeAll=showFinanceHistory && financeReady && financeSelect.value==="all";
  const financeSelected=financeReady ? Number(financeSelect.value) : 0;
  const financeId=financeAll ? 0 : (financeSelected>0 ? financeSelected : activeEventId);
  const scopedTickets=financeAll ? [...(HYPE.tickets||[])] :
    (financeId>0 && (showFinanceHistory || activeEventId>0) ? (HYPE.tickets||[]).filter(t=>Number(t.event_id)===financeId && hypeInSalesPeriodV280(t,showFinanceHistory)) : []);
  const scopedGuests=financeAll ? [...(HYPE.guestLists||[])] :
    (financeId>0 && (showFinanceHistory || activeEventId>0) ? (HYPE.guestLists||[]).filter(t=>Number(t.event_id)===financeId && hypeInSalesPeriodV280(t,showFinanceHistory)) : []);
  const total = scopedTickets.length + scopedGuests.length;
  const paid = scopedTickets.filter(x=>x.payment_status==='Pago' && Number(x.price||0)>0).length;
  const free = scopedTickets.filter(x=>x.payment_status==='Pago' && Number(x.price||0)<=0).length;
  const listCount = scopedGuests.length;
  const pending = scopedTickets.filter(x=>x.payment_status==='Pendente').length;
  const canceled = scopedTickets.filter(x=>x.payment_status==='Cancelado').length;
  const entered = scopedTickets.filter(x=>x.entry_status==='Entrada utilizada').length + scopedGuests.filter(x=>x.guest_status==='Entrou').length;
  const cash = scopedTickets.filter(x=>x.payment_status==='Pago' && Number(x.price||0)>0).reduce((sum,x)=>sum+Number(x.price||0),0);
  const pendingValue = scopedTickets.filter(x=>x.payment_status==='Pendente').reduce((sum,x)=>sum+Number(x.price||0),0);
  const set = (id,v)=>{const el=document.getElementById(id);if(el)el.innerText=v;};
  set('totalCount',total); set('paidCount',paid); set('freeCount',free); set('listCount',listCount); set('pendingCount',pending); set('totalCash',hypeFormatMoney(cash)); set('enteredCount',entered); set('canceledCount',canceled); set('pendingValue',hypeFormatMoney(pendingValue));
}

async function sendTicketEmail(id, force = false) {
  const cfg = hypeCfg();
  const response = await fetch(`${cfg.url}/functions/v1/send-ticket-email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": cfg.anonKey,
      "Authorization": `Bearer ${cfg.anonKey}`
    },
    body: JSON.stringify({
      ticket_id: Number(id),
      username: HYPE.user,
      password: HYPE.pass,
      force: Boolean(force)
    })
  });

  let data = null;
  try { data = await response.json(); } catch (_) {}

  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || "Não foi possível enviar o ingresso por e-mail.");
  }

  if (force) {
    await loadStaffTickets(document.getElementById("searchInput")?.value || "");
    renderClientsTable();
    hypeNotify(data?.already_sent ? "O serviço já havia aceitado esse envio." : "📧 E-mail aceito para envio. A entrega na caixa de entrada ainda não está confirmada.");
  }

  return data;
}

async function resendTicketEmailFromAdmin(id) {
  try {
    hypeNotify("📧 Solicitando reenvio do ingresso...");
    const result = await sendTicketEmail(id, true);
    return result;
  } catch (error) {
    const detail = String(error?.message || error || "Falha no serviço de e-mail.");
    console.warn("[HYPE][reenvio QR]", { ticketId: Number(id), erro: detail });
    hypeNotify("❌ Não foi possível reenviar: " + detail);
    alert("O ingresso continua confirmado e o QR Code permanece válido, mas o e-mail não foi aceito pelo serviço.\n\n" +
      detail + "\n\nNão é necessário comprar novamente. Use CONSULTAR INGRESSO no site com o código ou localize o titular na Portaria com documento.");
    return { ok: false, error: detail };
  }
}

async function setPayment(id, status) {
  if (!confirm(`${status === 'Pago' ? 'Confirmar pagamento e enviar o ingresso por e-mail' : status === 'Cancelado' ? 'Cancelar ingresso' : 'Voltar para pendente'}?`)) return;

  try {
    await sbRpc("staff_set_payment", {
      p_username:HYPE.user,
      p_password:HYPE.pass,
      p_ticket_id:id,
      p_status:status
    });

    if (status === "Pago") {
      try {
        const emailResult = await sendTicketEmail(id, false);
        hypeNotify(
          emailResult?.already_sent
            ? "Pagamento confirmado. O ingresso já havia sido enviado por e-mail."
            : "✅ Ingresso confirmado e envio aceito pelo serviço de e-mail. A entrega no destinatário ainda não foi confirmada."
        );
      } catch (emailErr) {
        alert(
          "O ingresso está CONFIRMADO, mas o e-mail não foi enviado.\n\n" +
          hypeUserMessage(emailErr, "Erro no envio.") +
          "\n\nUse o botão 📧 REENVIAR depois de corrigir o envio."
        );
      }
    } else {
      hypeNotify(`Status atualizado para ${status}.`);
    }

    await loadStaffTickets(document.getElementById("searchInput")?.value || "");
    renderClientsTable();
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível atualizar o pagamento."));
  }
}

async function toggleStatus(id) { const item = HYPE.tickets.find(x=>Number(x.id)===Number(id)); if(item) await setPayment(id,item.payment_status==='Pago'?'Pendente':'Pago'); }
async function deleteClient(id) { await setPayment(id,'Cancelado'); }

// V25: apaga somente um ingresso/teste escolhido no histórico do Admin.
// Não encosta nos demais clientes. Se o ingresso estiver PAGO, pede uma confirmação extra.
async function purgeSingleTicketV25(id) {
  if (HYPE.role !== "admin") return alert("Somente o Admin pode excluir um teste definitivamente.");
  const item = (HYPE.tickets || []).find(x => Number(x.id) === Number(id));
  if (!item) return alert("Ingresso não encontrado na lista atual.");

  const name = item.customer_name || item.ticket_code || `#${id}`;
  const first = confirm(
    `EXCLUIR SOMENTE ESTE REGISTRO?\n\n${name}\n${item.ticket_code || ""}\n\n` +
    `Use este botão somente para testes. Os outros ingressos NÃO serão apagados.`
  );
  if (!first) return;

  if (String(item.payment_status || "") === "Pago") {
    const paidOk = confirm(
      `ATENÇÃO: ${name} está marcado como PAGO.\n\n` +
      `Só continue se este pagamento foi um TESTE.\n` +
      `Se for cliente real, toque em CANCELAR nesta janela.`
    );
    if (!paidOk) return;
  }

  try {
    await sbRpc("staff_purge_ticket_v25", {
      p_username: HYPE.user,
      p_password: HYPE.pass,
      p_ticket_id: Number(id)
    });
    await loadStaffTickets(document.getElementById("searchInput")?.value || "");
    renderClientsTable();
    hypeNotify(`🗑 Teste de ${name} excluído. Os demais ingressos foram preservados.`);
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível excluir este registro."));
  }
}

async function clearAll() {
  if (HYPE.role !== "admin") {
    return alert("Somente o Admin pode apagar definitivamente os ingressos.");
  }

  const ok = confirm(
    "APAGAR TODOS OS INGRESSOS?\n\n" +
    "Isso remove definitivamente TODOS os ingressos e registros ligados às festas anteriores.\n" +
    "Eventos, lotes, preços e usuários da equipe NÃO serão apagados.\n\n" +
    "Essa ação não pode ser desfeita."
  );
  if (!ok) return;

  try {
    const deleted = await sbRpc("staff_purge_all_tickets", {
      p_username: HYPE.user,
      p_password: HYPE.pass
    });

    // Zera o estado local imediatamente e depois confirma no próprio banco.
    HYPE.tickets = [];
    renderClientsTable();

    const input = document.getElementById("searchInput");
    if (input) input.value = "";

    await loadStaffTickets("");
    renderClientsTable();

    if (HYPE.tickets.length > 0) {
      throw new Error(
        `A limpeza respondeu, mas o banco ainda devolveu ${HYPE.tickets.length} ingresso(s). Rode novamente o SQL V10 no Supabase.`
      );
    }

    hypeNotify(`🗑 ${Number(deleted || 0)} ingresso(s) apagado(s). Banco zerado.`);
  } catch (err) {
    const msg = String(err?.message || err || "Erro ao limpar ingressos.");
    if (msg.includes("staff_purge_all_tickets")) {
      alert("A função de limpeza V10 ainda não foi instalada no Supabase. Rode o arquivo SUPABASE_V10_PORTARIA_LIMPEZA.sql uma vez no SQL Editor.");
    } else {
      alert(msg);
    }
  }
}

async function loadUsersIfAllowed() {
  if (HYPE.role !== 'admin') return [];
  return sbRpc("staff_list_users", {p_username:HYPE.user,p_password:HYPE.pass});
}

async function renderUsers() {
  const body = document.getElementById('usersTableBody');
  if (!body || HYPE.role !== 'admin') return;
  try {
    const rows = await loadUsersIfAllowed();
    body.innerHTML = (rows||[]).map(u=>`<tr><td>${hypeEscape(u.name)}<br><small>${hypeEscape(u.username)}</small></td><td>${hypeEscape(u.role)}</td><td>${u.active ? `<button class="btn-action btn-del" onclick="deleteUser(${u.id})">DESATIVAR</button>` : '<span class="badge cancelado">INATIVO</span>'}</td></tr>`).join('');
  } catch (err) { body.innerHTML=`<tr><td colspan="3">${hypeEscape(hypeUserMessage(err, "Não foi possível carregar a equipe."))}</td></tr>`; }
}

async function addUser() {
  if (HYPE.role !== 'admin') return alert('Somente o Admin pode gerenciar a equipe.');
  const name = document.getElementById('newUserName')?.value.trim() || '';
  const username = document.getElementById('newUsername')?.value.trim() || '';
  const password = document.getElementById('newUserPassword')?.value || '';
  const role = document.getElementById('newUserRole')?.value || 'caixa';
  if (!name || !username || !password) return alert('Preencha nome, usuário e senha.');
  try {
    await sbRpc('staff_add_user',{p_username:HYPE.user,p_password:HYPE.pass,p_name:name,p_new_username:username,p_new_password:password,p_role:role});
    ['newUserName','newUsername','newUserPassword'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='';});
    await renderUsers(); hypeNotify('Pessoa adicionada à equipe.');
  } catch(err){ alert(hypeUserMessage(err, "Não foi possível salvar o usuário.")); }
}

async function deleteUser(id) {
  if (HYPE.role !== 'admin') return alert('Somente o Admin pode gerenciar a equipe.');
  if (!confirm('Desativar este usuário?')) return;
  try { await sbRpc('staff_delete_user',{p_username:HYPE.user,p_password:HYPE.pass,p_user_id:id}); await renderUsers(); hypeNotify('Usuário desativado.'); }
  catch(err){ alert(hypeUserMessage(err, "Não foi possível atualizar o usuário.")); }
}

function exportEntriesCSV() {
  const rows = HYPE.tickets || [];
  const headers = ['id','ticket_code','customer_name','phone','email','cpf','gender','lot_name','sector','price','payment_method','payment_status','entry_status','purchased_at','paid_at','email_sent_at','entry_at'];
  const csv = [headers.join(';'), ...rows.map(r=>headers.map(h=>`"${String(r[h] ?? '').replaceAll('"','""')}"`).join(';'))].join('\n');
  const blob = new Blob(["\uFEFF" + csv], {type:'text/csv;charset=utf-8'});
  const a = document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=`hype-ingressos-${new Date().toISOString().slice(0,10)}.csv`; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function updateAdminCountdowns() {
  (HYPE.lots || []).forEach((t, i) => {
    const countdown = document.querySelector(`[data-admin-countdown="${i}"]`);
    if (countdown) countdown.textContent = hypeCountdownText(t);

    const badge = document.querySelector(`[data-admin-status="${i}"]`);
    if (badge) {
      const state = hypeStatus(t);
      badge.textContent = state.label;
      badge.className = `schedule-badge ${state.code === "active" ? "active" : state.code === "upcoming" ? "upcoming" : "expired"}`;
    }
  });
}

function startAdminTicker() {
  clearInterval(window.__hypeAdminTicker);
  // IMPORTANTE: não recria os inputs a cada segundo. Isso preserva o que o
  // administrador está digitando no preço, quantidade, nome e horários.
  updateAdminCountdowns();
  window.__hypeAdminTicker = setInterval(updateAdminCountdowns, 1000);
}

/* ========================= PORTARIA ========================= */

async function initPortaria() {
  if (!(await requireLogin("portaria"))) { showLogin(); return; }
  if (!["admin","portaria"].includes(HYPE.role)) {
    sessionClear();
    showLogin();
    return;
  }
  hideLogin();
  applyStaffRoleUI();
  await portariaInitProDashboard();
  document.getElementById("portariaSearch")?.focus();
}

async function searchClient() {
  const query = document.getElementById('portariaSearch')?.value.trim() || '';
  const container = document.getElementById('resultsContainer');
  if (!container) return;
  if (!query) { container.innerHTML='<div class="empty-state">Digite nome, WhatsApp ou #HYPE.</div>'; return; }
  try {
    const list = await loadStaffTickets(query);
    const eventId = Number(HYPE.portariaEventId || 0);
    const scoped = eventId ? list.filter(item => Number(item.event_id) === eventId) : list;
    renderPortariaResults(scoped);
  } catch(err){ container.innerHTML=`<div class="empty-state" style="color:var(--red)">${hypeEscape(hypeUserMessage(err, "Não foi possível pesquisar os ingressos."))}</div>`; }
}

function portariaEventLabel(item) {
  const bits = [];
  if (item.event_name) bits.push(`🎤 ${item.event_name}`);
  if (item.event_date) {
    const d = new Date(`${String(item.event_date).slice(0,10)}T12:00:00`);
    if (!Number.isNaN(d.getTime())) bits.push(d.toLocaleDateString("pt-BR"));
  }
  return bits.join(" • ");
}

function renderPortariaResults(list) {
  const container = document.getElementById('resultsContainer');
  if (!list.length) { container.innerHTML='<div class="empty-state" style="color:var(--red)">❌ Nenhum ingresso encontrado neste evento.</div>'; return; }
  container.innerHTML = list.map(item=>{
    const paid = item.payment_status==='Pago';
    const free = paid && Number(item.price||0)<=0;
    const used = item.entry_status==='Entrada utilizada';
    const canceled = item.payment_status==='Cancelado';
    const selectedEventId = Number(HYPE.portariaEventId || 0);
    const wrongEvent = selectedEventId && Number(item.event_id) !== selectedEventId;
    const cls = wrongEvent || canceled ? 'cancelado' : used ? 'used' : paid ? 'pago' : 'pendente';
    let text = wrongEvent ? 'OUTRO EVENTO ⚠️' : canceled ? 'CANCELADO ❌' : used ? 'JÁ ENTROU ⚠️' : free ? 'FREE — CONFIRMAR ✅' : paid ? 'PAGO — CONFIRMAR ✅' : 'BLOQUEADO ❌';
    const canValidate = paid && !used && !canceled && !wrongEvent;
    const eventLabel = portariaEventLabel(item);
    const sector = String(item.sector || item.lot_name || 'INGRESSO').toUpperCase();
    return `<div class="result-card ${cls}"><div class="client-info"><div class="portaria-sector-big">${hypeEscape(sector)}</div><h3>${hypeEscape(item.customer_name)}</h3>${eventLabel ? `<div class="portaria-event">${hypeEscape(eventLabel)}</div>` : ''}<div class="client-details"><span class="badge gender">${hypeEscape(item.gender||'N/I')}</span><span>•</span><strong>${hypeEscape(item.lot_name||'')}</strong></div><div class="portaria-extra">${hypeEscape(item.ticket_code)}${item.entry_at ? ` • Entrada: ${hypeFormatDateTime(item.entry_at)}`:''}</div>${wrongEvent ? `<div class="portaria-warning">Este ingresso pertence a outro evento. Troque o evento selecionado para validar.</div>` : ''}</div><div class="status-area"><div class="status-tag ${cls}">${text}</div>${canValidate?`<button class="btn-entry" onclick="validateEntry('${hypeEscape(item.ticket_code)}')">✅ CONFIRMAR ENTRADA</button>`:''}</div></div>`;
  }).join('');
}
function portariaLooksLikeQr(value) {
  const q = String(value || "").trim();
  if (!q) return false;
  // Código #HYPE, UUID/token longo ou valor colado por leitor físico.
  return /^#?HYPE[-_]/i.test(q) || /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(q) || q.length >= 24;
}

function portariaSearchChanged() {
  clearTimeout(HYPE.portariaSearchTimer);
  HYPE.portariaSearchTimer = setTimeout(async () => {
    const input = document.getElementById('portariaSearch');
    const query = input?.value.trim() || '';
    if (!query) {
      searchClient();
      return;
    }

    if (portariaLooksLikeQr(query)) {
      // Leitor físico costuma "digitar" o QR no campo. Aqui transformamos
      // esse código diretamente nos dados da pessoa, sem registrar entrada.
      const found = await lookupTicketByQr(query, true);
      if (found) input?.blur();
      return;
    }

    await searchClient();
  }, 260);
}

async function portariaSearchEnter(event) {
  if (event?.key !== 'Enter') return;
  event.preventDefault();
  clearTimeout(HYPE.portariaSearchTimer);
  const query = document.getElementById('portariaSearch')?.value.trim() || '';
  if (!query) return searchClient();
  const found = await lookupTicketByQr(query, true);
  if (!found) await searchClient();
}

async function lookupTicketByQr(code, changeInput = true) {
  const container = document.getElementById('resultsContainer');
  try {
    const rows = await sbRpc('staff_lookup_ticket', {
      p_username: HYPE.user,
      p_password: HYPE.pass,
      p_code: String(code || '').trim()
    });
    const list = Array.isArray(rows) ? rows : (rows ? [rows] : []);
    if (!list.length) {
      if (container) container.innerHTML = '<div class="empty-state" style="color:var(--red)">❌ QR CODE NÃO ENCONTRADO.</div>';
      return null;
    }

    const item = list[0];
    if (changeInput) {
      const input = document.getElementById('portariaSearch');
      if (input) input.value = item.customer_name || item.ticket_code || '';
    }
    HYPE.portariaCurrentItem = item;
    renderPortariaResults([item]);
    if (item.entry_status === 'Entrada utilizada') {
      portariaDuplicateAlert(item);
    } else if (item.payment_status === 'Cancelado' || item.payment_status !== 'Pago') {
      portariaDeniedFeedback(item.payment_status === 'Cancelado' ? 'INGRESSO CANCELADO' : 'PAGAMENTO NÃO CONFIRMADO');
    } else {
      portariaTone('scan');
    }
    hypeNotify(`✅ QR lido: ${item.customer_name || 'Ingresso encontrado'}`);
    return item;
  } catch (err) {
    const msg = String(err?.message || err || 'Erro ao consultar QR.');
    if (msg.includes('staff_lookup_ticket')) {
      alert('A leitura nova do QR ainda não foi instalada no Supabase. Rode o arquivo SUPABASE_V9_PORTARIA_LIMPEZA.sql uma vez no SQL Editor.');
    } else {
      alert(msg);
    }
    return null;
  }
}

async function validateEntry(code) {
  try {
    const device = `${navigator.userAgent.slice(0,40)} | ${location.hostname}`;
    const rows = await sbRpc('staff_validate_entry',{p_username:HYPE.user,p_password:HYPE.pass,p_code:code,p_device:device});
    const result = Array.isArray(rows)?rows[0]:rows;
    if (!result?.ok) {
      const msg = result?.message || 'Entrada negada.';
      if (String(msg).toUpperCase().includes('JÁ UTILIZADO')) portariaDuplicateAlert(result);
      else portariaDeniedFeedback(msg);
      return;
    }

    HYPE.portariaLastEntry = result;
    portariaSuccessFeedback(result);
    await portariaRefreshDashboard(false);

    const quick = document.getElementById('portariaQuickMode')?.checked !== false;
    if (quick) {
      setTimeout(async () => {
        const input = document.getElementById('portariaSearch');
        if (input) { input.value=''; input.focus(); }
        const container = document.getElementById('resultsContainer');
        if (container) container.innerHTML='<div class="empty-state">✅ Entrada registrada. Pronto para o próximo ingresso.</div>';
        if (HYPE.portariaLastScanFromCamera) {
          HYPE.portariaLastScanFromCamera = false;
          try { await startQrScanner(); } catch (_) {}
        }
      }, 1200);
    }
  } catch(err){
    portariaDeniedFeedback(err.message || 'Erro ao validar entrada.');
  }
}
async function startQrScanner() {
  const area = document.getElementById('scannerArea');
  const video = document.getElementById('qrVideo');
  if (!area || !video) return;
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    return alert('Seu navegador não suporta leitura automática de QR. Use a busca pelo código do ingresso.');
  }
  try {
    HYPE.scannerStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
    video.srcObject = HYPE.scannerStream;
    area.classList.add('show');
    const detector = new BarcodeDetector({formats:['qr_code']});
    clearInterval(HYPE.scannerTimer);
    HYPE.scannerTimer = setInterval(async()=>{
      if (video.readyState < 2) return;
      try {
        const codes = await detector.detect(video);
        if (codes?.length && codes[0].rawValue) {
          const qrCode = codes[0].rawValue;
          HYPE.portariaLastScanFromCamera = true;
          stopQrScanner();
          // Primeiro mostra os dados do ingresso. A entrada só é registrada
          // quando a portaria tocar em CONFIRMAR ENTRADA.
          await lookupTicketByQr(qrCode, true);
        }
      } catch (_) {}
    }, 450);
  } catch(err){ alert(hypeUserMessage(err, "Não foi possível abrir a câmera. Verifique a permissão do navegador.")); }
}

function stopQrScanner() {
  clearInterval(HYPE.scannerTimer);
  HYPE.scannerTimer = null;
  if (HYPE.scannerStream) HYPE.scannerStream.getTracks().forEach(t=>t.stop());
  HYPE.scannerStream = null;
  document.getElementById('scannerArea')?.classList.remove('show');
}


/* ========================= PORTARIA PRO V16.9 ========================= */
function portariaMoneylessEventDate(value) {
  if (!value) return '';
  const d = new Date(`${String(value).slice(0,10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric'});
}

async function portariaLoadEvents() {
  const select = document.getElementById('portariaEventSelect');
  if (!select) return;
  try {
    const rows = await (async()=>{ try { return await sbRpc('public_events_v13'); } catch(_) { return await sbRpc('public_events'); } })();
    const events = hypeVisibleOperationalEventsV202(Array.isArray(rows) ? rows : []);
    HYPE.portariaEvents = events;
    if (!events.length) {
      select.innerHTML = '<option value="">Nenhum evento ativo</option>';
      HYPE.portariaEventId = null;
      return;
    }

    const todayKey = hypeSaoPauloNowPartsV37().date;
    let chosen = events.find(e => String(e.event_date || '').slice(0,10) === todayKey);
    if (!chosen) {
      const future = events.filter(e => e.event_date && String(e.event_date).slice(0,10) >= todayKey)
        .sort((a,b)=>String(a.event_date).localeCompare(String(b.event_date)));
      chosen = future[0] || events[0];
    }
    if (HYPE.portariaEventId && events.some(e=>Number(e.id)===Number(HYPE.portariaEventId))) {
      chosen = events.find(e=>Number(e.id)===Number(HYPE.portariaEventId));
    }
    HYPE.portariaEventId = Number(chosen?.id || 0) || null;
    select.innerHTML = events.map(e => `<option value="${Number(e.id)}">${hypeEscape(e.name || e.artist_name || 'Evento HYPE')} • ${hypeEscape(portariaMoneylessEventDate(e.event_date) || 'sem data')}</option>`).join('');
    if (HYPE.portariaEventId) select.value = String(HYPE.portariaEventId);
  } catch(err) {
    select.innerHTML = '<option value="">Erro ao carregar eventos</option>';
    console.warn('[HYPE][portariaLoadEvents]', err);
  }
}

async function portariaChangeEvent() {
  const id = Number(document.getElementById('portariaEventSelect')?.value || 0);
  HYPE.portariaEventId = id || null;
  const input = document.getElementById('portariaSearch');
  if (input) input.value='';
  const container = document.getElementById('resultsContainer');
  if (container) container.innerHTML='<div class="empty-state">Evento alterado. Leia o próximo QR ou pesquise o cliente.</div>';
  await portariaRefreshDashboard(true);
  input?.focus();
}

async function portariaInitProDashboard() {
  await portariaLoadEvents();
  await portariaRefreshDashboard(false);
  clearInterval(HYPE.portariaDashboardTimer);
  HYPE.portariaDashboardTimer = setInterval(()=>portariaRefreshDashboard(false).catch(()=>{}), 5000);
}

async function portariaRefreshDashboard(showToast = false) {
  if (!HYPE.user || !HYPE.pass) return;
  const eventId = Number(HYPE.portariaEventId || 0) || null;
  try {
    const rows = await sbRpc('staff_portaria_dashboard_v16_9', {
      p_username:HYPE.user,
      p_password:HYPE.pass,
      p_event_id:eventId
    });
    const data = Array.isArray(rows) ? rows[0] : rows;
    if (!data) return;
    if (!HYPE.portariaEventId && data.event_id) HYPE.portariaEventId = Number(data.event_id);

    const set=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=String(v ?? 0);};
    set('portariaPaidCount', data.total_paid || 0);
    set('portariaEnteredCount', data.entered_count || 0);
    set('portariaRemainingCount', data.remaining_count || 0);
    set('portariaFemaleCount', data.female_entered || 0);
    set('portariaMaleCount', data.male_entered || 0);
    const name = document.getElementById('portariaLiveEventName');
    if (name) name.textContent = `${data.event_name || 'Evento'}${data.event_date ? ` • ${portariaMoneylessEventDate(data.event_date)}` : ''}`;
    const stamp = document.getElementById('portariaLiveUpdated');
    if (stamp) stamp.textContent = `Atualizado ${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}`;

    const sectors = Array.isArray(data.sector_stats) ? data.sector_stats : [];
    const secEl = document.getElementById('portariaSectorStats');
    if (secEl) secEl.innerHTML = sectors.length ? sectors.map(s=>`<span><b>${hypeEscape(String(s.sector || 'Setor').toUpperCase())}</b> ${Number(s.entered || 0)} / ${Number(s.paid || 0)}</span>`).join('') : '<span>Sem entradas por setor ainda.</span>';

    const recent = Array.isArray(data.recent_entries) ? data.recent_entries : [];
    const recentEl = document.getElementById('portariaRecentEntries');
    if (recentEl) recentEl.innerHTML = recent.length ? recent.map((r,i)=>`<div class="recent-entry"><div class="recent-rank">${i+1}</div><div><strong>${hypeEscape(r.customer_name || '')}</strong><small>${hypeEscape(String(r.sector || r.lot_name || 'Ingresso').toUpperCase())} • ${hypeEscape(r.gender || 'N/I')}</small></div><time>${hypeEscape(new Date(r.entry_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}))}</time></div>`).join('') : '<div class="empty-state compact">Nenhuma entrada registrada ainda.</div>';
    if (showToast) hypeNotify('Portaria atualizada.');
  } catch(err) {
    const stamp = document.getElementById('portariaLiveUpdated');
    if (stamp) stamp.textContent = 'Dashboard aguardando SQL V16.9';
    if (showToast) alert(hypeUserMessage(err, 'Não foi possível atualizar a portaria.'));
  }
}

function portariaTone(kind='ok') {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    HYPE.portariaAudio = HYPE.portariaAudio || new AC();
    const ctx = HYPE.portariaAudio;
    if (ctx.state === 'suspended') ctx.resume().catch(()=>{});
    const now = ctx.currentTime;
    const tones = kind==='danger' ? [[180,.18],[130,.22]] : kind==='scan' ? [[520,.06]] : [[660,.08],[880,.12]];
    let offset=0;
    tones.forEach(([freq,dur])=>{
      const osc=ctx.createOscillator(); const gain=ctx.createGain();
      osc.frequency.value=freq; osc.type='sine';
      gain.gain.setValueAtTime(.0001, now+offset);
      gain.gain.exponentialRampToValueAtTime(.16, now+offset+.01);
      gain.gain.exponentialRampToValueAtTime(.0001, now+offset+dur);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now+offset); osc.stop(now+offset+dur+.02); offset+=dur+.04;
    });
  } catch(_) {}
}

function portariaFlash(kind, title, subtitle='') {
  const overlay = document.getElementById('portariaFlash');
  if (!overlay) return;
  overlay.className = `portaria-flash show ${kind}`;
  overlay.innerHTML = `<div class="portaria-flash-inner"><b>${hypeEscape(title)}</b>${subtitle?`<span>${hypeEscape(subtitle)}</span>`:''}</div>`;
  clearTimeout(HYPE.portariaFlashTimer);
  HYPE.portariaFlashTimer = setTimeout(()=>overlay.className='portaria-flash', 1150);
}

function portariaSuccessFeedback(result) {
  portariaTone('ok');
  try { navigator.vibrate?.(100); } catch(_) {}
  portariaFlash('ok','✅ LIBERADO',`${result?.customer_name || 'Entrada registrada'} • ${String(result?.sector || result?.lot_name || '').toUpperCase()}`);
  hypeNotify('✅ ENTRADA LIBERADA');
}

function portariaDeniedFeedback(message='ENTRADA NEGADA') {
  portariaTone('danger');
  try { navigator.vibrate?.([180,80,180]); } catch(_) {}
  portariaFlash('danger','❌ BLOQUEADO',String(message || 'Entrada negada'));
}

function portariaDuplicateAlert(item) {
  portariaTone('danger');
  try { navigator.vibrate?.([220,80,220,80,220]); } catch(_) {}
  const when = item?.entry_at ? `Primeira entrada: ${hypeFormatDateTime(item.entry_at)}` : 'Este QR já foi utilizado.';
  portariaFlash('danger','⚠️ QR JÁ UTILIZADO',`${item?.customer_name || ''}${item?.customer_name ? ' • ' : ''}${when}`);
}


/* ========================= EVENTO / ARTISTA ========================= */

function eventManagerPreviewFields() {
  const get = id => document.getElementById(id)?.value || "";
  const artist = document.getElementById("previewArtist");
  const eventName = document.getElementById("previewEventName");
  const meta = document.getElementById("previewEventMeta");
  const desc = document.getElementById("previewDescription");
  if (artist) artist.textContent = get("eventArtist") || "ARTISTA";
  if (eventName) eventName.textContent = get("eventName") || "Nome do evento";
  const bits = [];
  if (get("eventDate")) bits.push(new Date(get("eventDate")+"T12:00:00").toLocaleDateString("pt-BR"));
  if (get("eventOpening")) bits.push("Abertura " + get("eventOpening"));
  if (get("eventVenue")) bits.push(get("eventVenue"));
  if (meta) meta.textContent = bits.join(" • ") || "Data • Local";
  if (desc) desc.textContent = get("eventDescription");
}

async function initEventManager() {
  if (!(await requireLogin("admin"))) {
    const login = document.getElementById("loginScreen");
    if (login) login.style.display = "grid";
    return;
  }
  if (!["admin","gerente"].includes(HYPE.role)) {
    sessionClear();
    alert("Somente Admin/Gerente pode editar o evento.");
    return;
  }
  const login = document.getElementById("loginScreen");
  if (login) login.style.display = "none";
  await loadPublicState();
  fillEventManager();
}

async function eventManagerLogin() {
  const username = document.getElementById("eventAdminUser")?.value.trim() || "";
  const password = document.getElementById("eventAdminPass")?.value || "";
  if (!username || !password) return alert("Informe usuário e senha.");
  try {
    const found = await verifyStaff(username, password);
    if (!found || !["admin","gerente"].includes(found.role)) return alert("Conta sem permissão.");
    sessionSave(found.username, password, found.role);
    document.getElementById("loginScreen").style.display = "none";
    await loadPublicState();
    fillEventManager();
  } catch (err) { alert(hypeUserMessage(err, "Não foi possível entrar no gerenciador de eventos.")); }
}

function fillEventManager() {
  const e = HYPE.event || {};
  const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value || ""; };
  set("eventName", e.name);
  set("eventArtist", e.artist_name);
  set("eventDate", e.event_date);
  set("eventOpening", e.opening_time ? String(e.opening_time).slice(0,5) : "");
  set("eventClosing", e.closing_time ? String(e.closing_time).slice(0,5) : "");
  set("eventVenue", e.venue);
  set("eventDescription", e.description);
  HYPE.eventImageData = e.cover_image || "";
  const img = document.getElementById("eventPreviewImg");
  if (img && HYPE.eventImageData) {
    img.src = HYPE.eventImageData;
    img.style.display = "block";
  }
  eventManagerPreviewFields();
  ["eventName","eventArtist","eventDate","eventOpening","eventClosing","eventVenue","eventDescription"]
    .forEach(id => document.getElementById(id)?.addEventListener("input", eventManagerPreviewFields));
}

function previewEventImage(input) {
  const file = input?.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) return alert("Escolha uma imagem válida.");
  if (file.size > 8 * 1024 * 1024) return alert("A imagem deve ter no máximo 8 MB.");

  const reader = new FileReader();
  reader.onload = () => {
    const original = new Image();
    original.onload = () => {
      const maxW = 1600, maxH = 1200;
      let w = original.width, h = original.height;
      const scale = Math.min(1, maxW / w, maxH / h);
      w = Math.round(w * scale); h = Math.round(h * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(original, 0, 0, w, h);
      HYPE.eventImageData = canvas.toDataURL("image/jpeg", 0.82);
      const preview = document.getElementById("eventPreviewImg");
      if (preview) { preview.src = HYPE.eventImageData; preview.style.display = "block"; }
    };
    original.src = reader.result;
  };
  reader.readAsDataURL(file);
}

async function saveEventManager() {
  if (!HYPE.user || !HYPE.pass) return alert("Faça login novamente.");
  const val = id => document.getElementById(id)?.value || "";
  try {
    const eventParams = {
      p_username: HYPE.user,
      p_password: HYPE.pass,
      p_event_id: HYPE.event?.id ? Number(HYPE.event.id) : null,
      p_name: val("eventName"),
      p_artist_name: val("eventArtist"),
      p_event_date: val("eventDate") || null,
      p_opening_time: val("eventOpening") || null,
      p_closing_time: val("eventClosing") || null,
      p_venue: val("eventVenue"),
      p_description: val("eventDescription"),
      p_cover_image: HYPE.eventImageData || "",
      p_active: true,
      p_sort_order: Number(HYPE.event?.sort_order || 0)
    };
    try {
      await sbRpc("staff_save_event_v13", {
        ...eventParams,
        p_theme_color: hypeNormalizeHexColor(HYPE.event?.theme_color, "#D8D8DC")
      });
    } catch (_) {
      await sbRpc("staff_save_event_v2", eventParams);
    }
    await loadPublicState();
    fillEventManager();
    hypeNotify("Evento publicado no site!");
  } catch (err) {
    alert(hypeUserMessage(err, "Não foi possível salvar o evento."));
  }
}




/* ========================= HYPE V14 EXPERIENCE ========================= */

let hypeV14Observer = null;
let hypeV14ParallaxBound = false;

function hypeV14EventTarget(event = HYPE.event) {
  if (!event?.event_date) return null;
  const time = String(event.opening_time || "00:00").slice(0, 5);
  const d = new Date(`${event.event_date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function hypeV14SetText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value ?? "";
}

function hypeV14Tick() {
  const event = HYPE.event;
  const target = hypeV14EventTarget(event);
  const label = document.getElementById("v14CountdownLabel");
  const ids = ["v14Days","v14Hours","v14Minutes","v14Seconds"];

  if (!target) {
    if (label) label.textContent = "DATA A CONFIRMAR";
    ids.forEach(id => hypeV14SetText(id, "--"));
    return;
  }

  let diff = target.getTime() - Date.now();
  if (diff <= 0) {
    const sameDay = new Date().toDateString() === target.toDateString();
    if (label) label.textContent = sameDay ? "É HOJE — A HYPE TE ESPERA" : "EVENTO LIBERADO";
    diff = 0;
  } else if (label) {
    label.textContent = "CONTAGEM REGRESSIVA PARA O EVENTO";
  }

  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  hypeV14SetText("v14Days", String(days).padStart(2, "0"));
  hypeV14SetText("v14Hours", String(hours).padStart(2, "0"));
  hypeV14SetText("v14Minutes", String(mins).padStart(2, "0"));
  hypeV14SetText("v14Seconds", String(secs).padStart(2, "0"));
}

function hypeV14Artists(event = HYPE.event) {
  const raw = String(event?.artist_name || "").trim();
  if (!raw) return [];
  return raw
    .split(/\s*[•|;,/]\s*/g)
    .map(x => x.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function hypeV14CurrentShareText() {
  const e = HYPE.event || {};
  const parts = [
    `🔥 ${e.artist_name || e.name || "HYPE LOUNGE CLUB"}`,
    e.name && e.artist_name ? e.name : "",
    e.event_date ? `📅 ${hypeEventDate(e)}` : "",
    e.opening_time ? `🕦 Abertura ${String(e.opening_time).slice(0,5)}` : "",
    e.venue ? `📍 ${e.venue}` : "",
    "",
    "🎟️ Garanta seu ingresso:"
  ].filter(Boolean);
  return `${parts.join("\n")}\n${location.href}`;
}

const HYPE_V15_CONTACT_PHONE_DISPLAY = "(54) 9695-6070";
const HYPE_V15_CONTACT_PHONE_WA = "555496956070";
const HYPE_V15_MAP_URL = "https://maps.app.goo.gl/NxRfJDYs9iR2uk2v8";

function hypeV14OpenWhatsAppContact() {
  const e = HYPE.event || {};
  const message = encodeURIComponent(
    `Olá! Quero informações sobre ${e.name || e.artist_name || "um evento da HYPE"}.`
  );
  window.open(`https://wa.me/${HYPE_V15_CONTACT_PHONE_WA}?text=${message}`, "_blank", "noopener");
}

function hypeV14ShareWhatsApp() {
  const text = encodeURIComponent(hypeV14CurrentShareText());
  window.open(`https://wa.me/?text=${text}`, "_blank", "noopener");
}

async function hypeV14ShareEvent() {
  const e = HYPE.event || {};
  const data = {
    title: `${e.artist_name || e.name || "HYPE LOUNGE CLUB"} — HYPE`,
    text: hypeV14CurrentShareText().replace(location.href, "").trim(),
    url: location.href
  };
  if (navigator.share) {
    try { await navigator.share(data); return; } catch (_) {}
  }
  try {
    await navigator.clipboard.writeText(hypeV14CurrentShareText());
    hypeNotify("Link do evento copiado.");
  } catch (_) {
    hypeV14ShareWhatsApp();
  }
}

function hypeV14OpenMap() {
  window.open(HYPE_V15_MAP_URL, "_blank", "noopener");
}

function hypeV14ScrollToTickets() {
  const target = document.getElementById("hypeCheckoutAnchor") || document.getElementById("ticketForm") || document.getElementById("ticketBox");
  if (!target) return;
  const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - (document.querySelector(".top-nav")?.offsetHeight || 0) - 16);
  try { window.scrollTo({top, behavior:"instant"}); }
  catch (_) { window.scrollTo(0,top); }
}

function hypeV14ChooseLot(lotId) {
  const lot = (HYPE.lots || []).find(x => Number(x.id) === Number(lotId));
  if (!lot || !hypeStatus(lot).canBuy) return;
  const select = document.getElementById("ticketType");
  if (select) select.value = String(lotId);
  updatePrice();
  hypeV14RenderLots();
  hypeV14ScrollToTickets();
}

function hypeV14RenderLots() {
  const grid = document.getElementById("v14LotGrid");
  if (!grid) return;

  const lots = HYPE.lots || [];
  const selectedId = document.getElementById("ticketType")?.value || "";
  const gender = document.getElementById("clientGender")?.value || "Feminino";

  if (!lots.length) {
    grid.innerHTML = `<div class="event-empty">Nenhum ingresso disponível para este evento.</div>`;
    hypeV14SetText("v14StickyText", "Ingressos indisponíveis");
    return;
  }

  grid.innerHTML = lots.map(lot => {
    const state = hypeStatus(lot);
    const available = lot.quantity_total > 0 ? Math.max(0, Number(lot.quantity_available || 0)) : null;
    const total = Number(lot.quantity_total || 0);
    const hot = available !== null && available > 0 && (available <= 20 || (total > 0 && available / total <= .20));
    const stockText = available === null
      ? "Venda disponível"
      : hot
        ? "🔥 ÚLTIMOS INGRESSOS"
        : state.canBuy ? "Disponível agora" : state.label;
    const active = String(lot.id) === String(selectedId);
    const disabled = !state.canBuy;
    const femalePrice = getLotGenderPrice(lot, "Feminino");
    const malePrice = getLotGenderPrice(lot, "Masculino");
    const genderKey = String(gender || "").trim().toLowerCase();
    const femaleSelected = genderKey.startsWith("f");
    const maleSelected = genderKey.startsWith("m");

    return `
      <button type="button" class="v14-lot-card ${active ? "active" : ""} ${disabled ? "disabled" : ""}"
        onclick="hypeV14ChooseLot(${Number(lot.id)})" ${disabled ? "disabled" : ""}>
        <span class="v14-lot-status">${hypeEscape(state.label)}</span>
        <small>${hypeEscape(lot.sector || "INGRESSO")}</small>
        <strong>${hypeEscape(lot.name || lot.sector || "Ingresso HYPE")}</strong>
        <div class="v15-gender-prices">
          <div class="v15-gender-price ${femaleSelected ? "selected" : ""}">
            <span>♀ FEMININO</span><b>${hypePriceLabel(femalePrice)}</b>
          </div>
          <div class="v15-gender-price ${maleSelected ? "selected" : ""}">
            <span>♂ MASCULINO</span><b>${hypePriceLabel(malePrice)}</b>
          </div>
        </div>
        <div class="v14-lot-stock ${hot ? "hot" : ""}">${hypeEscape(stockText)}</div>
        <div style="margin-top:8px;font-size:10px;color:var(--muted)">${(femalePrice <= 0 || malePrice <= 0) ? `${femalePrice <= 0 ? `♀ Feminino FREE${hypeGenderFreeUntilActiveV407(lot,"Feminino") ? ` até ${hypeEscape(hypeGenderFreeUntilLabelV407(lot,"Feminino"))}` : ""}` : ""}${femalePrice <= 0 && malePrice <= 0 ? " • " : ""}${malePrice <= 0 ? `♂ Masculino FREE${hypeGenderFreeUntilActiveV407(lot,"Masculino") ? ` até ${hypeEscape(hypeGenderFreeUntilLabelV407(lot,"Masculino"))}` : ""}` : ""} • sem PIX e sem taxa` : `+ taxa de serviço ${hypeFormatMoney(HYPE_SERVICE_FEE)} no PIX`}</div>
      </button>`;
  }).join("");

  const current = lots.find(l => String(l.id) === String(selectedId)) || lots.find(l => hypeStatus(l).canBuy);
  if (current) {
    hypeV14SetText(
      "v14StickyText",
      `${current.sector || current.name} • F ${hypePriceLabel(getLotGenderPrice(current, "Feminino"))} • M ${hypePriceLabel(getLotGenderPrice(current, "Masculino"))}`
    );
  } else {
    hypeV14SetText("v14StickyText", "Escolha seu ingresso");
  }
}

function hypeV14Render() {
  const root = document.getElementById("v14Spotlight");
  if (!root) return;

  const e = HYPE.event || {};
  hypeV14SetText("v14Artist", e.artist_name || e.name || "HYPE LOUNGE CLUB");
  hypeV14SetText("v14EventName", e.name || "Evento HYPE");
  hypeV14SetText("v14EventDescription", e.description || "Uma noite para viver a experiência HYPE.");

  const meta = document.getElementById("v14EventMeta");
  if (meta) {
    const chips = [
      e.event_date ? `📅 ${hypeEventDate(e)}` : "",
      e.opening_time ? `🕦 ${String(e.opening_time).slice(0,5)}` : "",
      e.venue ? `📍 ${e.venue}` : ""
    ].filter(Boolean);
    meta.innerHTML = chips.map(x => `<span class="v14-meta-chip">${hypeEscape(x)}</span>`).join("");
  }

  const image = document.getElementById("v14HeroImage");
  const placeholder = document.getElementById("v14HeroPlaceholder");
  const bg = document.getElementById("v14SpotlightBg");
  if (e.cover_image) {
    if (image) {
      image.src = e.cover_image;
      image.alt = `Arte do evento ${e.name || "HYPE"}`;
      image.style.display = "block";
    }
    if (placeholder) placeholder.style.display = "none";
    if (bg) bg.style.backgroundImage = `url(${JSON.stringify(e.cover_image)})`;
  } else {
    if (image) {
      image.removeAttribute("src");
      image.style.display = "none";
    }
    if (placeholder) placeholder.style.display = "grid";
    if (bg) bg.style.backgroundImage = "none";
  }

  const artists = hypeV14Artists(e);
  const lineup = document.getElementById("v14Lineup");
  const track = document.getElementById("v14LineupTrack");
  if (lineup && track) {
    if (artists.length) {
      lineup.style.display = "block";
      track.innerHTML = artists.map((artist, index) =>
        `<span class="v14-lineup-item">${String(index + 1).padStart(2,"0")} • ${hypeEscape(artist)}</span>`
      ).join("");
    } else {
      lineup.style.display = "none";
      track.innerHTML = "";
    }
  }

  const mapButton = document.getElementById("v14MapButton");
  if (mapButton) mapButton.style.display = "";

  hypeV14Tick();
  hypeV14RenderLots();
  hypeV14InitInteractions();
}

function hypeV14InitInteractions() {
  if (!hypeV14Observer && "IntersectionObserver" in window) {
    hypeV14Observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          hypeV14Observer.unobserve(entry.target);
        }
      });
    }, { threshold: .12 });
  }
  document.querySelectorAll(".v14-reveal:not(.visible)").forEach(el => {
    if (hypeV14Observer) hypeV14Observer.observe(el);
    else el.classList.add("visible");
  });

  if (!hypeV14ParallaxBound) {
    const wrap = document.getElementById("v14ArtWrap");
    const image = document.getElementById("v14HeroImage");
    if (wrap && image) {
      wrap.addEventListener("mousemove", ev => {
        if (window.matchMedia("(max-width: 720px)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const r = wrap.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width - .5;
        const y = (ev.clientY - r.top) / r.height - .5;
        image.style.transform = `rotateY(${x * 8 - 4}deg) rotateX(${-y * 6 + 1}deg) translateZ(0)`;
      });
      wrap.addEventListener("mouseleave", () => {
        image.style.transform = "rotateY(-4deg) rotateX(1deg) translateZ(0)";
      });
      hypeV14ParallaxBound = true;
    }
  }
}


/* ========================= V16: VENDAS / GESTAO ========================= */

async function loadV16AdminData() {
  if (HYPE.role !== "admin" || !HYPE.selectedEventId) {
    HYPE.promoters = [];
    renderV16Management();
    return;
  }
  const params = { p_username:HYPE.user, p_password:HYPE.pass, p_event_id:Number(HYPE.selectedEventId) };
  try {
    const promoterResult = await sbRpc("staff_list_promoters_v61", params);
    HYPE.promoters = Array.isArray(promoterResult) ? promoterResult : [];
  } catch (_) {
    const promoterResult = await sbRpc("staff_list_promoters_v16", params);
    HYPE.promoters = Array.isArray(promoterResult) ? promoterResult : [];
  }
  renderV16Management();
}

function renderV16Management() {
  const pList = document.getElementById("v16PromoterList");
  if (pList) pList.innerHTML = (HYPE.promoters || []).length ? HYPE.promoters.map(p => `
    <div class="v16-manage-row"><div><b>${hypeEscape(p.name)}</b><small>Código: ${hypeEscape(p.code)} • ${Number(p.paid_count||0)} PAGO • ${Number(p.free_count||0)} FREE • ${hypeFormatMoney(p.revenue||0)}</small><small style="color:#7dd3fc">Faturamento e ranking consideram somente PAGO.</small></div><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="btn-action" onclick="copyPromoterLinkV16(${Number(p.id)})">🔗 COPIAR LINK</button><button class="btn-action" onclick="togglePromoterV16(${Number(p.id)})">${p.active ? "DESATIVAR" : "ATIVAR"}</button></div></div>`).join("") : '<div class="info-note">Nenhum promoter cadastrado neste evento.</div>';
}

function hypePromoterSlugV16(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
}

function hypeNextPromoterCodeV16(name) {
  const base = hypePromoterSlugV16(name) || "PROMOTER";
  const used = new Set((HYPE.promoters || []).map(p => String(p.code || "").trim().toUpperCase()));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

async function createPromoterV16() {
  if (HYPE.role !== "admin") return alert("Somente o Admin pode gerenciar promoters.");
  if (!HYPE.selectedEventId) return alert("Selecione um evento.");
  const name = document.getElementById("v16PromoterName")?.value.trim() || "";
  if (!name) return alert("Informe o nome do promoter.");
  const code = hypeNextPromoterCodeV16(name);
  try {
    await sbRpc("staff_upsert_promoter_v16", {p_username:HYPE.user,p_password:HYPE.pass,p_event_id:Number(HYPE.selectedEventId),p_id:0,p_name:name,p_code:code,p_active:true});
    document.getElementById("v16PromoterName").value="";
    await loadV16AdminData();
    const created = (HYPE.promoters || []).find(p => String(p.code || "").toUpperCase() === code);
    hypeNotify(`Promoter cadastrado. Link oficial gerado automaticamente.`);
    if (created) await copyPromoterLinkV16(Number(created.id));
  } catch (err) { alert(hypeUserMessage(err, "Não foi possível salvar o promoter.")); }
}


async function copyPromoterLinkV16(id) {
  const p = (HYPE.promoters || []).find(x => Number(x.id) === Number(id));
  if (!p) return alert("Promoter não encontrado.");
  if (!HYPE.selectedEventId) return alert("Selecione um evento.");
  const url = new URL("https://hypeloungeclub.com.br/cliente.html");
  url.searchParams.set("event", String(Number(HYPE.selectedEventId)));
  url.searchParams.set("promoter", String(p.code || "").trim().toUpperCase());
  const link = url.toString();
  try {
    await navigator.clipboard.writeText(link);
    hypeNotify(`Link oficial de ${p.name} copiado.`);
  } catch (_) {
    window.prompt("Copie o link oficial do promoter:", link);
  }
}

async function togglePromoterV16(id) {
  const p=(HYPE.promoters||[]).find(x=>Number(x.id)===Number(id)); if(!p)return;
  try { await sbRpc("staff_upsert_promoter_v16", {p_username:HYPE.user,p_password:HYPE.pass,p_event_id:Number(HYPE.selectedEventId),p_id:Number(p.id),p_name:p.name,p_code:p.code,p_active:!p.active}); await loadV16AdminData(); } catch(err){ alert(hypeUserMessage(err, "Não foi possível atualizar o promoter.")); }
}

function renderV16Dashboard() {
  const panel=document.getElementById("v16DashboardPanel"); if(!panel)return;
  const eventSelect=document.getElementById("v16DashboardEvent");
  const allEvents=HYPE.adminEvents?.length ? HYPE.adminEvents : HYPE.events || [];
  const history=Boolean(HYPE.showFinanceHistoryV202);
  const events=history?allEvents:hypeVisibleOperationalEventsV202(allEvents);
  if(eventSelect){
    const firstDashboard=eventSelect.dataset.hypeDashboardInitializedV170 !== "1";
    const firstId=hypeVisibleOperationalEventsV202(allEvents)[0]?.id || events[0]?.id || 0;
    const currentValue=firstDashboard ? String(firstId) : String(eventSelect.value || firstId);
    eventSelect.dataset.hypeDashboardInitializedV170="1";
    eventSelect.innerHTML=(history?'<option value="all">TODOS OS EVENTOS (HISTÓRICO)</option>':'')+
      events.map(e=>`<option value="${Number(e.id)}">${hypeEscape(e.name||"Evento")}</option>`).join("");
    if(!events.length)eventSelect.innerHTML='<option value="">Nenhuma festa atual</option>';
    eventSelect.value=[...eventSelect.options].some(o=>o.value===currentValue)
      ?currentValue:String(firstId||"");
    if(eventSelect.value==="" && eventSelect.options.length)eventSelect.selectedIndex=0;
  }
  const selectedValue=eventSelect?.value||"";
  const historyAll=history && selectedValue==="all";
  const eventId=historyAll ? 0 : (Number(selectedValue)||(!history?hypeActiveEventIdV171():0));
  const list=(HYPE.tickets||[]).filter(t=>historyAll||(eventId>0&&Number(t.event_id)===eventId&&hypeInSalesPeriodV280(t,history)));
  const guestList=(HYPE.guestLists||[]).filter(t=>historyAll||(eventId>0&&Number(t.event_id)===eventId&&hypeInSalesPeriodV280(t,history)));
  const confirmed=list.filter(t=>t.payment_status==="Pago");
  const paid=confirmed.filter(t=>Number(t.price||0)>0);
  const free=confirmed.filter(t=>Number(t.price||0)<=0);
  const revenue=paid.reduce((s,t)=>s+Number(t.price||0),0);
  const allAccess=[...confirmed,...guestList];
  const female=allAccess.filter(t=>String(t.gender||"").toLowerCase()==="feminino").length;
  const male=allAccess.filter(t=>String(t.gender||"").toLowerCase()==="masculino").length;
  const discounts=paid.reduce((s,t)=>s+Number(t.discount_amount||0),0);
  const entered=confirmed.filter(t=>t.entry_status==="Entrada utilizada").length + guestList.filter(t=>t.guest_status==="Entrou").length;
  const set=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=v;};
  set("v16DashSold",paid.length); set("v16DashFree",free.length); set("v16DashList",guestList.length); set("v16DashRevenue",hypeFormatMoney(revenue)); set("v16DashFemale",female); set("v16DashMale",male); set("v16DashDiscount",hypeFormatMoney(discounts)); set("v16DashEntered",entered);
  const sectors={}; confirmed.forEach(t=>{const k=t.sector||t.lot_name||"Outro"; sectors[k]=(sectors[k]||0)+1;}); if(guestList.length) sectors["Lista"]=(sectors["Lista"]||0)+guestList.length;
  const methods={}; paid.forEach(t=>{const k=String(t.payment_method||"Manual").trim()||"Manual"; if(!methods[k]) methods[k]={count:0,total:0}; methods[k].count++; methods[k].total+=Number(t.price||0);});
  const portariaMethods={}; guestList.filter(t=>String(t.source||"").toLowerCase().includes("portaria")).forEach(t=>{const k=String(t.payment_method||"Não informado").trim()||"Não informado";portariaMethods[k]=(portariaMethods[k]||0)+1;});
  const promoters={}; paid.filter(t=>t.promoter_code).forEach(t=>{promoters[t.promoter_code]=(promoters[t.promoter_code]||0)+1;});
  const breakdown=document.getElementById("v16DashboardBreakdown");
  const promoterRanking = Object.entries(promoters).sort((a,b)=>b[1]-a[1]);
  const methodText=Object.entries(methods).map(([k,v])=>`${hypeEscape(k)}: ${v.count} • ${hypeFormatMoney(v.total)}`).join(" | ");
  const portariaMethodText=Object.entries(portariaMethods).map(([k,v])=>`${hypeEscape(k)}: ${v}`).join(" | ");
  if(breakdown) breakdown.innerHTML=`${!history&&hypeSalesPeriodLabelV280(eventId)?`<div><b>Período gerencial</b><span>${hypeEscape(hypeSalesPeriodLabelV280(eventId))} • Consulte o histórico financeiro para o total integral da festa.</span></div>`:""}<div><b>Por tipo</b><span>PAGO: ${paid.length} • FREE: ${free.length} • LISTA/CADASTRO: ${guestList.length}</span></div><div><b>Formas de pagamento das vendas</b><span>${methodText||"Sem vendas pagas"}</span></div><div><b>Cadastros da Portaria</b><span>${portariaMethodText||"Sem cadastro na Portaria"}</span></div><div><b>Por setor</b><span>${Object.entries(sectors).map(([k,v])=>`${hypeEscape(k)}: ${v}`).join(" • ")||"Sem movimentação"}</span></div><div><b>Ranking de promoters (pagos)</b><span>${promoterRanking.map(([k,v],i)=>`${i+1}º ${hypeEscape(k)}: ${v}`).join(" • ")||"Sem vendas pagas por promoter"}</span></div>`;
}

/* ========================= AUTO SYNC V16.10 ========================= */
let hypeAutoSyncLastAt = 0;

function hypeAutoSyncEditing() {
  const active = document.activeElement;
  if (!active || !active.closest) return false;
  return Boolean(active.closest('form, .panel-box, .ticket-admin-card') && ['INPUT','SELECT','TEXTAREA'].includes(active.tagName));
}

async function hypeAutoSyncNow(force = false) {
  if (document.hidden) return;
  if (!force && Date.now() - hypeAutoSyncLastAt < 10000) return;
  if (hypeAutoSyncEditing()) return;
  hypeAutoSyncLastAt = Date.now();

  try {
    // Cliente: busca novamente eventos, lotes, preços e disponibilidade no Supabase.
    if (document.getElementById('ticketForm')) {
      await refreshClientCatalogSafely();
      await refreshCurrentOrderStatus(false).catch(()=>{});
      return;
    }

    // Admin: atualiza pedidos e valores sem exigir F5 quando a página volta ao foco.
    if (document.getElementById('adminPass') && HYPE.user && HYPE.pass) {
      const peopleBefore = hypeAdminPeopleSignatureV91();
      const catalogBefore = hypeClientCatalogSignatureV91();

      await loadPublicState();
      await loadStaffTickets(document.getElementById('searchInput')?.value || '');
      if (['admin','gerente'].includes(HYPE.role)) {
        await loadAdminEvents();
        if (HYPE.selectedEventId) await loadAdminLots(HYPE.selectedEventId).catch(()=>{});
      }

      const peopleChanged = peopleBefore !== hypeAdminPeopleSignatureV91();
      const catalogChanged = catalogBefore !== hypeClientCatalogSignatureV91();

      if (catalogChanged) {
        renderAdminEvents();
        renderConfigTickets();
      }
      if (peopleChanged) {
        renderClientsTable();
        await loadV16AdminData().catch(()=>{});
        renderV16Dashboard();
      }
      return;
    }

    // Portaria: atualiza eventos, contadores e últimas entradas ao entrar/voltar para a aba.
    if (document.getElementById('portariaPass') && HYPE.user && HYPE.pass) {
      await portariaLoadEvents();
      await portariaRefreshDashboard(false);
    }
  } catch (err) {
    // Sincronização automática fica silenciosa; a tela continua utilizável.
    console.warn('[HYPE][auto-sync]', err);
  }
}

// Resolve também o cache de navegação do celular (voltar/avançar), que pode
// restaurar uma tela antiga sem disparar DOMContentLoaded novamente.
window.addEventListener('pageshow', () => setTimeout(() => hypeAutoSyncNow(false), 180));
window.addEventListener('focus', () => hypeAutoSyncNow(false));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) hypeAutoSyncNow(false);
});

/* ========================= BOOT ========================= */

document.addEventListener('DOMContentLoaded', async () => {
  try {
    if (document.getElementById('ticketForm')) {
      await initClient();
    } else if (document.getElementById('adminPass')) {
      await initAdmin();
    } else if (document.getElementById('portariaPass')) {
      await initPortaria();
    } else if (document.getElementById('eventManagerForm') || document.getElementById('eventAdminUser')) {
      await initEventManager();
    }
  } catch (err) {
    console.error(err);
    alert(hypeUserMessage(err, 'Não foi possível inicializar o sistema. Verifique sua conexão e tente novamente.'));
  }
});
