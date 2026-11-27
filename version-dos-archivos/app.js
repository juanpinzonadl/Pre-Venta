/* =====================================================================
   1) CONFIGURACIÓN DE SUPABASE
   Supabase → Project Settings → API: copia la «Project URL» y la clave
   «anon public» (es pública por diseño; los datos los protege RLS, ver supabase.sql).
   Si las dejas en null, la página usa los datos precargados (bloque seed) en memoria.
   ===================================================================== */
const SUPABASE_URL = null;      // p. ej. "https://abcdxyz.supabase.co"
const SUPABASE_ANON_KEY = null; // p. ej. "eyJhbGciOi..."
const ALLOWED_DOMAIN = "avaldigitallabs.com"; // validación en la UI; la restricción real está en las políticas RLS
const T_EMPRESAS = "empresas", T_CONFIG = "config", CONFIG_ID = "screener";
const SUPABASE_ESM = "https://esm.sh/@supabase/supabase-js@2";
const backendOn = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
const XLSX_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";

/* =====================================================================
   2) MODELO DE DATOS — nombres neutros (independientes de la fuente)
   ===================================================================== */
const FIELDS = [
  // key, encabezado en la plantilla, tipo
  ["nombre", "Empresa", "text"],
  ["tipo", "Tipo", "text"],
  ["pais", "País", "text"],
  ["region", "Región", "text"],
  ["industria", "Industria", "text"],
  ["sector", "Sector", "text"],
  ["ticker", "Ticker / NIT", "text"],
  ["fuente", "Fuente", "text"],
  ["bolsa", "Bolsa", "text"],
  ["market_cap_usd_m", "Market cap (USD M)", "num"],
  ["rev_emp", "Ingresos/empleado (USD)", "num"],
  ["rev_emp_ind", "Ingresos/empleado – Industria", "num"],
  ["op_margin", "Margen operativo", "pct"],
  ["op_margin_ind", "Margen operativo – Industria", "pct"],
  ["gross_margin", "Margen bruto", "pct"],
  ["gross_margin_ind", "Margen bruto – Industria", "pct"],
  ["roe", "ROE", "pct"],
  ["roe_ind", "ROE – Industria", "pct"],
  ["sga", "SG&A / Ingresos", "pct"],
  ["sga_ind", "SG&A / Ingresos – Industria", "pct"],
  ["asset_turn", "Rotación de activos", "num"],
  ["asset_turn_ind", "Rotación de activos – Industria", "num"],
  ["inv_turn", "Rotación de inventario", "num"],
  ["inv_turn_ind", "Rotación de inventario – Industria", "num"],
  ["rev_growth", "Crec. ingresos", "pct"],
  ["rev_growth_ind", "Crec. ingresos – Industria", "pct"],
  ["capex_growth", "Crec. CapEx", "pct"],
  ["capex_growth_ind", "Crec. CapEx – Industria", "pct"],
  ["revenue_usd_m", "Ingresos (USD M)", "num"],
  ["fcf_usd_m", "FCF (USD M)", "num"],
  ["debt_equity", "Deuda / Patrimonio", "num"],
  ["current_ratio", "Current ratio", "num"],
  ["notas", "Notas", "text"],
];
const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const HEADER_MAP = new Map();
FIELDS.forEach(([k, h]) => { HEADER_MAP.set(norm(h), k); HEADER_MAP.set(norm(k), k); });
// Encabezados del export del screener de Investing.com (y de la plantilla anterior)
const ALIASES = {
  "Name": "nombre", "Full Ticker": "ticker", "Sector": "sector", "Industry": "industria", "Country": "pais",
  "Market Cap": "_mcap_usd", "Debt / Equity": "debt_equity", "Current Ratio": "current_ratio",
  "Revenue Per Employee": "_rev_emp_usd_m", "Operating Income Margin": "op_margin", "Operating Margin": "op_margin",
  "Gross Margin": "gross_margin", "Revenue Growth": "rev_growth", "5 Year Revenue Growth": "rev_growth",
  "Asset Turnover": "asset_turn", "Inventory Turnover": "inv_turn", "Return on Common Equity": "roe", "Return on Equity": "roe",
  "Capital Expenditures Growth": "capex_growth", "Total Revenue": "_revenue_usd", "Revenue": "_revenue_usd",
  "Crec. ingresos 5A": "rev_growth", "Crec. CapEx 5A": "capex_growth",
  "Crec. ingresos 5A – Industria": "rev_growth_ind", "Crec. CapEx 5A – Industria": "capex_growth_ind",
};
Object.entries(ALIASES).forEach(([h, k]) => HEADER_MAP.set(norm(h), k));
HEADER_MAP.set(norm("Ticker"), "_ticker_corto"); // en Investing «Ticker» viene sin bolsa; se usa «Full Ticker»
const SPECIAL = { _mcap_usd: ["market_cap_usd_m", 1e-6, "num"], _rev_emp_usd_m: ["rev_emp", 1e6, "num"], _revenue_usd: ["revenue_usd_m", 1e-6, "num"] };
// Prefijo de bolsa (Full Ticker «BVC:ECOPETROL») → [país, región]. Una bolsa que no esté aquí
// se importa igual, con el código de la bolsa como país y región «Otra».
const EXCHANGES = {
  BVC: ["Colombia", "LatAm"], SNSE: ["Chile", "LatAm"], BASE: ["Argentina", "LatAm"], BCBA: ["Argentina", "LatAm"],
  BMV: ["México", "LatAm"], BIVA: ["México", "LatAm"], BVL: ["Perú", "LatAm"], BVMF: ["Brasil", "LatAm"],
  BOVESPA: ["Brasil", "LatAm"], B3: ["Brasil", "LatAm"], GYSE: ["Ecuador", "LatAm"], BVQ: ["Ecuador", "LatAm"],
  BVPA: ["Panamá", "LatAm"], BVCR: ["Costa Rica", "LatAm"], BVES: ["El Salvador", "LatAm"],
  JMSE: ["Jamaica", "Caribe"], BER: ["Bermudas", "Caribe"],
  BME: ["España", "Europa"], BDM: ["España", "Europa"], ZGSE: ["Croacia", "Europa"], BELEX: ["Serbia", "Europa"],
};
const ES_FONDO = n => /\bSICAV\b|S\.I\.C\.A\.V|\bSOCIMI\b|\bFondo\b|\bFund\b/i.test(n || "");

const METRICS = [ // métricas del score: [key, etiqueta, modo]  modo: ratio | pct | pctInv (más alto = peor)
  ["rev_emp", "Ingresos/empleado", "ratio"],
  ["op_margin", "Margen operativo", "pct"],
  ["gross_margin", "Margen bruto", "pct"],
  ["roe", "ROE", "pct"],
  ["sga", "SG&A / Ingresos", "pctInv"],
  ["asset_turn", "Rotación de activos", "ratio"],
  ["inv_turn", "Rotación de inventario", "ratio"],
  ["rev_growth", "Crec. ingresos", "pct"],
  ["capex_growth", "Crec. CapEx", "pct"],
];
const COMPONENTS = [
  ["productividad", "Productividad", ["rev_emp"]],
  ["rentabilidad", "Rentabilidad", ["op_margin", "gross_margin", "roe"]],
  ["eficiencia", "Eficiencia", ["sga", "asset_turn", "inv_turn"]],
  ["crecimiento", "Crecimiento", ["rev_growth"]],
  ["inversion", "Inversión", ["capex_growth"]],
];
const DEFAULT_CFG = {
  w_productividad: 0.30, w_rentabilidad: 0.25, w_eficiencia: 0.20, w_crecimiento: 0.15, w_inversion: 0.10,
  sensibilidad: 250, umbral: 60, mcap_min: 100, ingresos_min: 50, fcf_min: 0, de_max: 2, cr_min: 1, min_grupo: 5,
};
const median = a => { const s = a.filter(has).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Grupo de comparación: la industria si viene en los datos; si no, Financiero / No financiero
// (heurística: los bancos y aseguradoras no reportan current ratio ni rotación de activos).
// Sector estimado por palabras clave del nombre (solo si el archivo no trae Industry ni Sector).
// El orden importa: gana la primera regla que coincide.
const SECTOR_RULES = [
  ["Financiero", /\b(banco|bank|banc|banka|financ|seguro|insur|reasegur|osiguranj|leasing|cr[eé]dito|credit|sagicor|ncb|supervielle|galicia|bci|bicecorp|itau|davivienda|cibest|bolivar|mapfre|alantra|nuam|bolsa|burza|stock exchange|mercados|titularizadora|mayberry|eppley|axon partners|valores|corredor|a\.?f\.?p|pensi[oó]n|barita|jmmb|scotia|invercap)\w*/i],
  ["Energía y utilities", /\b(energ|el[eé]ctric|electric|elektr|power|gas\b|gasco|metrogas|lipigas|enagas|redeia|promigas|petrol|oil\b|ecopetrol|ypf|copec|terpel|capex|edenor|transener|transmisi|transmisora|costanera|pehuenche|naturgy|iberdrola|endesa|enel|colb[uú]n|engie|aguas|water|solar|e[oó]lic|renovable|holaluz|audax|ecoener|grenergy|hidro|hydro|repsol|puntilla|celsia|interconexi|ina dd|ina d\.d|janaf|termo|combustib|fuel|lubric|antar)\w*/i],
  ["Minería y materiales", /\b(miner|mining|mina\b|cobre|copper|molymet|lithium|litio|cement|holcim|argos|acer|steel|ternium|sider|lamin|lingote|tubacex|metal|alumin|vidrio|vidrala|glass|cristal|rigolleau|qu[ií]mic|quim|chemical|oxiquim|enaex|celulosa|ence\b|cmpc|masisa|papel|paper|iberpapel|miquel y costas|cart[oó]n|forest|madera|pintur|paint|pl[aá]stic|fiplasto|envase|empaque|carboclor|sqm|petroqu|fertiliz|potasio|salitre|carb[oó]n|f[oó]sforo|cer[aá]mic|\bcap\b|cintac|enka)\w*/i],
  ["Agro, alimentos y bebidas", /\b(agr[ií]c|agric|agro|aliment|food|az[uú]car|sugar|iansa|ingenio|ca[nñ]a\b|riopaila|ledesma|vi[nñ]|wine|bodega|cervec|brew|beverag|bebida|wisynco|l[aá]cte|dairy|cream|frigor|pesquer|pescanova|fish|salm[oó]n|aquachile|camanchaca|blumar|camar|molino|mlin|harin|flour|morixe|nutresa|colombina|carozzi|deoleo|viscofan|natac|ganad|caf[eé]|coffee|teas?\b|spice|honey bun|broiler|producers|fresh|tabac|tobacco|morris|carreras|seprod|grace|cacao|chocolate|pasta|aceite|av[ií]col|poultry|fruticol|cresud|juramento|kutjevo|granolio|zito|podravka|atlantic grupa|ledo|kra[sš]|pivovar|caribbean flavours)\w*/i],
  ["Retail y consumo", /\b(retail|falabella|cencosud|ripley|hites|tricot|forus|smu\b|hipermarc|tienda|supermerc|almac[eé]n|store|depot|hardware|textil|fabricato|coltejer|moda|fashion|calzado|shoe|grimoldi|adolfo dominguez|inditex|dise[nñ]o textil|favorita|consumo|hogar|home|muebl|furnit|perfum|puig|cosm[eé]t|jugue|electrodom|longvie|domec|grocery|lojas|konzum|trading|distributor|importadora|paramount|stationery|fontana|tokic)\w*/i],
  ["Salud", /\b(salud|health|cl[ií]nic|clinic|hospital|pharma|farma|laborat|m[eé]dic|medic|diagn[oó]stic|oncolog|genomic|oryzon|rosenbusch|grifols|rovi|almirall|faes|bioteh|biotech|dental|las condes|banm[eé]dica|galenika|krka)\w*/i],
  ["Telecom y medios", /\b(telecom|telef[oó]n|telefon|comunicac|m[oó]vil|mobile|cable|clar[ií]n|media|medio|vocento|promotora de informaciones|studio|limners|televis|tv\b|radio|press|prensa|editorial|cellnex|digicel|entel|gleaner|ht d\.d|hrvatski telekom|mediaset|atresmedia|prisa)\w*/i],
  ["Tecnología", /\b(tecnolog|technolog|software|digital|sistemas|inform[aá]t|amadeus|indra|sonda|izertis|facephi|gigas|amper|ezentis|dominion|altia|making science|lleidanet|ericsson|artificial|airtificial|inteligenc|singular people|business solutions|commcenter|image plus|data\b|computer|electronic|electr[oó]nic|semicond|internet|online|fintech|span dd)\w*/i],
  ["Industria y manufactura", /\b(gestamp|automoci|automotive|motors|talgo|nicolas correa|azkoyen|koncar|dalekovod|elecnor|duro felguera|t[eé]cnicas reunidas|arteche|sigdo koppers|djuro djakovic|brodogradil|plastik|fluidra|bearings|mirgor|battery|electro metal|maquinaria|alquiber|\bprim\b|lasco manufacturing|omni industries|industrial|industri|manufact|tehnika|jedinstvo|metalac|cateks|jetcon|auto hrvatska)\w*/i],
  ["Transporte y logística", /\b(transport|log[ií]st|navier|naviera|shipping|vapores|saam|mar[ií]tim|wharves|portuaria|jadroplov|jadrolinija|aerol|airline|aero|aviation|aena|airport|aeropuert|puerto|port\b|zona franca|ferrocarril|railway|rail\b|bus\b|express services|terminal|highway|autopista|concesion|peaje|toll|courier|cargo|mailpac|luka)\w*/i],
  ["Construcción e infraestructura", /\b(construc|estructuras|ingenier|engineer|infraestruct|obras|acs\b|acciona|sacyr|ferrovial|besalco|c[oó]ndor|conconcreto|odinsa|fcc\b|ohla|socovesa|salfacorp|echeverr[ií]a izquierdo|ingevec|institut igh|gradnja)\w*/i],
  ["Inmobiliario", /\b(inmobil|inmueble|inmocemento|metrovacesa|montebalito|raghsa|urbana|real estate|propiedad|property|properties|realty|student living|vivienda|urbaniz|desarrollos|merlin|colonial|parque arauco|plaza s\.?a|mall|centros comerciales|stanley motta)\w*/i],
  ["Turismo y ocio", /\b(hotel|turis|touris|resort|casino|enjoy|cirsa|supreme ventures|amusement|entertainment|edreams|bytetravel|hbx|margaritaville|plava laguna|ilirija|imperial|dubrovnik|helios faros|jadran|maistra|valamar|arena hospitality|juego|gaming|restaurant|catering|viaje|travel|cruise|dolphin|ocio|leisure|melia|nh hotel|club|blanco y negro|azul azul|cruzados|feria)\w*/i],
  ["Servicios", /\b(prosegur|catenon|llorente|consult|educat|education|servicios|services|seguridad|security)\w*/i],
  ["Holding / inversiones", /\b(inversion|inversora|investment|invest|holding|quinenco|almendral|matriz|grupa|participac|capital\b|cartera|patrimon|grupo empresarial|ventures|profithol)\w*/i],
];
function sectorEstimado(nombre) {
  for (const [sec, re] of SECTOR_RULES) if (re.test(nombre || "")) return sec;
  return null;
}
// Grupo de comparación: Industry > Sector del archivo > sector estimado por nombre > Financiero/Otro por métricas.
function grupoDe(c) {
  if (c.industria) return c.industria;
  if (c.sector) return c.sector;
  const est = sectorEstimado(c.nombre);
  if (est) return est;
  const sinBalanceOperativo = !has(c.current_ratio) && !has(c.asset_turn) && has(c.op_margin) && c.op_margin >= 0.3;
  return sinBalanceOperativo ? "Financiero" : "Sin clasificar";
}
let cfg = { ...DEFAULT_CFG };

/* =====================================================================
   3) SCORING — misma lógica de la hoja de cálculo
   ===================================================================== */
const clamp = x => Math.max(0, Math.min(100, x));
const has = v => typeof v === "number" && isFinite(v);
function metricScore(c, key, mode) {
  const v = c[key], ind = c._bench?.[key];
  if (!has(v) || !has(ind)) return null;
  if (mode === "ratio") return ind === 0 ? null : clamp(50 - (v - ind) / Math.abs(ind) * 50);
  if (mode === "pct") return clamp(50 - (v - ind) * cfg.sensibilidad);
  return clamp(50 + (v - ind) * cfg.sensibilidad); // pctInv
}
const avg = a => { const n = a.filter(has); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : null; };
function evaluate(c) {
  const ms = {}; METRICS.forEach(([k, , m]) => ms[k] = metricScore(c, k, m));
  const comps = {}; COMPONENTS.forEach(([k, , keys]) => comps[k] = avg(keys.map(x => ms[x])));
  let num = 0, den = 0;
  COMPONENTS.forEach(([k]) => { if (has(comps[k])) { num += comps[k] * cfg["w_" + k]; den += cfg["w_" + k]; } });
  const score = den ? num / den : null;
  // Capacidad: se exige una medida de tamaño (market cap o ingresos) y se evalúan los criterios con dato.
  // En financieras no se evalúan deuda/patrimonio ni current ratio (son estructuralmente distintos).
  const fin = c.grupo.startsWith("Financiero") || /banc|segur|financ|insur|bank/i.test(c.industria || c.sector || "");
  const checks = [];
  if (has(c.market_cap_usd_m)) checks.push(c.market_cap_usd_m >= cfg.mcap_min);
  if (has(c.revenue_usd_m)) checks.push(c.revenue_usd_m >= cfg.ingresos_min);
  const hasSize = checks.length > 0;
  if (has(c.fcf_usd_m)) checks.push(c.fcf_usd_m >= cfg.fcf_min);
  if (!fin && has(c.debt_equity)) checks.push(c.debt_equity <= cfg.de_max);
  if (!fin && has(c.current_ratio)) checks.push(c.current_ratio >= cfg.cr_min);
  const capacidad = !hasSize ? "Revisar" : checks.every(Boolean) ? "Sí" : "No";
  let cuadrante;
  if (score == null) cuadrante = "Sin datos";
  else if (score >= cfg.umbral) cuadrante = capacidad === "Sí" ? "Prioridad pre-venta" : capacidad === "No" ? "Necesita, sin capacidad" : "Necesita, validar capacidad";
  else cuadrante = capacidad === "Sí" ? "Sana, monitorear" : "Baja prioridad";
  return { ...c, ms, comps, score, capacidad, cuadrante, nMetricas: Object.values(ms).filter(has).length };
}
const CUAD_STYLE = {
  "Prioridad pre-venta": ["b-good", "●"],
  "Necesita, validar capacidad": ["b-warning", "◐"],
  "Necesita, sin capacidad": ["b-serious", "▲"],
  "Sana, monitorear": ["b-info", "○"],
  "Baja prioridad": ["b-neutral", "–"],
  "Sin datos": ["b-neutral", "?"],
};
const CAP_STYLE = { "Sí": "b-good", "No": "b-serious", "Revisar": "b-warning" };

/* =====================================================================
   3b) ANÁLISIS CUALITATIVO DE PRE-VENTA
   Reglas sobre las métricas + modelo de negocio típico del sector + perfil
   público de la empresa (Wikipedia) que se busca al abrir el detalle.
   ===================================================================== */
const VERDICT_STYLE = {
  "Buena opción": "b-good",
  "Buena, validar datos": "b-info",
  "Oportunidad futura": "b-warning",
  "No prioritaria": "b-neutral",
  "Sin datos suficientes": "b-neutral",
};
// Cómo gana dinero un negocio típico del sector y dónde suele estar el valor digital.
const SECTOR_INFO = {
  "Financiero": { modelo: "Gana principalmente por margen de intermediación (intereses de créditos menos el costo de los depósitos), comisiones y, en aseguradoras, primas menos siniestros.", angulos: ["onboarding y originación de crédito 100% digital", "modernización del core y APIs (open finance)", "analítica de riesgo y cobranza"] },
  "Energía y utilities": { modelo: "Vende o distribuye energía, gas o agua; buena parte de los ingresos viene de tarifas reguladas y contratos de largo plazo, con alta intensidad de activos.", angulos: ["medición inteligente y gestión remota de la red", "mantenimiento predictivo de activos", "autoservicio y facturación digital para clientes"] },
  "Minería y materiales": { modelo: "Extrae o transforma materias primas (minerales, cemento, acero, químicos, papel); ingresos atados a volumen y precio internacional del commodity.", angulos: ["IoT y mantenimiento predictivo en planta", "optimización de procesos y consumo energético", "trazabilidad y logística de despacho"] },
  "Agro, alimentos y bebidas": { modelo: "Produce y vende alimentos o bebidas a distribuidores, retail y exportación; márgenes sensibles al costo de insumos y a la eficiencia de distribución.", angulos: ["planeación de demanda y producción", "pedidos B2B digitales para tenderos y distribuidores", "trazabilidad del campo a la góndola"] },
  "Retail y consumo": { modelo: "Compra y revende productos a consumidores en tiendas físicas y canales en línea; vive de la rotación de inventario y del margen comercial, a veces con negocio financiero (tarjetas).", angulos: ["omnicanalidad y e-commerce", "pricing y surtido con analítica", "fidelización y datos de cliente"] },
  "Salud": { modelo: "Presta servicios de salud (clínicas, diagnóstico) o vende medicamentos y dispositivos; ingresos de aseguradoras, Estado y pacientes particulares.", angulos: ["agendamiento y telemedicina", "historia clínica y laboratorio digital", "facturación y glosas con automatización"] },
  "Telecom y medios": { modelo: "Cobra suscripciones y planes (móvil, internet, TV) o vende publicidad y contenido; negocio de base de clientes recurrente con alta inversión en red.", angulos: ["autoservicio y atención digital", "analítica de churn y venta cruzada", "modernización de BSS/OSS"] },
  "Tecnología": { modelo: "Vende software, servicios de TI o tecnología; puede ser competidor o aliado de ADL más que cliente.", angulos: ["evaluar como aliado o canal más que como cliente"] },
  "Industria y manufactura": { modelo: "Fabrica y vende bienes industriales o componentes a otras empresas; márgenes dependen de la eficiencia de planta y de la cadena de suministro.", angulos: ["MES e IIoT en planta", "mantenimiento predictivo", "configuración y cotización digital (CPQ) para clientes B2B"] },
  "Transporte y logística": { modelo: "Cobra por mover carga o personas, o por operar infraestructura (puertos, aeropuertos, concesiones viales); intensivo en activos y operación.", angulos: ["tracking y visibilidad de carga en tiempo real", "optimización de rutas y flota", "portales y pagos digitales para clientes"] },
  "Construcción e infraestructura": { modelo: "Gana por contratos de obra y concesiones; ingresos por avance de proyecto, con márgenes ajustados y alto riesgo de ejecución.", angulos: ["control de obra y BIM", "gestión digital de contratos y proveedores", "analítica de costos por proyecto"] },
  "Inmobiliario": { modelo: "Desarrolla y vende proyectos o renta inmuebles (oficinas, centros comerciales, vivienda); ingresos por ventas y cánones de arriendo.", angulos: ["gestión digital de arriendos y cobranza", "experiencia digital de compradores y arrendatarios", "proptech y analítica de ocupación"] },
  "Turismo y ocio": { modelo: "Cobra por hospedaje, entretenimiento, juegos o viajes; ingresos estacionales, sensibles a la ocupación y a la distribución por intermediarios.", angulos: ["reservas directas y revenue management", "experiencia digital del huésped", "CRM y fidelización"] },
  "Servicios": { modelo: "Presta servicios a empresas o personas (seguridad, consultoría, educación); el principal costo es la gente.", angulos: ["gestión de fuerza de trabajo en campo", "automatización de procesos internos", "portales de autoservicio para clientes"] },
  "Holding / inversiones": { modelo: "Tiene participaciones en otras empresas; sus ingresos son dividendos y resultados de sus filiales, así que la operación real está en ellas.", angulos: ["entrar por las filiales operativas, no por la holding"] },
};
// Qué significa cada brecha y qué se le puede ofrecer.
const GAP_INFO = {
  rev_emp: ["genera menos ingreso por empleado que sus pares: señal de procesos manuales o intensivos en gente", "automatización de procesos y autoservicio"],
  op_margin: ["su margen operativo está por debajo de sus pares: la operación le cuesta más", "eficiencia operativa y digitalización de back-office"],
  gross_margin: ["su margen bruto es menor: compra, produce o fija precios peor que sus pares", "analítica de precios, compras y costos"],
  roe: ["rentabiliza peor su patrimonio que sus pares", "nuevos modelos de ingreso y analítica de rentabilidad"],
  sga: ["gasta más en ventas y administración que sus pares", "canales digitales de venta y servicio"],
  asset_turn: ["saca menos ventas de sus activos que sus pares", "uso eficiente de activos (IoT, planeación)"],
  inv_turn: ["rota su inventario más lento que sus pares", "cadena de suministro digital y planeación de demanda"],
  rev_growth: ["crece menos que sus pares: puede estar perdiendo mercado", "nuevos canales y productos digitales"],
  capex_growth: ["ha recortado su inversión frente a sus pares: posible rezago tecnológico", "modernización tecnológica y migración a la nube"],
};
const sectorBase = c => sectorEstimado(c.sector || "") || sectorEstimado(c.industria || "") || (c.grupo || "");
function brechaTexto(c, k, label, mode) {
  const v = c[k], b = c._bench[k];
  if (mode === "ratio") { const d = (v - b) / Math.abs(b) * 100; return `${label}: ${Math.abs(d).toFixed(0)}% ${d < 0 ? "por debajo" : "por encima"} de la referencia`; }
  const pp = (v - b) * 100;
  return `${label}: ${fmt.pct(v)} vs. ${fmt.pct(b)} de la referencia (${pp > 0 ? "+" : ""}${pp.toLocaleString("es-CO", { maximumFractionDigits: 1 })} pp)`;
}
function analizar(c) {
  const sec = sectorBase(c), info = SECTOR_INFO[sec];
  const items = METRICS.filter(([k]) => has(c.ms[k])).map(([k, label, mode]) => ({ k, label, mode, s: c.ms[k] }));
  const brechas = items.filter(x => x.s >= 58).sort((a, b) => b.s - a.s);
  const fortalezas = items.filter(x => x.s <= 42).sort((a, b) => a.s - b.s);
  const fin = c.grupo.startsWith("Financiero");
  // Capacidad de compra, en palabras
  const cap = [];
  if (has(c.market_cap_usd_m)) cap.push(`market cap de USD ${fmt.num(Math.round(c.market_cap_usd_m))} M${c.market_cap_usd_m < cfg.mcap_min ? " (bajo el mínimo)" : ""}`);
  if (has(c.revenue_usd_m)) cap.push(`ingresos de USD ${fmt.num(Math.round(c.revenue_usd_m))} M`);
  if (has(c.fcf_usd_m)) cap.push(`flujo de caja libre ${c.fcf_usd_m >= cfg.fcf_min ? "positivo" : "negativo"}`);
  if (!fin && has(c.debt_equity)) cap.push(`deuda/patrimonio de ${fmt.num(c.debt_equity)}${c.debt_equity > cfg.de_max ? " (alta)" : ""}`);
  if (!fin && has(c.current_ratio)) cap.push(`liquidez (current ratio) de ${fmt.num(c.current_ratio)}${c.current_ratio < cfg.cr_min ? " (baja)" : ""}`);
  // Riesgos y cosas a validar
  const riesgos = [];
  if (c.grupoEstimado) riesgos.push("El sector se estimó por el nombre: confirmar a qué se dedica antes de comparar con pares.");
  if (c.nMetricas < 4) riesgos.push(`Solo ${c.nMetricas} de 9 métricas tienen dato: el score es indicativo.`);
  if (c.pais === "Argentina") riesgos.push("Argentina: la inflación distorsiona crecimiento y márgenes nominales.");
  if (sec === "Holding / inversiones") riesgos.push("Es una holding: la necesidad real está en sus filiales operativas.");
  if (sec === "Tecnología") riesgos.push("Empresa de tecnología: puede ser competidor o aliado de ADL.");
  if (fin) riesgos.push("Financiera: métricas como rotación de activos y liquidez no aplican igual que en empresas operativas.");
  // Veredicto
  let veredicto;
  if (!has(c.score) || c.nMetricas < 2) veredicto = "Sin datos suficientes";
  else if (c.cuadrante === "Prioridad pre-venta") veredicto = (c.nMetricas >= 4 && !["Holding / inversiones", "Tecnología"].includes(sec) && c.grupo !== "Sin clasificar") ? "Buena opción" : "Buena, validar datos";
  else if (c.cuadrante.startsWith("Necesita")) veredicto = "Oportunidad futura";
  else veredicto = "No prioritaria";
  // Ángulos de entrada: primero los que salen de sus brechas, luego los típicos del sector
  const angulos = [...new Set([...brechas.slice(0, 2).map(b => GAP_INFO[b.k][1]), ...(info?.angulos || []).slice(0, 2)])].slice(0, 4);
  // Resumen en una frase
  const top = brechas[0];
  let resumen;
  if (veredicto === "Buena opción" || veredicto === "Buena, validar datos")
    resumen = `Muestra brechas claras frente a sus pares${top ? " (" + GAP_INFO[top.k][0] + ")" : ""} y tiene capacidad financiera para invertir en resolverlas.`;
  else if (veredicto === "Oportunidad futura")
    resumen = `Necesita transformarse${top ? " (" + GAP_INFO[top.k][0] + ")" : ""}, pero hoy su situación financiera limita la inversión: conviene una propuesta pequeña o hacerle seguimiento.`;
  else if (veredicto === "No prioritaria")
    resumen = fortalezas.length ? `Opera igual o mejor que sus pares en ${fortalezas.slice(0, 2).map(f => f.label.toLowerCase()).join(" y ")}: la urgencia de transformación es baja.` : "Está cerca del promedio de sus pares: la urgencia de transformación es baja.";
  else resumen = "No hay suficientes métricas para concluir.";
  return { veredicto, sec, info, brechas, fortalezas, cap, riesgos, angulos, resumen };
}
// --- Perfil público (cómo gana dinero) desde Wikipedia, sin clave de API ---
const SUFIJOS = /\b(s\.?\s?a\.?\s?b\.?(\s?de\s?c\.?\s?v\.?)?|s\.?\s?a\.?\s?a\.?|s\.?\s?a\.?\s?a\.?\s?i|s\.?\s?a\.?\s?i\.?\s?c\.?\s?f|s\.?\s?a\.?\s?c\.?\s?i\.?\s?f?(\s?e\s?i)?|s\.?\s?a\.?\s?u|s\.?\s?p\.?\s?a|s\.?\s?a|sadp|ltd|limited|inc|plc|corp|corporation|d\.?\s?d|a\.?\s?d|esp|bic|drc|ag|group)\.?\b/gi;
const STOP = new Set(["grupo", "compania", "companias", "sociedad", "empresa", "empresas", "de", "del", "la", "las", "los", "el", "y", "e", "the", "and", "of", "company", "corporacion", "holding", "inversiones"]);
const limpiarNombre = n => (n || "").replace(/\(.*?\)/g, " ").replace(SUFIJOS, " ").replace(/[,.]/g, " ").replace(/\s+/g, " ").trim();
const tokens = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 3 && !STOP.has(t));
const perfilCache = new Map();
async function perfilWeb(c) {
  if (c.perfil?.texto) return c.perfil;
  if (perfilCache.has(c.id)) return perfilCache.get(c.id);
  const q = limpiarNombre(c.nombre), qt = tokens(q);
  if (!qt.length) return null;
  const task = (async () => {
    for (const lang of ["es", "en"]) {
      try {
        const s = await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=5&format=json&origin=*`).then(r => r.json());
        for (const hit of s?.query?.search || []) {
          const tt = new Set(tokens(hit.title));
          const hits = qt.filter(t => tt.has(t)).length;
          if (!tt.has(qt[0]) || hits < Math.ceil(qt.length * 0.6)) continue;
          const sum = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`).then(r => r.json());
          if (sum?.type === "standard" && sum.extract) {
            return { texto: sum.extract, titulo: sum.title, url: sum.content_urls?.desktop?.page, fuente: "Wikipedia " + lang.toUpperCase(), lang, fecha: new Date().toISOString().slice(0, 10) };
          }
        }
      } catch (e) { console.warn("perfil", lang, e); }
    }
    return null;
  })();
  perfilCache.set(c.id, task);
  const perfil = await task;
  if (perfil && sb && user) { // se guarda para que el equipo no tenga que buscarlo de nuevo
    const raw = companies.find(x => x.id === c.id);
    if (raw) {
      raw.perfil = perfil;
      const { id, actualizado, ...data } = raw;
      sb.from(T_EMPRESAS).upsert({ id, data, updated_at: new Date().toISOString(), updated_by: user.email }, { onConflict: "id" }).then(({ error }) => error && console.warn(error));
    }
  }
  return perfil;
}
function analisisHTML(c) {
  const a = c.an, cls = VERDICT_STYLE[a.veredicto];
  const qn = encodeURIComponent(limpiarNombre(c.nombre));
  const li = arr => arr.length ? `<ul>${arr.map(x => `<li>${x}</li>`).join("")}</ul>` : "";
  return `<div class="an">
    <h3>Análisis de pre-venta</h3>
    <p><span class="badge verdict ${cls}">${esc(a.veredicto)}</span></p>
    <p>${esc(a.resumen)}</p>
    <h3>¿Cómo gana dinero?</h3>
    <div id="perfilWeb"><p class="src">Buscando el perfil público de la empresa…</p></div>
    ${a.info ? `<p><b>Modelo típico de ${esc(a.sec.toLowerCase())}:</b> ${esc(a.info.modelo)}</p>` : ""}
    ${a.brechas.length ? `<h3>Por qué necesita transformarse</h3>${li(a.brechas.slice(0, 4).map(b => `<b>${esc(GAP_INFO[b.k][0][0].toUpperCase() + GAP_INFO[b.k][0].slice(1))}.</b> ${esc(brechaTexto(c, b.k, b.label, b.mode))}.`))}` : ""}
    ${a.fortalezas.length ? `<h3>Dónde está bien</h3>${li(a.fortalezas.slice(0, 3).map(f => esc(brechaTexto(c, f.k, f.label, f.mode))))}` : ""}
    <h3>Capacidad de compra: ${esc(c.capacidad)}</h3>
    <p>${a.cap.length ? esc(a.cap.join(" · ")) : "Sin datos de tamaño o deuda."}</p>
    ${a.angulos.length ? `<h3>Ángulo de entrada para ADL</h3>${li(a.angulos.map(esc))}` : ""}
    ${a.riesgos.length ? `<h3>Validar antes de contactar</h3>${li(a.riesgos.map(esc))}` : ""}
    <div class="links">
      <a href="https://www.google.com/search?q=${qn}+modelo+de+negocio" target="_blank" rel="noopener">Buscar modelo de negocio ↗</a>
      <a href="https://www.google.com/search?q=${qn}+transformaci%C3%B3n+digital" target="_blank" rel="noopener">Noticias de transformación digital ↗</a>
      <a href="https://www.linkedin.com/search/results/companies/?keywords=${qn}" target="_blank" rel="noopener">LinkedIn ↗</a>
    </div>
  </div>`;
}
async function cargarPerfil(c) {
  const box = () => $("#perfilWeb");
  const p = await perfilWeb(c);
  if (!box() || $("#drawer").dataset.id !== c.id) return; // el usuario ya abrió otra empresa
  if (!p) { box().innerHTML = `<p class="src">No encontré un perfil público confiable. Usa «Buscar modelo de negocio» abajo.</p>`; return; }
  const txt = p.texto.length > 700 ? p.texto.slice(0, 700).replace(/\s\S*$/, "") + "…" : p.texto;
  const det = sectorEstimado(p.texto);
  box().innerHTML = `<p>${esc(txt)}</p>
    <p class="src">Fuente: <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.fuente)} · ${esc(p.titulo)}</a>${p.lang === "en" ? " (en inglés)" : ""}. Verifica que corresponda a la empresa.</p>
    ${det && det !== c.an.sec && c.grupoEstimado ? `<p class="src">La descripción sugiere el sector <b>${esc(det)}</b>, distinto del estimado (${esc(c.an.sec)}).</p>` : ""}`;
}

/* =====================================================================
   4) ESTADO Y DATOS DE EJEMPLO
   ===================================================================== */
let companies = [];   // registros crudos
let evaluated = [];   // con score
let sortKey = "score", sortDir = "desc";
let sb = null, user = null, channel = null;

// Fila de ejemplo para la plantilla descargable (datos inventados)
const EXAMPLE = { nombre: "EJEMPLO Retail Andino (borrar)", tipo: "Pública", pais: "Colombia", industria: "Retail", ticker: "BVC:EJM1", fuente: "Investing", bolsa: "BVC", market_cap_usd_m: 1200, rev_emp: 95000, rev_emp_ind: 160000, op_margin: .04, op_margin_ind: .07, roe: .06, roe_ind: .12, asset_turn: 1.1, asset_turn_ind: 1.5, rev_growth: .02, rev_growth_ind: .08, capex_growth: -.03, capex_growth_ind: .06, debt_equity: .9, current_ratio: 1.3 };
// Datos precargados (bloque <script id="seed">). Se usan solo si Supabase no está configurado.
function loadSeed() {
  try { return JSON.parse(document.getElementById("seed")?.textContent || "[]"); } catch { return []; }
}

/* =====================================================================
   5) UTILIDADES
   ===================================================================== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
function slug(s) { return norm(s).slice(0, 80) || ("emp" + Math.random().toString(36).slice(2, 8)); }
function toast(msg, ms = 2800) { const t = $("#toast"); t.textContent = msg; t.style.display = "block"; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = "none", ms); }
function parseNum(v, isPct) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v; // los números de Excel ya vienen como fracción (12,5% = 0.125)
  let s = String(v).trim().replace(/\s/g, "");
  if (!s || s === "-" || s === "—" || /^n\/?a$/i.test(s)) return null;
  const pct = s.includes("%");
  s = s.replace(/[^\d,.\-]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = parseFloat(s);
  if (!isFinite(n)) return null;
  if (pct) return n / 100;
  return isPct && Math.abs(n) > 1.5 ? n / 100 : n;
}
const fmt = {
  num: v => has(v) ? v.toLocaleString("es-CO", { maximumFractionDigits: 2 }) : "–",
  pct: v => has(v) ? (v * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + "%" : "–",
  score: v => has(v) ? Math.round(v) : "–",
};

/* =====================================================================
   6) RENDER
   ===================================================================== */
function recompute() {
  // Referencia de cada métrica: el valor «– Industria» si vino en el archivo; si no, la mediana de su grupo
  // (o de todo el universo si el grupo tiene menos de min_grupo empresas con dato).
  const base = companies.map(c => ({ ...c, grupo: grupoDe(c), grupoEstimado: !c.industria && !c.sector }));
  const byGroup = {};
  base.forEach(c => (byGroup[c.grupo] ||= []).push(c));
  base.forEach(c => {
    c._bench = {}; c._benchSrc = {};
    METRICS.forEach(([k]) => {
      if (has(c[k + "_ind"])) { c._bench[k] = c[k + "_ind"]; c._benchSrc[k] = "archivo"; return; }
      // 1º mismo grupo y mismo país (evita mezclar, p. ej., el crecimiento nominal de Argentina con Chile)
      const gp = byGroup[c.grupo].filter(o => o.pais === c.pais).map(o => o[k]).filter(has);
      const g = byGroup[c.grupo].map(o => o[k]).filter(has);
      if (gp.length >= cfg.min_grupo) { c._bench[k] = median(gp); c._benchSrc[k] = "mediana grupo · " + (c.pais || ""); }
      else if (g.length >= cfg.min_grupo) { c._bench[k] = median(g); c._benchSrc[k] = "mediana grupo"; }
      else { const all = base.map(o => o[k]).filter(has); if (all.length >= cfg.min_grupo) { c._bench[k] = median(all); c._benchSrc[k] = "mediana universo"; } }
    });
  });
  evaluated = base.map(evaluate);
  // par de referencia: tipo opuesto, misma industria (solo con industria real), mayor score
  evaluated.forEach(c => {
    const pares = c.industria ? evaluated.filter(o => o !== c && o.industria === c.industria && o.tipo && o.tipo !== c.tipo && has(o.score)) : [];
    pares.sort((a, b) => b.score - a.score);
    c.par = pares[0]?.nombre || "—";
  });
  evaluated.forEach(c => { c.an = analizar(c); c.veredicto = c.an.veredicto; });
  fillFilters();
  render();
}
// Filtros de selección múltiple: un Set por campo; vacío = todos.
const FILTERS = { veredicto: new Set(), cuadrante: new Set(), grupo: new Set(), region: new Set(), pais: new Set(), capacidad: new Set(), tipo: new Set() };
const ORDER = { veredicto: Object.keys(VERDICT_STYLE), cuadrante: Object.keys(CUAD_STYLE), capacidad: ["Sí", "Revisar", "No"] };
function fillFilters() {
  document.querySelectorAll(".ms").forEach(el => {
    const f = el.dataset.f;
    const counts = {}; evaluated.forEach(c => { const v = c[f]; if (v) counts[v] = (counts[v] || 0) + 1; });
    const vals = ORDER[f] ? ORDER[f].filter(v => counts[v]) : Object.keys(counts).sort((x, y) => x.localeCompare(y, "es"));
    [...FILTERS[f]].forEach(v => { if (!counts[v]) FILTERS[f].delete(v); });
    const wasOpen = el.classList.contains("open");
    el.innerHTML = `<button type="button"></button><div class="pop">
      ${el.hasAttribute("data-search") ? `<input type="search" placeholder="Buscar…">` : ""}
      <div class="tools"><a data-all>Seleccionar todo</a><a data-none>Limpiar</a></div>
      ${vals.map(v => `<label><input type="checkbox" value="${esc(v)}" ${FILTERS[f].has(v) ? "checked" : ""}> ${f === "cuadrante" ? CUAD_STYLE[v][1] + " " : ""}${esc(v)}<span class="n">${counts[v]}</span></label>`).join("")}
    </div>`;
    if (wasOpen) el.classList.add("open");
    msLabel(el);
  });
}
function msLabel(el) {
  const f = el.dataset.f, sel = FILTERS[f], btn = el.querySelector("button");
  btn.textContent = !sel.size ? `${el.dataset.label}: todos` : sel.size === 1 ? `${el.dataset.label}: ${[...sel][0]}` : `${el.dataset.label}: ${sel.size} seleccionados`;
  btn.classList.toggle("active", sel.size > 0);
}
function filtered() {
  const q = norm($("#fSearch").value);
  return evaluated.filter(c => (!q || norm(c.nombre + c.ticker).includes(q)) &&
    Object.entries(FILTERS).every(([f, set]) => !set.size || set.has(c[f])));
}
function render() {
  const list = filtered().sort((a, b) => {
    let x = a[sortKey], y = b[sortKey];
    if (x == null || x === "") return 1; if (y == null || y === "") return -1;
    const r = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "es");
    return sortDir === "asc" ? r : -r;
  });
  $("#rows").innerHTML = list.map(c => {
    const [cls, ic] = CUAD_STYLE[c.cuadrante];
    return `<tr data-id="${esc(c.id)}">
      <td><b>${esc(c.nombre)}</b><div class="muted" style="font-size:12px">${esc(c.ticker || "")}</div></td>
      <td><div class="score"><div class="track"><div class="fill" style="width:${has(c.score) ? c.score : 0}%"></div></div><b>${fmt.score(c.score)}</b></div></td>
      <td><span class="badge ${cls}">${ic} ${esc(c.cuadrante)}</span></td>
      <td><span class="badge ${CAP_STYLE[c.capacidad]}">${esc(c.capacidad)}</span></td>
      <td>${esc(c.tipo)}</td><td>${esc(c.grupo)}</td><td>${esc(c.pais)}</td>
      <td>${esc(c.par)}</td><td class="num">${c.nMetricas}/9</td></tr>`;
  }).join("");
  $("#empty").hidden = list.length > 0;
  const nf = Object.values(FILTERS).reduce((a, x) => a + x.size, 0) + ($("#fSearch").value ? 1 : 0);
  $("#resCount").textContent = `Mostrando ${list.length} de ${evaluated.length} empresas`;
  $("#clearAll").hidden = nf === 0;
  const scored = evaluated.filter(c => has(c.score));
  $("#kTotal").textContent = evaluated.length;
  $("#kPrio").textContent = evaluated.filter(c => c.cuadrante === "Prioridad pre-venta").length;
  $("#kVal").textContent = evaluated.filter(c => c.cuadrante === "Necesita, sin capacidad").length;
  $("#kAvg").textContent = scored.length ? Math.round(avg(scored.map(c => c.score))) : "–";
}

function openDrawer(id) {
  const c = evaluated.find(x => x.id === id); if (!c) return;
  const [cls, ic] = CUAD_STYLE[c.cuadrante];
  const compRows = COMPONENTS.map(([k, label]) => {
    const v = c.comps[k];
    return `<div class="comp"><span>${label} <span class="muted">(${Math.round(cfg["w_" + k] * 100)}%)</span></span>
      <div class="track"><div class="fill" style="width:${has(v) ? v : 0}%"></div><div class="mid"></div></div><b>${fmt.score(v)}</b></div>`;
  }).join("");
  const isPct = k => FIELDS.find(f => f[0] === k)[2] === "pct";
  const metRows = METRICS.filter(([k]) => has(c[k])).map(([k, label]) => `<tr><td>${label}</td><td class="num">${(isPct(k) ? fmt.pct : fmt.num)(c[k])}</td><td class="num">${(isPct(k) ? fmt.pct : fmt.num)(c._bench[k])}<div class="muted" style="font-size:11px">${c._benchSrc[k] || ""}</div></td><td class="num"><b>${fmt.score(c.ms[k])}</b></td></tr>`).join("");
  const pares = evaluated.filter(o => o !== c && o.grupo === c.grupo && (c.industria || o.pais === c.pais)).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 15);
  $("#drawer").innerHTML = `
    <button class="close" data-close>Cerrar</button>
    <h2>${esc(c.nombre)}</h2>
    <div class="muted">${esc([c.tipo, c.grupo, c.pais, c.ticker, c.fuente].filter(Boolean).join(" · "))}</div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:14px;flex-wrap:wrap">
      <span style="font-size:30px;font-weight:600">${fmt.score(c.score)}</span><span class="muted">/ 100</span>
      <span class="badge ${cls}">${ic} ${esc(c.cuadrante)}</span>
      <span class="badge ${CAP_STYLE[c.capacidad]}">Capacidad: ${esc(c.capacidad)}</span>
    </div>
    ${analisisHTML(c)}
    <h3>Componentes del score <span class="muted" style="font-weight:400">(línea = igual a la referencia)</span></h3>${compRows}
    <h3>Métricas vs. industria</h3>
    <table class="mini"><thead><tr><th>Métrica</th><th>Empresa</th><th>Referencia</th><th>Puntaje</th></tr></thead><tbody>${metRows}</tbody></table>
    <h3>Capacidad de compra</h3>
    <table class="mini"><tbody>
      <tr><td>Market cap (USD M)</td><td class="num">${fmt.num(c.market_cap_usd_m)}</td><td class="muted">mín. ${cfg.mcap_min}</td></tr>
      <tr><td>Ingresos (USD M)</td><td class="num">${fmt.num(c.revenue_usd_m)}</td><td class="muted">mín. ${cfg.ingresos_min}</td></tr>
      <tr><td>FCF (USD M)</td><td class="num">${fmt.num(c.fcf_usd_m)}</td><td class="muted">mín. ${cfg.fcf_min}</td></tr>
      <tr><td>Deuda / Patrimonio</td><td class="num">${fmt.num(c.debt_equity)}</td><td class="muted">máx. ${cfg.de_max}</td></tr>
      <tr><td>Current ratio</td><td class="num">${fmt.num(c.current_ratio)}</td><td class="muted">mín. ${cfg.cr_min}</td></tr>
    </tbody></table>
    <h3>${c.industria ? "Pares en " + esc(c.industria) : "Mismo grupo en " + esc(c.pais || "el universo")} (${pares.length})</h3>
    ${pares.length ? `<table class="mini"><thead><tr><th>Empresa</th><th>Tipo</th><th>País</th><th>Score</th></tr></thead><tbody>${pares.map(o => `<tr><td>${esc(o.nombre)}</td><td>${esc(o.tipo)}</td><td>${esc(o.pais)}</td><td class="num">${fmt.score(o.score)}</td></tr>`).join("")}</tbody></table>` : `<p class="note">Aún no hay otras empresas capturadas en esta industria.</p>`}
    ${c.notas ? `<h3>Notas</h3><p class="note">${esc(c.notas)}</p>` : ""}
    ${c.actualizado ? `<p class="note">Actualizado: ${esc(c.actualizado)}</p>` : ""}`;
  $("#drawer").dataset.id = c.id;
  $("#drawer").classList.add("open"); $("#overlay").classList.add("open");
  cargarPerfil(c);
}
function closeAll() { document.querySelectorAll(".drawer, .modal, .overlay").forEach(e => e.classList.remove("open")); }

/* =====================================================================
   7) EXCEL: plantilla, importación, exportación (SheetJS)
   ===================================================================== */
let XLSX = null;
async function loadXLSX() { if (!XLSX) XLSX = await import(XLSX_URL); return XLSX; }

async function downloadTemplate() {
  const X = await loadXLSX();
  const headers = FIELDS.map(f => f[1]);
  const ex = EXAMPLE; const row = FIELDS.map(([k]) => ex[k] ?? "");
  const ws = X.utils.aoa_to_sheet([headers, row]);
  ws["!cols"] = headers.map(h => ({ wch: Math.max(12, h.length + 2) }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Captura");
  X.writeFile(wb, "plantilla_screener_preventa.xlsx");
}
async function exportExcel() {
  const X = await loadXLSX();
  const rows = evaluated.map(c => {
    const o = {}; FIELDS.forEach(([k, h]) => o[h] = c[k] ?? "");
    o["Score necesidad"] = has(c.score) ? Math.round(c.score) : ""; o["Cuadrante"] = c.cuadrante; o["Capacidad"] = c.capacidad; o["Par de referencia"] = c.par;
    o["Veredicto"] = c.an.veredicto; o["Resumen"] = c.an.resumen; o["Ángulo de entrada"] = c.an.angulos.join("; ");
    o["Brechas principales"] = c.an.brechas.slice(0, 3).map(b => brechaTexto(c, b.k, b.label, b.mode)).join("; ");
    o["Validar"] = c.an.riesgos.join(" "); o["Perfil (Wikipedia)"] = c.perfil?.texto || "";
    return o;
  });
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), "Screener");
  X.writeFile(wb, "screener_preventa_export.xlsx");
}
function rowToCompany(raw) {
  const c = {};
  for (const [h, v] of Object.entries(raw)) {
    const k = HEADER_MAP.get(norm(h)); if (!k) continue;
    if (SPECIAL[k]) { const [key, mult] = SPECIAL[k]; const n = parseNum(v, false); if (n != null) c[key] = n * mult; continue; }
    if (k.startsWith("_")) continue;
    const type = FIELDS.find(f => f[0] === k)?.[2] || "text";
    if (type === "text") { const s = String(v ?? "").trim(); if (s) c[k] = s; }
    else { const n = parseNum(v, type === "pct"); if (n != null) c[k] = n; }
  }
  if (c.tipo) c.tipo = /priv/i.test(c.tipo) ? "Privada" : /p[uú]bl/i.test(c.tipo) ? "Pública" : c.tipo;
  const m = /^([A-Z0-9]+):/.exec(c.ticker || "");
  if (m) { c.bolsa ||= m[1]; c.pais ||= EXCHANGES[m[1]]?.[0] || m[1]; c.region ||= EXCHANGES[m[1]]?.[1] || "Otra"; c.tipo ||= "Pública"; c.fuente ||= "Investing"; }
  if (!c.region && c.pais) c.region = Object.values(EXCHANGES).find(([p]) => p === c.pais)?.[1] || "Otra";
  return c;
}
let pending = null;
async function handleFile(file) {
  try {
    const X = await loadXLSX();
    const wb = X.read(await file.arrayBuffer());
    const sheetName = wb.SheetNames.find(n => norm(n) === "captura") || wb.SheetNames[0];
    // El export de Investing trae título y resumen arriba: se busca la fila de encabezados.
    const grid = X.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "" });
    const hIdx = grid.findIndex(r => r.filter(v => HEADER_MAP.has(norm(v))).length >= 3);
    if (hIdx < 0) throw new Error("no encontré una fila de encabezados conocidos");
    const headers = grid[hIdx].map(String);
    const raw = grid.slice(hIdx + 1).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]])));
    const recognized = headers.filter(h => h && HEADER_MAP.has(norm(h)));
    const all = raw.map(rowToCompany).filter(c => c.nombre && (!backendOn || !/^ejemplo/i.test(c.nombre)));
    let fondos = 0, pocos = 0;
    const parsed = all.filter(c => {
      if (ES_FONDO(c.nombre)) { fondos++; return false; }
      if (METRICS.filter(([k]) => has(c[k])).length < 2) { pocos++; return false; }
      return true;
    });
    const porRegion = {}; parsed.forEach(c => porRegion[c.region || "Sin región"] = (porRegion[c.region || "Sin región"] || 0) + 1);
    const otras = [...new Set(parsed.filter(c => c.region === "Otra").map(c => c.bolsa))];
    const existing = new Set(companies.map(c => c.id));
    parsed.forEach(c => c.id = slug(c.ticker || c.nombre));
    const nuevos = parsed.filter(c => !existing.has(c.id)).length;
    const sinTipo = parsed.filter(c => !c.industria).length;
    pending = parsed;
    $("#importModal").innerHTML = `
      <button class="close" data-close>Cerrar</button>
      <h2>Importar «${esc(file.name)}»</h2>
      <p class="note">Hoja leída: <b>${esc(sheetName)}</b> · columnas reconocidas: ${recognized.length} de ${FIELDS.length}.</p>
      <table class="mini"><tbody>
        <tr><td>Filas en el archivo</td><td class="num">${all.length}</td></tr>
        <tr><td>Omitidas: fondos / SICAV / SOCIMI</td><td class="num">${fondos}</td></tr>
        <tr><td>Omitidas: menos de 2 métricas con dato</td><td class="num">${pocos}</td></tr>
        <tr><td>Empresas a cargar</td><td class="num"><b>${parsed.length}</b></td></tr>
        <tr><td>Nuevas</td><td class="num">${nuevos}</td></tr>
        <tr><td>Se actualizan (mismo Ticker/NIT o nombre)</td><td class="num">${parsed.length - nuevos}</td></tr>
        <tr><td>Sin industria (se comparan con su grupo provisional)</td><td class="num ${sinTipo ? "err" : ""}">${sinTipo}</td></tr>
      </tbody></table>
      <p class="note">Por región: ${Object.entries(porRegion).map(([k, v]) => esc(k) + " " + v).join(" · ")}.${otras.length ? " Bolsas sin país asignado: " + otras.map(esc).join(", ") + " (agrégalas en EXCHANGES)." : ""}</p>
      ${recognized.length < 5 ? `<p class="note err">Se reconocieron pocas columnas. Usa los encabezados de la plantilla («Descargar plantilla»).</p>` : ""}
      <p class="note">${sb ? (user ? "Se guardará en Supabase (tabla «" + T_EMPRESAS + "»). Las empresas que no vienen en el archivo se conservan, y los campos que el archivo no trae no se borran." : "Inicia sesión para guardar en Supabase.") : "Sin Supabase: los datos se cargan solo en esta pestaña."}</p>
      <div class="actions"><button data-close>Cancelar</button><button id="confirmImport" class="primary" ${parsed.length && (!sb || user) ? "" : "disabled"}>${sb ? "Subir a Supabase" : "Cargar"}</button></div>`;
    $("#importModal").classList.add("open"); $("#overlay").classList.add("open");
  } catch (e) { console.error(e); toast("No se pudo leer el archivo: " + e.message, 5000); }
}
async function confirmImport() {
  const btn = $("#confirmImport"); btn.disabled = true; btn.textContent = "Guardando…";
  try {
    if (sb) {
      // Fusiona con lo que ya hay para no perder campos que este archivo no trae.
      const byId = new Map(companies.map(c => [c.id, c]));
      const now = new Date().toISOString();
      const rows = pending.map(({ id, ...d }) => {
        const { id: _i, actualizado: _a, actualizado_por: _p, ...prev } = byId.get(id) || {};
        return { id, data: { ...prev, ...d }, updated_at: now, updated_by: user.email };
      });
      for (let i = 0; i < rows.length; i += 500) {
        btn.textContent = `Guardando ${Math.min(i + 500, rows.length)} de ${rows.length}…`;
        const { error } = await sb.from(T_EMPRESAS).upsert(rows.slice(i, i + 500), { onConflict: "id" });
        if (error) throw error;
      }
      await loadAll();
      toast(`${rows.length} empresas guardadas en Supabase`);
    } else {
      const byId = new Map(companies.map(c => [c.id, c]));
      pending.forEach(c => byId.set(c.id, { ...(byId.get(c.id) || {}), ...c }));
      companies = [...byId.values()]; recompute();
      toast(`${pending.length} empresas cargadas (demo, no se guardan)`);
    }
    closeAll();
  } catch (e) { console.error(e); toast("Error al guardar: " + e.message, 6000); btn.disabled = false; btn.textContent = "Reintentar"; }
}

/* =====================================================================
   8) CONFIGURACIÓN
   ===================================================================== */
const CFG_PARAMS = [
  ["sensibilidad", "Sensibilidad métricas en % (250 = 20 pp de brecha da 0 o 100)"],
  ["umbral", "Umbral de necesidad (score)"],
  ["mcap_min", "Market cap mínimo (USD M)"],
  ["ingresos_min", "Ingresos mínimos (USD M)"],
  ["fcf_min", "FCF mínimo (USD M)"],
  ["de_max", "Deuda / Patrimonio máxima"],
  ["cr_min", "Current ratio mínimo"],
  ["min_grupo", "Mínimo de empresas para usar la mediana del grupo"],
];
function renderConfig() {
  $("#cfgWeights").innerHTML = COMPONENTS.map(([k, l]) => `<label for="w_${k}">${l}</label><input id="w_${k}" data-cfg="w_${k}" data-pct type="number" step="1" min="0" max="100" value="${Math.round(cfg["w_" + k] * 100)}">`).join("");
  $("#cfgParams").innerHTML = CFG_PARAMS.map(([k, l]) => `<label for="${k}">${l}</label><input id="${k}" data-cfg="${k}" type="number" step="any" value="${cfg[k]}">`).join("");
  updateSum();
}
function updateSum() {
  const s = COMPONENTS.reduce((a, [k]) => a + cfg["w_" + k], 0);
  $("#cfgSum").innerHTML = `Suma de pesos: <b class="${Math.abs(s - 1) > 0.001 ? "err" : ""}">${Math.round(s * 100)}%</b>${Math.abs(s - 1) > 0.001 ? " — el score se normaliza igual, pero conviene que sume 100%." : ""}`;
}
async function saveConfig() {
  if (sb && user) {
    const { error } = await sb.from(T_CONFIG).upsert({ id: CONFIG_ID, data: cfg, updated_at: new Date().toISOString(), updated_by: user.email }, { onConflict: "id" });
    toast(error ? "No se pudo guardar: " + error.message : "Configuración guardada para el equipo", error ? 5000 : 2800);
  } else toast(sb ? "Inicia sesión para guardar" : "Sin Supabase: la configuración aplica solo en esta pestaña");
}

/* =====================================================================
   9) SUPABASE: sesión por enlace al correo, lectura, tiempo real
   ===================================================================== */
async function initSupabase() {
  const { createClient } = await import(SUPABASE_ESM);
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  $("#btnAuth").hidden = false;
  $("#status").textContent = "Supabase: conectando…";
  sb.auth.onAuthStateChange((_event, session) => setUser(session?.user || null));
  const { data } = await sb.auth.getSession();
  await setUser(data.session?.user || null);
}
async function setUser(u) {
  if (u?.id === user?.id && (channel || !u)) return;
  user = u;
  $("#btnAuth").textContent = u ? `Salir (${u.email})` : "Iniciar sesión";
  $("#status").textContent = u ? "Supabase conectado" : "Supabase · inicia sesión";
  $("#status").classList.toggle("on", !!u);
  if (channel) { sb.removeChannel(channel); channel = null; }
  if (!u) { companies = []; recompute(); return; }
  try { await loadAll(); }
  catch (e) { console.error(e); $("#status").textContent = "Supabase: sin permiso de lectura"; toast("Supabase: " + e.message + ". Revisa las políticas RLS (supabase.sql).", 6000); return; }
  // Si alguien del equipo importa o cambia la configuración, la vista se refresca sola.
  let t; const reload = () => { clearTimeout(t); t = setTimeout(() => loadAll().catch(console.error), 800); };
  channel = sb.channel("screener")
    .on("postgres_changes", { event: "*", schema: "public", table: T_EMPRESAS }, reload)
    .on("postgres_changes", { event: "*", schema: "public", table: T_CONFIG }, reload)
    .subscribe();
}
async function loadAll() {
  const rows = [];
  for (let from = 0; ; from += 1000) { // Supabase devuelve máximo 1000 filas por consulta
    const { data, error } = await sb.from(T_EMPRESAS).select("id,data,updated_at,updated_by").order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  companies = rows.map(r => ({ ...r.data, id: r.id, actualizado: r.updated_at ? new Date(r.updated_at).toLocaleString("es-CO") + (r.updated_by ? " · " + r.updated_by : "") : undefined }));
  const { data: cf } = await sb.from(T_CONFIG).select("data").eq("id", CONFIG_ID).maybeSingle();
  if (cf?.data) { cfg = { ...DEFAULT_CFG, ...cf.data }; renderConfig(); }
  recompute();
}
function toggleAuth() {
  if (user) return sb.auth.signOut();
  let m = $("#authModal");
  if (!m) { m = document.createElement("div"); m.id = "authModal"; m.className = "modal"; m.setAttribute("role", "dialog"); document.body.appendChild(m); }
  m.innerHTML = `<button class="close" data-close>Cerrar</button>
    <h2>Iniciar sesión</h2>
    <p class="note">Te enviamos un enlace de acceso a tu correo @${ALLOWED_DOMAIN}. No necesitas contraseña.</p>
    <div class="field"><input id="authEmail" type="email" placeholder="nombre@${ALLOWED_DOMAIN}" autocomplete="email"></div>
    <p id="authMsg" class="note"></p>
    <div class="actions"><button data-close>Cancelar</button><button id="authSend" class="primary">Enviar enlace</button></div>`;
  m.classList.add("open"); $("#overlay").classList.add("open"); $("#authEmail").focus();
  const send = async () => {
    const email = $("#authEmail").value.trim().toLowerCase();
    if (!email.endsWith("@" + ALLOWED_DOMAIN)) { $("#authMsg").innerHTML = `<span class="err">Usa tu correo @${ALLOWED_DOMAIN}.</span>`; return; }
    $("#authSend").disabled = true;
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    $("#authSend").disabled = false;
    $("#authMsg").innerHTML = error ? `<span class="err">${esc(error.message)}</span>` : "Listo: revisa tu correo y abre el enlace en este navegador.";
  };
  $("#authSend").onclick = send;
  $("#authEmail").onkeydown = e => { if (e.key === "Enter") send(); };
}

/* =====================================================================
   10) EVENTOS E INICIO
   ===================================================================== */
$("#rows").addEventListener("click", e => { const tr = e.target.closest("tr[data-id]"); if (tr) openDrawer(tr.dataset.id); });
document.querySelectorAll("th[data-k]").forEach(th => th.addEventListener("click", () => {
  const k = th.dataset.k;
  sortDir = sortKey === k && sortDir === "desc" ? "asc" : (k === "score" || k === "nMetricas" ? "desc" : "asc");
  sortKey = k;
  document.querySelectorAll("th[data-k]").forEach(t => t.removeAttribute("data-dir")); th.dataset.dir = sortDir;
  render();
}));
$("#fSearch").addEventListener("input", render);
document.querySelector(".filters").addEventListener("click", e => {
  const ms = e.target.closest(".ms"); if (!ms) return;
  const f = ms.dataset.f;
  if (e.target.matches(".ms > button")) {
    const open = ms.classList.contains("open");
    document.querySelectorAll(".ms.open").forEach(x => x.classList.remove("open"));
    if (!open) { ms.classList.add("open"); ms.querySelector("input[type=search]")?.focus(); }
  } else if (e.target.matches("[data-all]")) {
    ms.querySelectorAll("label:not([hidden]) input[type=checkbox]").forEach(cb => { cb.checked = true; FILTERS[f].add(cb.value); });
    msLabel(ms); render();
  } else if (e.target.matches("[data-none]")) {
    FILTERS[f].clear(); ms.querySelectorAll("input[type=checkbox]").forEach(cb => cb.checked = false); msLabel(ms); render();
  }
});
document.querySelector(".filters").addEventListener("change", e => {
  if (!e.target.matches(".ms input[type=checkbox]")) return;
  const ms = e.target.closest(".ms"), f = ms.dataset.f;
  e.target.checked ? FILTERS[f].add(e.target.value) : FILTERS[f].delete(e.target.value);
  msLabel(ms); render();
});
document.querySelector(".filters").addEventListener("input", e => {
  if (!e.target.matches(".ms input[type=search]")) return;
  const q = norm(e.target.value);
  e.target.closest(".ms").querySelectorAll("label").forEach(l => l.hidden = q && !norm(l.textContent).includes(q));
});
document.addEventListener("click", e => { if (!e.target.closest(".ms")) document.querySelectorAll(".ms.open").forEach(x => x.classList.remove("open")); });
document.querySelectorAll("[data-kpi]").forEach(k => k.addEventListener("click", () => {
  const v = k.dataset.kpi, set = FILTERS.cuadrante;
  const only = set.size === 1 && set.has(v); set.clear(); if (!only) set.add(v);
  fillFilters(); render();
}));
$("#clearAll").onclick = () => { Object.values(FILTERS).forEach(x => x.clear()); $("#fSearch").value = ""; fillFilters(); render(); };
$("#btnTemplate").onclick = () => downloadTemplate().catch(e => toast("No se pudo cargar SheetJS: " + e.message, 5000));
$("#btnExport").onclick = () => exportExcel().catch(e => toast("No se pudo exportar: " + e.message, 5000));
$("#btnImport").onclick = () => $("#fileInput").click();
$("#fileInput").onchange = e => { const f = e.target.files[0]; if (f) handleFile(f); e.target.value = ""; };
$("#btnConfig").onclick = () => { renderConfig(); $("#configModal").classList.add("open"); $("#overlay").classList.add("open"); };
$("#btnAuth").onclick = toggleAuth;
$("#cfgReset").onclick = () => { cfg = { ...DEFAULT_CFG }; renderConfig(); recompute(); };
$("#cfgSave").onclick = saveConfig;
$("#configModal").addEventListener("input", e => {
  const k = e.target.dataset.cfg; if (!k) return;
  const v = parseFloat(e.target.value); if (!isFinite(v)) return;
  cfg[k] = e.target.hasAttribute("data-pct") ? v / 100 : v;
  updateSum(); recompute();
});
document.addEventListener("click", e => {
  if (e.target.matches("[data-close]") || e.target.id === "overlay") closeAll();
  if (e.target.id === "confirmImport") confirmImport();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeAll(); document.querySelectorAll(".ms.open").forEach(x => x.classList.remove("open")); } });

if (backendOn) {
  initSupabase().catch(e => { console.error(e); $("#status").textContent = "Error de Supabase"; toast("No se pudo iniciar Supabase: " + e.message, 6000); });
} else {
  companies = loadSeed();
  $("#status").textContent = companies.length ? "Datos precargados · sin Supabase" : "Modo local";
  recompute();
}
