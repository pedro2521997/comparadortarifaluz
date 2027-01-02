# ComparadorTarifaLuz.es

> Antes LuzSinTrampa (se mantiene como lema). Por qué este nombre: [docs/datos/analisis-nombre-y-competencia.md](docs/datos/analisis-nombre-y-competencia.md).

Web para pagar menos luz con datos reales del usuario y de Red Eléctrica. El plan completo está en [docs/LuzSinTrampa.md](docs/LuzSinTrampa.md) y el sistema de diseño en [docs/DESIGN.md](docs/DESIGN.md).

La web hermana, [powerpricenow.com](https://powerpricenow.com) (luz en Europa y gasolineras), estuvo en este repositorio hasta diciembre de 2026 y ahora tiene el suyo. Las dos se enlazan entre sí, pero no comparten datos ni código. Lo único que hay que mantener igual en los dos repositorios es `scripts/test/hreflang-acordado.json`: las direcciones de hoy y mañana de cada país.

## Arrancar

```bash
npm install
npm run precios        # descarga el PVPC de los últimos 30 días a data/precios (REData, sin token)
npm run dev            # http://localhost:4321
npm test               # motor de factura y lector de ficheros
npm run build          # web estática en apps/web/dist
```

En desarrollo, `apps/web/astro.config.mjs` imita las rutas `/api/*` del Worker (PVGIS, precios y contacto) para poder probarlo todo en local. Los contactos de prueba no se guardan.

## Estructura

```
apps/web          Astro (páginas, componentes, calculadoras en el cliente)
apps/worker       Worker de Cloudflare: cron de precios, API de contactos, caché de PVGIS, panel y bot de Telegram
packages/tarifa   Motor de cálculo de la factura 2.0TD, periodos, análisis (TypeScript puro, con tests)
packages/csv      Lector de ficheros de consumo con detección automática (con tests)
data              tarifas.json (CNMC), tarifas-manuales.json, cnmc/ (bruto), regulados.json, festivos.json, aparatos.json, provincias.json, precios/
scripts           fetch-precios.mjs, importar-cnmc.mjs, gen-datos.mjs, autocompletado.mjs
docs              Plan, diseño y datos de validación (docs/datos)
```

## Qué hay hecho

| Módulo | Estado |
|---|---|
| M1 Precio por horas | `/precio-luz-hoy/`, `/precio-luz-manana/`, `/precio-luz-ayer/`, archivo `/precio-luz/AAAA-MM-DD/` con datos reales (REData), bloque «mejores horas para…», gráfico accesible (precio y etiqueta en texto). Si el dato no es del día, el navegador lo vuelve a pedir y, si no está, dice «aún no publicado». |
| Ranking de tarifas | `/tarifas/`: todas las tarifas ordenadas para un consumo tipo editable (consumo, perfil, potencia), generado en el build e interactivo; tabla de precios de todas las tarifas por compañía. |
| Calculador de factura | `/calcular-factura-luz/`: tus facturas por ciclo (día de corte) con tu tarifa, zona y bono social. |
| Analizador de consumo | `/analizador-consumo/`: gráficas por hora, día y mes, mapa de calor, consumo de fondo, picos y consejos. |
| Histórico | `/precio-luz/historico/`: PVPC y OMIE mes a mes desde 2021 (`node scripts/historico.mjs`) y peajes, cargos e impuestos. |
| M2 Comparador | Lector en el navegador (Datadis, i-DE, e-distribución, UFD, formatos genéricos, cuartohorario, Wh, hora 25 y día de 23 h, mapeo manual si no reconoce el formato). Motor 2.0TD con regulados por fecha (IVA del 10 % en 2026 incluido) y PVPC hora a hora real. Dos modos: fichero horario o datos de la factura (anual o por periodos, con 4 perfiles de consumo). Ranking en tabla con filtros (tipo, permanencia, servicios, online, renovable, potencia máxima), orden por columnas, promociones del primer año opcionales, detalle con desglose y letra pequeña, y exportación a CSV. Orden solo por precio; «por revisar» e incompletas detrás. Extras: reparto por periodos, potencia sobrante, mover un 10 % a valle y enlace a la calculadora solar con el consumo cargado. |
| M3 Cuánto gasta | Calculadora genérica y 50 páginas de aparato (data/aparatos.json) con el precio de hoy, mejor y peor franja, truco y fuente. |
| M4 Solar | PVGIS hora a hora (con aproximación si falla) × consumo del fichero o de la factura, escenarios prudente/favorable, amortización y 25 años. Formulario después del resultado, consentimiento sin marcar, fuera de zona. Worker con D1, código `LST-AAAA-NNNN`, aviso por Telegram y panel de estados. |
| M5 Guías | 67 guías en 10 temas (`/guias/`), con respuesta corta al principio, índice, preguntas frecuentes, fecha de revisión, fuentes, herramienta y guías relacionadas; datos estructurados Article/HowTo, FAQPage y migas. |
| Herramientas nuevas | `/herramientas/potencia/` (potencia P1/P2 según aparatos a la vez), `/herramientas/coche-electrico/` (coste de carga frente a combustión y mejores horas), `/herramientas/distribuidora/` (distribuidora y letras de control del CUPS). El simulador de factura funciona sin fichero (kWh de la factura), el comparador acepta «solo sé lo que pago al mes», la calculadora solar simula una batería y la de aparatos tiene hora de uso y comparación con uno más eficiente. |
| Lector de facturas | `/entender-factura-luz/`: lee el PDF en el navegador (pdf.js), saca los datos (`@lst/factura`), explica cada línea con un diccionario de ~40 conceptos del modelo regulado, comprueba si cuadra y calcula las tarifas más baratas. Sin facturas reales públicas, se ha probado con PDF generados y textos con palabras partidas; mejora añadiendo casos a `packages/factura/test`. |
| Compañías y tarifas | `/comercializadoras/` y una página por compañía (33) y por tarifa (`/tarifas/[nombre]/`, 83), generadas del catálogo con `lib/catalogo.ts`: lo que pagarías en tres consumos tipo, puesto en el ranking, condiciones, alternativas y preguntas frecuentes. El ranking enlaza a ellas. |
| Informes y datos abiertos | `/informes/` (uno por mes: cuántas ofertas ganan a la PVPC, qué sube y qué baja) y `/datos/` (CSV y JSON con licencia CC BY 4.0). Salen solos de la foto mensual del catálogo, `data/catalogos/AAAA-MM.json`, que guarda `npm run tarifas` (o `node scripts/archivar-catalogo.mjs`). Cálculo en `apps/web/src/lib/informe-calculo.ts`. No se ofrecen para descargar los precios por hora: el aviso legal de Red Eléctrica pide autorización. |
| Más herramientas | `/periodo-luz-ahora/`, `/herramientas/bono-social/` (RD 897/2017 y descuentos de `data/bono-social.json`), `/herramientas/calefaccion/`, `/herramientas/termo/`, `/herramientas/excedentes/` y `/herramientas/factura-gas/` (TUR en `data/combustibles.json`). Todas salen de `src/lib/herramientas.ts`: menú desplegable, portada, pie, `/herramientas/`, sitemap y llms.txt. |
| Logos | `node scripts/logos.mjs` descarga el icono oficial de cada comercializadora a `apps/web/public/logos/` (servidos desde nuestro dominio) y escribe `data/logos.json`. Las que no tienen icono utilizable salen con sus iniciales; las excepciones están en el propio script. Volver a ejecutarlo cuando entren comercializadoras nuevas. |
| SEO y GEO | `llms.txt`, `robots.txt` abierto a buscadores con IA, sitemap con `lastmod`, WebSite/Organization en la portada, WebApplication + FAQPage en cada herramienta. |
| Publicidad | Huecos de AdSense repartidos (ver abajo), apagados hasta la aprobación. |
| Legal y transparencia | `/como-funciona/`, aviso legal, privacidad y cookies (borradores para revisión). |

## Desplegar

Todo corre en Cloudflare (plan gratuito): un Worker sirve la web estática (`apps/web/dist`), las rutas `/api/*` y el cron diario, con una base D1. El dominio está registrado en OVH y sus DNS los lleva Cloudflare.

### Una sola vez

1. **Dominio a Cloudflare.** Crea la cuenta en dash.cloudflare.com → *Agregar un dominio* → `comparadortarifaluz.es` → plan *Free*. Apunta los dos nameservers que te da. En OVH (*Web Cloud → Nombres de dominio → comparadortarifaluz.es*): desactiva **DNSSEC** si está activo y, en *Servidores DNS → Modificar*, sustituye `dns103.ovh.net` y `ns103.ovh.net` por los de Cloudflare. Espera al correo de «dominio activo» (minutos u horas). Si tienes el `.com`, lo mismo con él.
2. **Entrar en Cloudflare desde el ordenador:** `npx wrangler login`.
3. **Base de datos:** `npx wrangler d1 create comparadortarifaluz` y copia el `database_id` que imprime en `apps/worker/wrangler.toml` (donde pone `PENDIENTE`). Después, `npm run db:init`.
4. **Secretos** (opcionales para empezar; `npx wrangler secret put NOMBRE` dentro de `apps/worker`): `ESIOS_TOKEN`, `BOT_LUZ_TOKEN` (lo pone el flujo «Bot de Telegram»); y `TELEGRAM_BOT_TOKEN`, `TELEGRAM_AVISOS`, `PANEL_USUARIO`, `PANEL_CLAVE` cuando se active el instalador.

### Primer despliegue

```bash
npm run precios
npm run desplegar
```

`desplegar` construye la web y sube el Worker. Con la zona activa, Cloudflare conecta `comparadortarifaluz.es` (crea el DNS y el certificado HTTPS). También queda la dirección `https://comparadortarifaluz.<tu-cuenta>.workers.dev`, marcada como no indexable, para pruebas. Si falla con «zone not found», la zona aún no está activa: espera y repite.

### Redirecciones (en el panel de Cloudflare)

No pasan por el Worker para no gastar peticiones; son reglas gratuitas de Cloudflare:

- **www → sin www:** zona `comparadortarifaluz.es` → *DNS → Registros → Agregar*: tipo `AAAA`, nombre `www`, contenido `100::`, **proxy activado** (nube naranja). Después *Reglas → Reglas de redireccionamiento → Crear regla → Plantilla «Redirect from WWW to root»* → Implementar.
- **.com → .es:** zona `comparadortarifaluz.com` → dos registros `AAAA` (`@` y `www`) con contenido `100::` y proxy activado; regla de redirección «Todas las solicitudes entrantes» → *URL dinámica* `concat("https://comparadortarifaluz.es", http.request.uri.path)`, código **301**, conservar la cadena de consulta.

### Automático con GitHub

1. Crea un repositorio **privado** y sube el código: `git remote add origin https://github.com/TU_USUARIO/comparadortarifaluz.git` y `git push -u origin main`.
2. Cloudflare → *Mi perfil → Tokens de API → Crear token* con la plantilla **«Edit Cloudflare Workers»** y añade el permiso *Cuenta → D1 → Editar*.
3. GitHub → *Settings → Secrets and variables → Actions*: `CLOUDFLARE_API_TOKEN` (el token) y `CLOUDFLARE_ACCOUNT_ID` (está en la columna derecha de *Workers y Pages*).
4. GitHub → *Settings → Actions → General → Workflow permissions*: **Read and write permissions** y **Allow GitHub Actions to create and approve pull requests**.
5. *Actions → Build diario → Run workflow* para probarlo. Desde entonces, cada tarde descarga el precio de mañana, construye y despliega; y cada día importa el catálogo de la CNMC (ver «Catálogo de la CNMC, a diario»).

### Después de publicar

- **Google Search Console:** verifica el dominio (registro TXT en el DNS de Cloudflare) y envía `https://comparadortarifaluz.es/sitemap.xml`. Importa el sitio en **Bing Webmaster Tools**.
- **Cloudflare Web Analytics:** *Analytics y registros → Web Analytics* → activar para el dominio (sin cookies; es lo que dice la política de privacidad).
- **Correo:** *Email → Email Routing* para `hola@comparadortarifaluz.es` → tu correo, y cámbialo en `SITIO.correo` (`apps/web/src/config.ts`).
- **AdSense:** solicítalo con la web publicada (ver «Publicidad»).

## Textos propios

Cada tarifa, compañía y aparato tiene un texto escrito a mano en `data/textos/*.txt` (el formato está en `apps/web/src/lib/leer-textos.ts`). Las cifras van como variables y se calculan en cada build. Si una oferta cambia de condiciones, o su precio más de un 15 %, su texto se retira solo y la ficha pasa a `noindex` hasta que se revise. Para ver cuáles faltan: `npx vitest run scripts/test/textos-propios.test.ts`. Tras revisarlos, se guarda la huella nueva con `HUELLAS=1` delante de esa orden.

## Publicidad (Google AdSense)

Los anuncios están **apagados** (`apps/web/src/anuncios.json` → `"activo": false`): en producción no sale nada, ni script ni huecos. Para ver dónde irán: `npm run dev` (huecos rayados de muestra) o `PREVIEW_ANUNCIOS=1 npx astro build`.

Dónde van: en las guías, uno cada tres apartados (desde el tercero), uno en la barra lateral y un bloque de contenido relacionado al final; en las herramientas, antes de la ayuda y las preguntas frecuentes, **nunca dentro de un resultado**; en el precio de hoy y mañana, el ranking, el histórico y los aparatos, entre secciones. Legales y 404 sin anuncios.

Para activarlos:

1. Publica la web con contenido (las guías) y date de alta en AdSense con el dominio. Google revisa el sitio; tarda de días a semanas.
2. En AdSense, **Privacidad y mensajes → Europa**: crea el mensaje de consentimiento (CMP certificado de Google, TCF v2.2) con el botón «No consentir». Sin él, en el EEE solo hay anuncios limitados.
3. Crea cuatro bloques de anuncios: *display* adaptable (horizontal), *in-article* (articulo), *display* vertical (lateral) y *multiplex*. Copia el `ca-pub-…` y los `data-ad-slot` en `anuncios.json` y pon `"activo": true`.
4. Despliega: se generan `ads.txt` con tu `pub-…`, el script de AdSense y la sección de publicidad de las páginas de cookies y privacidad.

## Precios de las webs de las compañías, a diario

Muchas compañías no publican su oferta en la CNMC. Sus tarifas están en `data/tarifas-manuales.json` y `scripts/leer-webs.mjs` las actualiza cada día en la web oficial, dentro de `.github/workflows/tarifas.yml` y antes del catálogo de la CNMC.

- **Añadir una tarifa:** se pone en `data/tarifas-manuales.json` con su `url_fuente`, se escribe su lector en `scripts/lib/lectores.mjs` (mismo `id`) y se guarda el extracto para los tests con `node scripts/extractos-webs.mjs`.
- **Si algo no cuadra** (la página cambia, el precio salta más de un 25 % o cambia el descuento) se queda el último precio. La ejecución acaba en rojo, y GitHub manda un correo, si hay un salto o si una web lleva 2 días sin poder leerse. Si el precio nuevo es bueno: `node scripts/leer-webs.mjs --aceptar=id`.
- **Por revisar:** a los 7 días sin poder leerla, la tarifa baja al final del ranking.
- **A mano:** Iberdrola y Gana Energía no dejan leer su web a programas que se identifican. Hay que copiar sus precios; cuando pasa la fecha de `validez`, salen «por revisar» y llega el aviso.

## Catálogo de la CNMC, a diario

`.github/workflows/tarifas.yml` importa cada día las ofertas de la CNMC y las guarda en `main` sin intervención si pasan los controles, los tests y el build. El siguiente build diario las publica.

No se publica nada, y queda un PR en la rama `catalogo-por-revisar` con el motivo, si (`scripts/controlar-catalogo.mjs`):

- desaparece más del 20 % de las tarifas sin que se les haya pasado la fecha;
- la energía o la potencia de una tarifa cambia más del 25 %;
- la CNMC deja ofertas sin contestar o el catálogo viene casi vacío;
- fallan los tests o el build (por ejemplo, dos tarifas con la misma dirección).

El PR es siempre el mismo y lleva el último catálogo. Fusiónalo si los cambios son correctos; si al día siguiente todo cuadra, se cierra solo. La ejecución acaba en rojo para que GitHub mande un correo.

- **Ofertas caducadas:** si una oferta sale de la CNMC porque se le ha pasado la fecha, se guarda 15 días como «por revisar», al final del ranking, por si la compañía la renueva. Así el resto del catálogo se sigue publicando cuando caducan muchas a la vez (fin de año). Mientras sean más del 20 %, la foto del mes espera.
- **Fichas que desaparecen:** al construir, `scripts/redirecciones-fichas.mjs` las redirige a su compañía o al listado, y quita la redirección si vuelven. `data/fichas.json` recuerda todas las que ha habido. Las reglas a mano siguen en `apps/web/public/_redirects`.
- **Informe del mes:** el catálogo diario solo hace la primera foto de cada mes, para que las cifras publicadas no cambien. `npm run tarifas` a mano sí la actualiza.
- **Compañías nuevas:** salen con sus iniciales hasta ejecutar `node scripts/logos.mjs` y revisar el icono.

## Tareas a su hora (Cloudflare lanza, GitHub ejecuta)

GitHub lanza sus horarios con horas de retraso. El cron del Worker es puntual y da la orden a GitHub según `apps/worker/src/tareas.ts` (hora de Madrid): publicaciones a las 7:30, 12:30, 18:00, 20:30 y 21:30; builds a las 13:15 y 20:45; catálogo a las 5:00. Los horarios de GitHub quedan de reserva: nada se publica dos veces y el build de reserva se salta si ya ha habido uno.

**Minutos de GitHub Actions:** con el repositorio público son gratis. Si vuelve a ser privado, el plan gratuito da unos 2.000 al mes, repartidos entre todos los repositorios privados de la cuenta. Sin powerpricenow.com, que era casi todo el gasto, cada build de esta web tarda menos de 2 minutos.

Sin el secreto `TAREAS_TOKEN`, el Worker no lanza nada. Para activarlo:

1. GitHub → *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*: solo este repositorio, permiso **Actions: Read and write** y nada más.
2. En `apps/worker`: `npx wrangler secret put TAREAS_TOKEN` y pega el token.

Si el token caduca, todo vuelve a depender de los horarios de GitHub: apunta la fecha para renovarlo. El actual, puesto el 30/12/2026, caduca el **29/01/2027**.

## Redes sociales (publicación automática)

`scripts/redes.mjs` se ejecuta en cada «Build diario» y publica sin intervención, con texto de plantilla y una imagen generada con los datos (sin IA, para que ninguna cifra sea inventada):

- **Luz de mañana** (de 18 a 23 h de Madrid, en cuanto está el PVPC): franja más barata y más cara, media y comparación con hoy. Enlaza a `comparadortarifaluz.es/precio-luz-manana/`.
- **La luz de hoy, el consejo del día y las invitaciones de los viernes y los domingos**: solo en el canal de Telegram.

En X los tuits van sin enlace: X los enseña menos y, con la API de pago por uso, un tuit con URL cuesta 0,20 $ frente a 0,015 $ (unos 0,05 $ al día en total con la imagen y su texto alternativo). La web está en el perfil y en la imagen. Cada red se activa al poner sus secretos en GitHub (*Settings → Secrets and variables → Actions*); sin ellos no se publica nada:

| Red | Secretos | De dónde salen |
|---|---|---|
| X | `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_SECRET` | developer.x.com → proyecto y app con permiso **Read and write** → *Keys and tokens* (API Key and Secret + Access Token and Secret, generados **después** de dar el permiso de escritura) |
| Bluesky | `BLUESKY_USUARIO`, `BLUESKY_CLAVE` | usuario (`cuenta.bsky.social`) y una **contraseña de aplicación** (*Ajustes → Privacidad y seguridad → Contraseñas de aplicación*), nunca la contraseña real |
| Telegram | `BOT_LUZ_TOKEN`, `BOT_LUZ_CANAL` | bot creado con @BotFather, añadido como administrador del canal; el canal como `@nombre` |

Lo publicado se apunta por red en `data/redes.json`: no se repite nada y, si una red falla, se reintenta en la siguiente ejecución. Para ver qué saldría sin publicar: `node scripts/redes.mjs --simular` (deja las imágenes en `redes-prueba/`).

En el canal de Telegram, «la luz de hoy» y «la luz de mañana» las publica el Worker a su hora (`apps/worker/src/canal.ts`): GitHub lanza sus horarios con horas de retraso y algún mensaje de la tarde se perdía. `scripts/redes.mjs` queda de reserva: antes de publicarlos pregunta a `/api/canal` si ya han salido, y el Worker mira `data/redes.json`.

### Canal de Telegram: calendario

`.github/workflows/redes.yml` se lanza varias veces al día y `scripts/redes.mjs` publica lo que toca según la hora de Madrid (los textos están en `scripts/redes-canales.mjs`; solo Telegram, porque en X cada tuit cuesta):

| Hora (Madrid) | Qué sale |
|---|---|
| 7:30 (Worker) | ☀️ La luz de hoy, con la tabla de las 24 horas |
| ~13 h | 💡 Consejo: lunes y jueves tarifas más baratas, martes y viernes cuánto cuesta un aparato hoy, miércoles y sábado una guía, domingo la semana |
| 18 h, solo si hay algo que contar | 📊 Del día 1 al 3, lo que habría pagado un hogar medio el mes pasado · 💸 Cambia la tarifa fija más barata o el precio de varias |
| ~20:30, solo si hay algo que contar | 🚨 Mañana será el día más barato o más caro del último mes |
| ~20:30, con la luz de mañana | 🚗 Viernes: invitación al canal de gasolina de powerpricenow.com |
| ~20:30, con la luz de mañana | 💚 Domingo: invitación a compartir el canal, con botones de WhatsApp y Telegram (cuatro textos que se turnan) |
| ~20:30 (Worker) | 🌙 La luz de mañana, en cuanto la publica Red Eléctrica |

Los avisos con «si hay algo que contar» están en `scripts/redes-avisos.mjs`. Sale uno al día como mucho, y ese día no hay invitación: nunca más de cuatro mensajes. Las tarifas se comparan con las que había en el último aviso (guardadas en `data/redes.json`) a partir de `/datos/canal.json`, que se calcula en el build.

La web promociona el canal en las páginas de precio, comparador, aparatos y guías, y en `/telegram/`. Los enlaces están en `apps/web/src/config.ts` (`TELEGRAM_LUZ_URL`, `TELEGRAM_URL`, `BOT_LUZ_URL`).

El canal de la luz necesita el bot de la luz como **administrador** del canal y su nombre (`@canal`) en el secreto `BOT_LUZ_CANAL`.

## Bot de Telegram (conversación)

Responde por privado, sin IA (palabras clave y botones), y siempre con botones hacia la web (con `utm_source=telegram&utm_medium=bot`). Lo pesado se calcula en el build; el Worker solo lee JSON estáticos.

- **Bot de la luz** (`apps/worker/src/bot.ts`, webhook `comparadortarifaluz.es/api/telegram/luz`, secreto `BOT_LUZ_TOKEN`): precio de hoy y mañana con la tabla de 24 horas, «¿ahora es buen momento?», la tarifa más barata según consumo y potencia (clasificaciones precalculadas en `/datos/bot.json`), las tarifas de una compañía, cuánto cuesta usar un aparato ahora y en la mejor hora, guías y **aviso diario** con el precio de mañana (tabla D1 `bot_avisos`, lo manda el cron del Worker).

Puesta en marcha: crea el bot de la luz con @BotFather, pon su token en el secreto `BOT_LUZ_TOKEN` y lanza *Actions → Bot de Telegram → Run workflow*. Ese workflow pone el token en el Worker, crea la tabla y registra webhook, comandos y descripción (`scripts/bots-webhook.mjs`). Las publicaciones del canal llevan además un botón a cada bot.

## Pendiente (no se puede cerrar sin el propietario)

- **Catálogo de tarifas:** 67 tarifas oficiales de la CNMC (`npm run tarifas`, también automático cada día) y 12 a mano en `data/tarifas-manuales.json` (Iberdrola, Naturgy, TotalEnergies). Incluye 4 indexadas (Lucera y Gana Energía con fórmula oficial; Octopus Flexi y Plan Ahora de TotalEnergies aproximadas) calculadas hora a hora con el OMIE y los ajustes mensuales de REE (`npm run precios` guarda ambos). Faltan las tarifas planas personalizadas (Holaluz) y Pepeenergy.
- **Indexadas:** los costes de ajuste son la media nacional mensual de REE y las pérdidas, los coeficientes regulados; con un token de ESIOS se podrían usar los valores horarios reales.
- **Precios trimestrales:** `data/combustibles.json` (TUR del gas cada trimestre, butano cada dos meses) y `data/bono-social.json` (descuentos vigentes hasta el 31/12/2026, IPREM) llevan `verificar: true`.
- **Regulados:** todos los valores de `data/regulados.json` llevan `verificar: true`. Confirmarlos en el BOE (en especial el bono social desde el 1/7/2026 y los peajes de potencia de 2026).
- **Prueba de las 5 facturas** (±2 %) antes de publicar el comparador, y ficheros reales anonimizados para sustituir los sintéticos de `packages/csv/test`.
- **Instalador:** apagado (`INSTALADOR.activo = false` en `config.ts`): no hay formulario de estudio ni recogida de datos, y los textos legales no lo mencionan. Al tener el acuerdo, ponerlo a `true` con nombre, zona y precios: el panel sale justo debajo del resultado de la calculadora solar.
- **Instalador (datos):** nombre, zona y tabla de €/kWp en `apps/web/src/config.ts` y `ZONA_INSTALADOR` en `apps/worker/wrangler.toml`. Hoy hay precios orientativos marcados como provisionales.
- **Textos legales:** aviso legal, condiciones de uso, privacidad y cookies con los datos del titular (`SITIO` en `config.ts`). Falta el código postal y la localidad del domicilio, los datos del instalador colaborador y, recomendable, una revisión profesional.
- **Cloudflare:** seguir «Desplegar» (cuenta, nameservers en OVH, D1, primer despliegue y GitHub).
- **Telegram:** crear bot y canal y poner `TELEGRAM_URL` en `config.ts`.
- **Amazon Afiliados:** `AMAZON_TAG` en `config.ts`; sin etiqueta no se muestran enlaces.
- **Capturas** de la guía de Datadis y de las distribuidoras.
