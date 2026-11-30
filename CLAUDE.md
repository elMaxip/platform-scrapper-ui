# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es

Frontend (React 19 + TypeScript + Vite, **sin dependencias de runtime** aparte de
react/react-dom) para el scraper `ai-marketplace-monitor`, que vive en
`../../Python/ai-marketplace-monitor` (directorio de trabajo adicional de esta
sesión). Toda la UI está en español; los comentarios del código en inglés.

El backend es la fuente de verdad de **todo**: esta app no inventa campos, no
deduce estado y no guarda nada propio. Lo único derivado en el cliente es el
precio numérico y la comuna/ciudad (`src/lib/normalize.ts`, portado del
`normalize.js` del dashboard del monitor).

## Comandos

```
pnpm dev        # Vite + proxy al monitor (127.0.0.1:8467)
pnpm build      # tsc -b && vite build
pnpm lint       # ESLint
pnpm test       # vitest run
pnpm test:watch

docker compose build && docker compose up   # los dos servicios, en contenedor

pnpm dev:demo   # la demo: el monitor simulado en el navegador, sin backend
pnpm build:demo # sitio estático en dist/ (base relativa), listo para Pages/Netlify
```

Un solo test: `pnpm vitest run src/lib/groups.test.ts` — o por nombre:
`pnpm vitest run -t "descartadas"`.

El backend tiene que estar corriendo aparte: `ai-marketplace-monitor --webui`.
Si escucha en otra dirección: `VITE_MONITOR_API=http://host:8467 pnpm dev`.

## Arquitectura

### En Docker el proxy lo hace nginx

`Dockerfile` + `docker/nginx.conf.template` son la versión en producción del
proxy de abajo: build multi-stage (Node compila, nginx sirve; la imagen final
no tiene Node) y nginx reenvía `/api` y `/ws` al monitor. Las mismas dos
razones valen ahí: mismo origen, y `/ws` necesita los encabezados `Upgrade`.

`docker-compose.yml` levanta cuatro. **El navegador nunca habla con el monitor
directamente**: pide rutas relativas, así que todo va a quien sirvió la página.
Dentro de un contenedor `localhost` es *ese* contenedor, así que el monitor se
llama `monitor` (DNS de Compose). El puerto del monitor no se publica: lo único
que le habla es el contenedor de la UI.

nginx proxea tres prefijos, no dos: `/api`, `/ws` y **`/vnc`** — los estáticos
del noVNC, que el monitor sirve desde su propio puerto. Sin ese tercero caían
en el *fallback* de la SPA y devolvían `index.html`, o sea la app dentro de la
app en vez de la vista del navegador.

El tercer servicio es `tailscale`, y es **un servicio normal de la red de
compose**: no comparte espacio de nombres con nadie. Las dos formas de
compartirlo se probaron y las dos fallaron, cada una en un sentido:
`network_mode: service:tailscale` en la `ui` —lo que hace casi todo ejemplo que
circula— tumbaba la interfaz **hasta en localhost** cuando la credencial era
mala, porque el contenedor mata su propio `tailscaled` y reinicia en bucle; y
`network_mode: service:ui` en el tailscale, que fue el arreglo de eso, se ataba
al **contenedor** que `ui` tenía en ese momento, por ID, así que cada
recreación por watchtower dejaba el nodo sin red y sin decirlo. En la red de
compose el destino del proxy es el *nombre* del servicio, que el DNS de Docker
resuelve por conexión.

La misma idea vale para la clave: `TS_AUTHKEY` se lee con `:-` y no con `:?`,
porque `:?` falla en la **interpolación** —antes de crear ningún contenedor— y
convertía una clave ausente en un `docker compose up` que no levantaba nada,
monitor incluido. Tailscale es una puerta extra, no un muro de carga, y eso
tiene que valer también para el parser.

El cuarto es `watchtower`, y de él sale la única regla que hay que tener
presente al tocar cualquiera de los dos repos: **los servicios se sirven de
`image:`, no de `build:`** — `ghcr.io/elmaxip/marketplace-scrapper-latam` y
`ghcr.io/elmaxip/platform-scrapper-ui`, ambas `:latest`, que watchtower
refresca solo cada cinco minutos. Y esas imágenes las construye CI **solo al
subir un tag `v*.*.*`**, nunca en un push a `main`. O sea que un commit no
llega a Docker: hasta que no hay tag, `docker compose up` levanta la release
anterior, y como los dos repos comparten la forma de la API hay que taggearlos
**a la vez** o una imagen nueva habla con una vieja. Para probar el código
local en su lugar hay que descomentar el bloque `build:` de `ui`.

### El proxy no es un detalle de comodidad

`vite.config.ts` proxea `/api` y `/ws` al monitor. No es solo por CORS: el
servidor del monitor entra en modo **abierto** (sin login ni token CSRF) cuando
la petición llega por loopback. Fetchear cross-origin rompería las dos cosas.
`/ws` necesita `ws: true` explícito o el WebSocket de logs no hace upgrade.

### Tres flujos de datos, tres hooks

- `useListings` — feed incremental de publicaciones. El servidor sella cada
  escritura con una `revision` monótona; sincronizar es "dame todo lo que esté
  sobre mi cursor" hasta que diga que no hay más. Todo vive en un `Map` en
  memoria, keyed por `marketplace:id`. Un `epoch` distinto significa que el
  store se reconstruyó → hay que rehacer la copia local desde cero. Los borrados
  llegan como **tombstones** (`deleted: true`, sin ningún otro campo).
- `useConfig` — el `config.toml` entero. Ver abajo.
- `useMonitor` + `useScraperState` + `useLogs` — estado en vivo. `useLogs`
  expone un `pulse` que se incrementa por cada línea de log recibida: es **el
  único canal de eventos** de la app. `useScraperState(pulse)` relee el estado
  cuando algo pasa (throttled a 1,5 s) en vez de hacer polling agresivo. El
  socket solo se abre mientras la pantalla Estado está montada.

### Editar la configuración: texto entero, funciones puras

**No hay endpoints por campo.** El servidor entrega el `config.toml` como texto
crudo más un escaneo de sus secciones (`ConfigSection`: nombre, `line_start`,
`line_end`, `fields`), y lo recibe de vuelta como texto crudo con `base_mtime`.
Guardar es: renderizar la sección nueva, empalmarla sobre el rango de líneas que
informó el servidor, PUT del archivo completo. El servidor lo valida con el
cargador real y rechaza lo inválido con **su propio mensaje**.

La regla que ordena el código: **todo lo que reescribe el archivo vive en
`src/lib/configModel.ts` y es puro** — entra el `ConfigFile` que sirvió el
servidor, sale el texto a guardar (`Rewrite = {ok, content} | {ok:false, error}`).
`useConfig` solo hace la petición, guarda el estado y traduce errores. Por eso
las reglas de reescritura se testean contra archivos reales sin navegador.

Consecuencias que hay que respetar al tocar esto:

- Fuera de la sección editada el archivo queda **byte por byte** intacto,
  incluidas las máscaras `<REDACTED>` que el servidor restituye al escribir.
- Los comentarios **dentro** de la sección que se reescribe se pierden.
- Las claves que el formulario no conoce se **conservan**.
- El escaneo del servidor no asocia campos a encabezados con comillas
  (`[item.'playstation 5']` llega con `fields: {}`), así que ese cuerpo se
  parsea en el cliente (`src/lib/tomlParse.ts`).
- `src/lib/toml.ts` solo soporta las formas de valor que el esquema usa:
  strings, enteros, booleanos y arrays de esos.

### Dónde vive cada dato del config

```
[monitor]                     cuándo buscar, cómo revisar y qué avisar — global
[marketplace.<name>]          cómo entrar a una plataforma (usuario/contraseña)
[item.<name>]                 una búsqueda: producto, notificaciones, IA y,
                              si tiene una propia, cuándo corre ella
[item.<name>.<marketplace>]   lo propio de esa plataforma: precio, ubicación,
                              filtros, target_price, excluded_price_patterns,
                              enabled, language
[track.<name>]                una página de producto seguida por dirección:
                              url, min_stock, group, notify — hermana de `item`,
                              no una variante suya. **No es una búsqueda**: no se
                              programa, no aparece en “Búsquedas que el scraper
                              está usando” y se lee una sola vez, al crearla
[price_patterns.<name>]       una lista de patrones de precios excluidos con
                              nombre, reutilizable — hermana de `region`
[region.<name>]  [user.<name>]  [ai.<name>]  [notification.<name>]
```

Las opciones de plataforma antes se podían escribir en tres lugares a la vez.
Ahora se **leen** de los tres (para que un archivo viejo muestre lo que de
verdad hace) y se **escriben** en uno solo: la subtabla de la plataforma dentro
del ítem. `migrationContent()` mueve lo que quedó.

Las plataformas son **incorporadas**, no administrables: `PLATFORM_SPECS` en
`src/lib/platforms.ts` refleja las clases de config del backend. Al cambiar un
enum del backend, hay que actualizar ese archivo.

Son de dos clases, y la diferencia decide bastante código:

- **Marketplaces** (`facebook`, `mercadolibre`): una publicación es un objeto,
  vendido una vez, por una persona, en un lugar, y desaparece al venderse. Una
  búsqueda corre en todos ellos salvo que diga lo contrario.
- **Tiendas** (`lider`, `sodimac`): una "publicación" es una entrada de
  catálogo que existe compre alguien o no, tiene stock, no tiene ubicación y
  siempre es nueva. `retailer.py` es la base común; cada una aporta cuatro
  cosas —URL de búsqueda, parser de resultados, parser de ficha y lectura de
  estado— y hereda el resto. Las cuatro son **funciones puras de un payload**,
  que es lo que permite testearlas sin navegador.

Una tienda es **opt-in por búsqueda** (`Marketplace.opt_in`): corre solo si
existe `[item.<x>.<tienda>]`. No es estética — quien vigila una PS5 usada en
Facebook no quiere una página de cajas nuevas a precio de lista, y encender dos
plataformas nuevas en todas las búsquedas existentes al actualizar es un cambio
que nadie pidió y que llega en forma de notificaciones. Por eso la UI escribe
`enabled = true` explícito al encenderlas: una sección vacía se descarta al
guardar, y el interruptor diría "encendido" con un monitor que no busca ahí.

Las dos tiendas son aplicaciones Next.js y se leen por su propio
`__NEXT_DATA__` (`nextdata.py`), no por el HTML renderizado: los nombres de
clase se generan en el build y cambian en cada deploy, mientras que el payload
es el mismo objeto que lee el JavaScript del sitio.

### Módulos de `src/lib/`

Uno por área del config, todos puros y todos con su `.test.ts` al lado:
`searchConfig` (lo global de una búsqueda, su programación incluida),
`platforms`, `schedule` (las tres claves, para la global y para la de una
búsqueda), `regions`,
`users`, `aiServices`, `targets` (precio objetivo vs. mercado), `updates` +
`reviewSchedule` (revisión de publicaciones guardadas), `alerts` (qué se avisa,
cuándo sale el aviso y cuántas **palabras** de descripción lleva), `groups`
(agrupación por ítem y por grupo de seguimientos), `scraperState` (lecturas del estado que informa el
scraper), `pricePatterns` y `templates` (espejos de `price_patterns.py` y
`templates.py`), `pricePatternSets` (las secciones `[price_patterns.*]`),
`currencies` (qué monedas se ofrecen y cuáles se pueden convertir),
`resources` (las lecturas de recursos del equipo, en palabras),
`trackers` (las secciones `[track.*]`),
`settingsChanges` (el borrador de Ajustes: qué cambió, qué dice cada chip de la
barra de guardado y en qué orden se escribe cada parte),
`logFiles` (los archivos de registro: cuál se está viendo, de cuándo y de qué
tamaño), `priceChart` (la geometría del gráfico de precios: escalones, color y
qué punto hay bajo el cursor).

`pricePatterns.ts` y `templates.ts` están **duplicados a propósito** con su
módulo de Python: el servidor rechaza lo inválido con su propio mensaje, pero
eso llega recién al guardar, y un campo que no sabe si `{titel}` existe deja
publicar avisos sin título durante semanas. Si cambia la sintaxis o la lista de
variables en el backend, cambia también acá.

Los dos ajustes de paralelismo (`parallel_marketplaces`, `parallel_listing_updates`)
vienen **activados por defecto** en el monitor, así que se leen como "solo un
`false` explícito los apaga" — nunca como `=== true`, que leería mal un archivo
que no menciona la clave.

Ojo con `alerts` vs. `notifications`: en `ConfigModel`, `notifications` es la
lista de secciones `[notification.*]` —**quién** puede recibir— y `alerts` son
las claves de `[monitor]` que deciden **qué** se avisa (los tres motivos) y
**cómo** llega (inmediato o al final, cuántas palabras de descripción). El
**texto** del aviso no está ahí: vive en el canal, como `template*` sobre
`PushNotificationConfig`, y se edita dentro de cada usuario.

Los tests son de **lógica pura** — no hay jsdom ni testing-library. Si algo
necesita un componente montado, el diseño está mal: la lógica debería estar en
`lib/`.

### La demo: el otro lado del cable, simulado

`--mode demo` (`.env.demo` pone `VITE_DEMO=1`) hace un sitio estático para el
portafolio. **La interfaz es la de producción sin un solo cambio**; lo único
simulado es el servidor, y entra por dos puertas: `request()` en
`api/client.ts` llama a `demoFetch` en vez de `fetch`, y `openLogStream()`
devuelve un `DemoSocket` en vez del WebSocket. Las dos descargas (CSV y logs)
son `data:` URLs. Todo lo demás —hooks, `configModel`, el empalme por rango de
líneas— corre igual que contra el monitor real, y por eso la demo prueba algo.

`src/demo/`: `world.ts` es un monitor de juguete con reloj comprimido
(planificador, carriles en paralelo, ronda de revisión que encuentra bajadas,
pausa/detener, captcha de Mercado Libre, guardados que tardan en aplicarse y un
log que lo narra); `server.ts` lo expone con los mismos códigos de estado (400
y 409 al guardar); `configFile.ts` replica **línea por línea** `scan_sections`
del backend —un escaneo que se corriera una línea empalmaría cada guardado una
línea fuera— y valida las referencias que valida el cargador; `seed.ts` y
`catalog.ts` generan el config y las publicaciones, **inventadas** (un portafolio
es público y los vendedores de un scrape real no aceptaron salir en uno) y
relativas a *ahora*, para que la demo no envejezca.

En el build normal `import.meta.env.VITE_DEMO` es una constante falsa: la rama
se pliega y `src/demo/` no llega al bundle. Si se toca la forma de un endpoint,
hay que tocar también `server.ts`/`world.ts`, o la demo miente.

### El registro son dos cosas, y la pantalla dice cuál

`useLogs` + `/ws/stream` es el **búfer en vivo**: los últimos cientos de
registros que el monitor tiene en memoria. Los **archivos** son otra cosa: el
monitor viene escribiendo `ai-marketplace-monitor.log` con rotación (1 MB, cinco
respaldos) desde siempre, y hasta ahora solo se llegaba a ellos con una shell
dentro del contenedor. `/api/logs/files` los lista, `/api/logs/file` devuelve la
cola de uno y `/api/logs/download` los entrega todos en un zip.

Un archivo rotado **no se actualiza solo**, y por eso `LogConsole` nombra
siempre la fuente en vez de dejarla deducir: leer un archivo de hace una hora
sin saber que lo es se ve exactamente igual que un scraper detenido. El nivel
solo filtra el vivo — un archivo es texto, no registros, y el nivel que trae
cada línea lo lee `lineTone` de la columna que escribe el formateador del
backend, sin adivinar cuando la línea no lo dice.

### Invariantes que no son obvias

- **La programación es una sola pregunta con dos lugares donde responderla, y
  no responder es una respuesta.** Las tres claves (`search_interval`,
  `max_search_interval`, `start_at`) viven en `[monitor]` y valen para todo; una
  `[item.*]` que escriba **cualquiera** de las tres se contesta sola y deja de
  mirar la global entera. Es todo o nada por búsqueda, y lo que decide es que la
  clave esté escrita, no su valor. Por eso apagar las tres casillas **borra** las
  claves en vez de copiarle los valores globales: una copia dejaría de seguir a
  `[monitor]` con exactamente el mismo aspecto que una búsqueda que sí lo sigue,
  y el próximo cambio de la global la saltaría sin decirlo. Consecuencia directa:
  `scheduleContent` —guardar la global— **no toca las secciones `[item.*]`**, y
  una programación en un `[item.*]` ya no es deuda que migrar sino una búsqueda
  con horario propio. Sí sigue siéndolo la de un `[marketplace.*]`: no es de
  ninguna búsqueda en particular, así que al migrar pasa a ser la global.
- **`matched` parte el grupo en dos.** `listings` son las que pasaron los
  filtros del monitor; `rejected` las que no. **Todos** los números del grupo
  (mínimo, promedio, máximo, cuántas hay, cuántas bajaron) se calculan solo con
  las primeras. Un grupo con todo descartado sigue apareciendo.
- **Una tarjeta de Resultados es una de tres cosas, y `Group.kind` decide qué
  pasa al abrirla.** `search` son las publicaciones que encontró una búsqueda y
  `trackerGroup` son varios seguimientos que el usuario juntó: las dos son
  grupos y se abren como grupos. `tracker` **no es un grupo de uno**: es una
  publicación concreta que alguien decidió mirar, y la tarjeta lleva
  directamente a su ficha por la ruta `#/grupo/<id>/<publicación>`, que ya
  existía. Un seguimiento recién creado, sin publicación todavía, cae a la
  vista de grupo en vez de a una ruta rota.
- **La agrupación de los seguimientos llega del config, no de las
  publicaciones.** El scraper sella una página seguida con el nombre del
  seguimiento, porque para él ese *es* el ítem detrás de ella; que dos
  seguimientos sean el mismo producto es una decisión que el usuario tomó en el
  archivo (`[track.<x>] group`). Por eso `buildGroups` recibe el mapa
  `nombre → grupo` (`trackerGroups`, en `useConfig`) y `App` llama a
  `useConfig` antes que a `useListings`.
- **El nombre de un grupo comparte espacio con las búsquedas y los
  seguimientos**, y tiene que hacerlo: el registro del top 1 se guarda bajo ese
  nombre, así que un grupo llamado igual que una búsqueda compartiría su oferta
  más barata y anunciaría sus gangas. Lo rechaza el backend
  (`config.get_tracker_config`) y lo ataja antes `validateTracker`.
- **Una lista de patrones guardada es una referencia, no una copia.** Es la
  misma forma que las regiones y por el mismo motivo: los precios basura son del
  mercado y no de una búsqueda, así que las mismas tres o cuatro reglas se
  quieren en todas. Editar la lista cambia todas las búsquedas que la usan —
  eso *es* lo reutilizable. Lo que no puede pasar es una referencia rota, y de
  eso se encargan las tres cosas que también protegen a las regiones: renombrar
  arrastra el nombre nuevo (`renamePricePatternSetEdits`), eliminar se rechaza
  mientras alguna la use (`pricePatternSetUsage`), y el backend rechaza por
  nombre una lista que no existe. El monitor resuelve los nombres a patrones
  antes de buscar (`expand_price_patterns`), así que el filtro sigue leyendo una
  sola lista plana y la pantalla de estado muestra esa lista y no los nombres.
- **Dónde mira una regla de palabras decide cuándo se puede responder.** Las dos
  claves de siempre (`keywords`, `antikeywords`) miran título y descripción
  juntos y no cambiaron; las cuatro con sufijo miran una sola mitad. Lo que llega
  hasta el scraper es lo segundo: el título está en la grilla de resultados de
  una tienda y la descripción no, así que una búsqueda cuyas reglas son todas de
  título recorre el catálogo entero sin abrir una sola ficha, y una regla que
  todavía no se puede responder queda *sin responder* en vez de darse por
  cumplida o por incumplida. El formulario lo dice campo por campo porque es la
  diferencia entre las dos mitades de un mismo par de reglas.
- **En Docker, “el equipo” es la máquina que sea el kernel.** En Linux es el
  anfitrión y no cuesta nada: `/proc/meminfo` y `/proc/stat` no están
  namespaced, así que un contenedor ya lee la RAM y los núcleos reales. Dos
  cosas no: el **disco**, que mide su propio filesystem salvo que se le monte el
  del host (`AIMM_HOST_ROOT` en el compose) — en Docker Desktop ese es un disco
  virtual disperso que anuncia un terabyte que no tiene y dice que sobra espacio
  hasta que el disco real se llena — y el **límite de cgroup**, invisible para
  `/proc/meminfo`: un contenedor con tope de 4 GB en un host de 64 informa 64 y
  se ve sano justo hasta que el kernel lo mata. En Docker Desktop sobre Windows
  hay una segunda frontera y no se puede cruzar: el kernel es el de la VM de
  WSL2 y Windows está del otro lado de un hipervisor. Montar `/proc` no sirve,
  porque el host *es* la VM. Por eso `machine.kind` lo dice en la pantalla en
  vez de fingir.
- **El umbral de una temperatura lo pone el driver, no nosotros.** 85 °C es
  rutina en una GPU y una emergencia en un SSD, así que un número elegido acá
  pintaría de rojo cosas que están perfectas. Sin umbral informado, sin color.
- **Los recursos son del equipo que corre el scraper, no de este navegador.**
  Son dos máquinas distintas en cuanto alguien abre la interfaz desde el
  teléfono. Vienen en `/api/scraper/state`, que todas las pantallas ya piden, y
  salen de un muestreo que el backend hace en su propio hilo: abrir la pantalla
  no mide nada. Una lectura que no se pudo tomar dice “No disponible” con su
  motivo — un 0% en una GPU que no existe se lee como una GPU ociosa, que es
  peor que no poner nada. Los navegadores contados son **solo los del scraper**,
  porque los publican los hilos que los tienen abiertos y no se deducen mirando
  la máquina.
- **El estado del scraper lo informa el monitor** (`run_state` en `/api/status`),
  nunca se deduce de si hay una búsqueda corriendo. `paused` y `stopped` son
  distintos: de una pausa se vuelve reanudando, de un corte se vuelve iniciando.
- **Guardar y que el scraper lo use son dos eventos.** Se comparan por hash de
  archivo (`config_sync`), no por marcas de tiempo del navegador. El mensaje de
  "ya se está usando" sale de `config_sync.applied`, que escribe el monitor.
- **Los borrados son permanentes**: dejan lápida y el monitor no vuelve a
  registrar esa publicación.
- **Las URLs de imagen de Facebook expiran** → toda imagen va dentro de
  `SafeImage.tsx` (marco de proporción fija con placeholder).
- Los precios llegan como texto (`"450 000"`, `"180 000 | $200 000"`). Si el
  marketplace no imprimió símbolo de moneda, **no se inventa uno**.
- **Aceptar una moneda y poder convertirla son dos cosas distintas**
  (`lib/currencies.ts`). CLP, ARS, COP, PEN y UYU ya se aceptan —antes CLP ni
  siquiera existía y ARS estaba pero el conversor nunca la conoció, que es la
  misma equivocación en los dos sentidos— y ninguna tiene tipo de cambio: el
  conversor es la tabla del BCE. Nombrar la moneda de una ciudad igual sirve
  (dice en qué precia, y un monto en esa misma moneda no necesita conversión), y
  un monto en otra se envía como el número a secas con un aviso en el log, en
  vez de reventar armando la URL. El selector ofrece una lista curada, no el
  enum entero: diez de sus cuarenta y dos códigos son monedas retiradas de
  circulación, que el backend sigue aceptando para no rechazar un archivo viejo.
- Routing hecho a mano por hash (`useRoute.ts`); escribir el hash es lo que
  cambia el estado, así que un click y el botón atrás toman el mismo camino.
- **Buscar y revisar son dos trabajos, no uno.** La búsqueda mira solo
  publicaciones nunca vistas (`observations.is_known`); todo lo que pasa
  después —precio, stock, que la bajen— es de la revisión, en la ficha de la
  publicación, donde esas cosas se pueden leer de verdad. Reemplazó a un
  cooldown de 15 minutos que preguntaba lo equivocado: hacía competir a los dos
  flujos, y si la búsqueda corría 16 minutos después de una revisión reabría
  cada ficha que la revisión acababa de leer.
- **Un precio basura no es un precio caro ni uno barato**, es uno que no se
  sabe. `excluded_price_patterns` se aplica **antes** que mínimo, máximo y
  objetivo (`Marketplace.junk_price`): dejar pasar un 999999 de relleno es cómo
  un grupo termina con ese "precio máximo" y un 0 como "el más barato".
- **Un aviso tiene un motivo**, y hay **tres** que se pueden apagar
  (`notify_reasons.py`): nuevas (`notify_new`), bajadas de precio
  (`notify_price_drop`) y top 1 (`notify_top_listing`). Las dos primeras vienen
  encendidas porque es lo que el monitor hizo siempre; la tercera apagada
  porque manda mensajes que nadie pidió todavía. El aviso de **stock bajo no es
  uno de ellos**: `LOW_STOCK` no está en `_REASON_OF`, cae en `OTHER` y siempre
  se permite. Una clave ausente es el **valor por defecto**, nunca `false` —
  leerla como `false` dejaría mudo a un monitor cuyo archivo es anterior al
  ajuste.
- **La bajada de precio la avisa la revisión, no la búsqueda.** Es la
  consecuencia directa de la invariante de arriba: una búsqueda nunca vuelve a
  entregar una publicación conocida, así que `LISTING_DISCOUNTED` no tenía por
  dónde salir y `notify_price_drop` no hacía nada aunque estuviera encendido.
  Ahora la ronda de revisión reporta las bajadas (`RefreshReport.drops`) y
  `_announce_price_drops` las avisa, al lado del top 1 y del stock bajo. “Más
  barato” se mide **contra lo último que se le dijo a ese usuario**, no contra
  el snapshot guardado: a quien ya se le avisó a un precio que la publicación
  todavía no bajó no se le repite.
- **A quien no se le avisó nunca se le avisa igual, con el precio del store.**
  Era un silencio, y el silencio era el error: en la caché de un usuario no se
  escribe nada si no se le avisó, así que `notify_new = false` —justo lo que
  pone quien solo quiere enterarse de las bajadas— dejaba a todas las
  publicaciones sin precio de referencia y a `notify_price_drop` sin hacer
  absolutamente nada. En un seguimiento es peor todavía: “no la conoce” es falso
  por construcción, la dirección la pegó el usuario. Ahora vale el precio que la
  publicación tenía antes de esa misma relectura (`PriceDrop.previous`), que
  además viaja con el aviso para que pueda decir más barato **que qué**. El
  motivo va forzado (`LISTING_DISCOUNTED`) porque una caché vacía se lee como
  `NOT_NOTIFIED`, cuyo motivo es “nueva” — el interruptor que está apagado. No
  puede inundar: en `report.drops` solo está lo que bajó en esa tanda, nunca la
  cola atrasada.
- **`{item}` dice el grupo cuando el seguimiento está en uno** (`_item_label`,
  el mismo mapa del que sale `_top_scopes`). El nombre que el scraper le sella a
  una página seguida es el slug que la interfaz armó con el título; el nombre
  que el usuario eligió es el del grupo. Las búsquedas y los seguimientos sin
  grupo no están en ese mapa, así que sus avisos se arman exactamente igual que
  antes.
- **El top 1 no habla de una publicación sino de la búsqueda entera**, así que
  no se puede deducir del caché de notificaciones: se calcula en `toplist.py`
  al terminar cada búsqueda y cada ciclo de revisión, y solo sale cuando el
  número **baja** — otra publicación al mismo precio no es noticia.
- **Una plantilla se escapa entera, texto del usuario incluido**
  (`templates.py`). No es cosmético: un `.` sin escapar en MarkdownV2 hace que
  Telegram **rechace** el mensaje, así que una plantilla que diga
  "Precio: $399.990" no llegaría nunca. Por eso las plantillas son texto plano
  y no admiten markup.
- **Una dirección de seguimiento puede ser un archivo del disco**
  (`file:///C:/…/pagina.html`, `local_page()` en `tracking.py`). No es un borde:
  es la única forma de probar lo que solo pasa en un *cambio* —se guarda la
  página, se edita el precio a mano, se corre la revisión y tiene que salir el
  aviso de baja— sin esperar a que una tienda se mueva. Solo `.html`/`.htm`, y
  el límite es el punto: la dirección la lee el proceso del servidor, así que
  sin él “analizar página” sería leer cualquier archivo de la máquina. El
  archivo tiene que estar donde corre el monitor, no donde corre el navegador.
- **Un seguimiento es una publicación sin búsqueda detrás** (`tracking.py`).
  Esa es toda la idea: `TrackedMarketplace` tiene forma de marketplace para que
  una página seguida entre al mismo store de observaciones, a la misma cola de
  revisión, a las mismas notificaciones y al mismo panel sin que ninguno de
  ellos aprenda un tipo nuevo. **Sin búsqueda detrás es literal**: no se
  programa como una, no sale en “Búsquedas que el scraper está usando”, y su
  página se lee **una sola vez** —al crearla, en un navegador propio que se
  cierra al terminar— para después vivir en el ciclo de revisión como cualquier
  publicación guardada. Programarla como búsqueda era una ventana vacía cada
  media hora: la búsqueda solo mira lo nunca visto, y lo único que un
  seguimiento tiene ya estaba visto desde el primer día.
- **Un número que no está no es cero.** La mayoría de las páginas no publica
  stock; el aviso por `min_stock` calla en vez de dispararse en cero, y el
  `stock` que publica cada tienda no es lo mismo (Sodimac: unidades que deja
  poner en el carro; Lider: tope por pedido). Ni `stock` ni `availability`
  entran en `Listing.hash`: el contador bajando de 45 a 44 no es "la
  publicación cambió".

## Diseño

El sistema de diseño vive en el lienzo de claude.ai «Scrapper UI rediseño»
(una pantalla por artboard, más «Sistema de diseño»); `design/scrapper.pen` es
el anterior. `src/index.css` es su implementación: los `:root` son esos
tokens y las piezas compartidas (panel con borde en degradado, botones píldora,
chips, control segmentado, el recorte `.notch` de la esquina de una tarjeta
donde van sus botones de ícono). Lo propio de cada pantalla está en
`src/styles/<área>.css`, importado después. Casi negro y **un solo acento, el
naranja suave**, gastado en la acción primaria, los gráficos y la etiqueta de la
más barata del grupo; el precio en sí va en blanco. Bajó es verde, subió es
coral, pausa/pendiente amarillo y "lo que viene" azul. Geist para todo (las
cifras con dígitos tabulares, `.num`) y Geist Mono para el registro; se cargan
de Google Fonts con fallbacks del sistema. Los íconos son trazos en
`components/icons.tsx`.

La navegación es un riel a la izquierda (`.rail` en `App.tsx`), en tres grupos
(Explorar, Configurar, Monitor; Seguimientos es una pantalla propia en
`#/seguimientos`) y de ancho fijo: el diseño está dibujado a 1440 px, pero en una pantalla
más ancha lo que crece es el contenido, no el margen alrededor de la app. El
riel lleva abajo el estado del scraper en vivo (`lib/monitorLabel.ts`), porque
"¿está corriendo?" se pregunta desde cualquier pantalla; los botones que lo
mueven (`MonitorActions`) van en la cabecera de Estado, y lo que el monitor
tiene que decir (`MonitorNotices`) debajo de la cabecera de Estado y de
Búsquedas. Estado y Ajustes van en dos columnas (`.status-grid`,
`.settings-grid`): a la izquierda lo que se hace, a la derecha con qué. En
Estado, «Recursos del equipo» **no va en la columna lateral** sino en una
franja a todo el ancho debajo de las dos (`.panel--wide`, `.meters--grid`,
`.resource-details`): son seis lecturas más temperaturas, discos y equipo, y
apiladas en 420 px hacían una columna de casi mil píxeles al lado de tres
paneles de doscientos — media pantalla vacía a la izquierda.

El gráfico de precio (`Sparkline.tsx`, «Gráfico de precio» en el diseño) es
una **línea en escalones**, no una curva: cada precio se mantiene plano hasta
que llega el siguiente, que es lo que una serie de precios *es* — una
pendiente entre dos lecturas diría que el precio fue derivando. Sin ejes, sin
relleno y sin puntos; el único punto es el del cursor, que lleva la guía y la
cajita con el precio y la fecha de ese escalón. El color juzga la **serie
entera** (verde si terminó más barata que como empezó, coral si más cara, gris
si igual), no el último tramo. La geometría vive en `lib/priceChart.ts`, que se
testea sin navegador; el componente solo mide su caja y sigue el puntero. En
la ficha, «Historial de precios» es solo el gráfico: la lista de fechas y
precios que iba debajo repetía lo que el cursor ya dice.

Lo que no cabe desplegado en su sitio se abre en un **modal**, y hay uno solo
(`Modal.tsx`, sobre el mismo `.overlay` que `ConfirmDialog`): los formularios
de usuario, servicio de IA, región y lista de patrones en Ajustes. Los
errores del registro no tienen modal propio: son el nivel «Errores» de la
consola de Estado. La regla es que la página de atrás no
crece: el modal se tapa a la altura de la ventana y lo que se desplaza es su
cuerpo, con cabecera y pie fijos. Los formularios de página (Nueva búsqueda,
Nuevo seguimiento) ocupan todo el ancho del contenido; los campos de un panel
van de a dos a 1440 px y de a tres en pantallas anchas.

En "Búsquedas que el scraper está usando" no hay botones: la fila entera es
"ejecutar ahora", el clic derecho la pone (o la quita) como siguiente, un chip
de plataforma encendido —verde, con punto— es "detener la búsqueda en esa
plataforma" y la insignia "Corriendo ahora" detiene la búsqueda entera. Un
chip apagado no hace nada porque el monitor no sabe empezar una sola
plataforma. Las programaciones (la global, la de una búsqueda y la de la
revisión) son el mismo `SchedulePicker`: tres campos y no tres casillas, y el
modo se deduce de lo escrito, igual que `scheduleFromFields` lee el archivo.

## Estilo

- Cero dependencias de runtime nuevas sin una razón fuerte (el Sparkline está
  dibujado a mano por eso).
- Los comentarios explican **por qué**, y suelen nombrar el error concreto que
  la decisión evita. Al modificar código comentado así, actualizar el porqué.
- El React Compiler está activo (`babel-plugin-react-compiler` vía
  `@rolldown/plugin-babel`): no agregar `useMemo`/`useCallback` defensivos.
- `tsconfig.app.json` tiene `noUnusedLocals`, `noUnusedParameters`,
  `erasableSyntaxOnly` y `verbatimModuleSyntax` — los imports de tipo van con
  `import type`.
