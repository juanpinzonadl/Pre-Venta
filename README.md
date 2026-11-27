# Screener pre-venta ADL

Página estática. `index.html` trae precargadas las empresas del export de Investing.com (26-nov-2026).
Con Supabase configurado, los datos viven en la base y el equipo los actualiza con «Importar Excel».

## Estructura
- `index.html`: la app completa en un solo archivo, con 571 empresas precargadas (export de Investing.com, 26-nov-2026). Se abre con doble clic.
- `version-dos-archivos/`: la misma app separada en `index.html` + `app.js`, sin datos (los carga desde Supabase o con «Importar Excel»).
- `supabase.sql`: tablas y políticas de seguridad para la base en Supabase.

## Aviso
Herramienta interna de Aval Digital Labs para priorizar pre-venta. Las métricas provienen de Investing.com y los sectores marcados como estimados se infieren del nombre de la empresa: no constituyen recomendación de inversión.

## Lógica
- Score 0–100: cada métrica se compara con la referencia de su grupo (50 = igual; más alto = peor = más necesidad).
- Referencia: valor «– Industria» del archivo; si no viene, mediana del grupo en el mismo país → del grupo → del universo.
- Grupo: Industry > Sector > sector estimado por palabras clave del nombre (marcado «estimado»).
- Pesos: productividad 30%, rentabilidad 25%, eficiencia 20%, crecimiento 15%, inversión 10%. Umbral de necesidad: 60.
- Capacidad: market cap ≥ USD 100 M (o ingresos), FCF ≥ 0, deuda/patrimonio ≤ 2, current ratio ≥ 1 (en financieras solo tamaño).
- Se excluyen fondos (SICAV, SOCIMI, Fondo, Fund) y filas con menos de 2 métricas.

## Conectar Supabase
1. Crea un proyecto en supabase.com.
2. SQL Editor → pega y ejecuta `supabase.sql` (crea las tablas `empresas` y `config`, las políticas RLS
   que solo dejan entrar a correos @avaldigitallabs.com, y activa el tiempo real).
3. Authentication → URL Configuration: pon como Site URL la URL de Vercel y agrégala en Redirect URLs
   (también `http://localhost:3000` si pruebas en local).
4. Project Settings → API: copia la Project URL y la clave `anon public` en `SUPABASE_URL` y `SUPABASE_ANON_KEY`
   (al inicio del script). La clave anon es pública por diseño; los datos los protege RLS.
   Nunca pongas la clave `service_role` en el HTML.
5. Abre la página → Iniciar sesión → te llega un enlace al correo → «Importar Excel» → «Subir a Supabase».
6. Cuando los datos estén en Supabase, vacía el bloque `<script id="seed">` (déjalo como `[]`) para que
   no queden públicos dentro del HTML.

## Publicar en Vercel
    npm i -g vercel
    vercel          # preview
    vercel --prod   # producción
O con GitHub: repo privado → vercel.com → Add New → Project → Import (Framework «Other», sin build).

## Actualizar los datos
- «Importar Excel» acepta el export del screener de Investing tal cual o la plantilla.
- Hace upsert por Ticker: las empresas que no vienen en el archivo se conservan y los campos que el archivo no trae no se borran.

## Pendiente
- Re-exportar desde Investing con Sector, Industry, Total Revenue y Free Cash Flow; agregar B3 y BVL; revisar el filtro de región (México no salió).
