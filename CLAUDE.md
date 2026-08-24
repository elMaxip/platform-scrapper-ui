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

`docker-compose.yml` levanta tres. **El navegador nunca habla con el monitor
directamente**: pide rutas relativas, así que todo va a quien sirvió la página.
Dentro de un contenedor `localhost` es *ese* contenedor, así que el monitor se
llama `monitor` (DNS de Compose). El puerto del monitor no se publica: lo único
que le habla es el contenedor de la UI.

nginx proxea tres prefijos, no dos: `/api`, `/ws` y **`/vnc`** — los estáticos
del noVNC, que el monitor sirve desde su propio puerto. Sin ese tercero caían
en el *fallback* de la SPA y devolvían `index.html`, o sea la app dentro de la
app en vez de la vista del navegador.

El tercer servicio es `tailscale`, y **comparte la red de `ui`, no al revés**
(`network_mode: service:ui`). Es lo contrario de casi todos los ejemplos que
circulan, y a propósito: probado, con una credencial inválida el contenedor
mata su propio `tailscaled` y reinicia en bucle, y lo que comparta *su* red se
queda sin conexión — con el orden habitual, una clave mal pegada tumbaba la
interfaz **hasta en localhost**. Tailscale es una puerta extra, no un muro de
carga.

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
[monitor]                     cuándo buscar y cómo revisar — global
[marketplace.<name>]          cómo entrar a una plataforma (usuario/contraseña)
[item.<name>]                 una búsqueda: producto, notificaciones, IA
[item.<name>.<marketplace>]   lo propio de esa plataforma: precio, ubicación,
                              filtros, target_price, enabled, language
[region.<name>]  [user.<name>]  [ai.<name>]
```

Las opciones de plataforma antes se podían escribir en tres lugares a la vez.
Ahora se **leen** de los tres (para que un archivo viejo muestre lo que de
verdad hace) y se **escriben** en uno solo: la subtabla de la plataforma dentro
del ítem. `migrationContent()` mueve lo que quedó.

Las plataformas (`facebook`, `mercadolibre`) son **incorporadas**, no
administrables: `PLATFORM_SPECS` en `src/lib/platforms.ts` refleja
`FacebookMarketItemCommonConfig` y `MercadoLibreItemCommonConfig` del backend.
Al cambiar un enum del backend, hay que actualizar ese archivo.

### Módulos de `src/lib/`

Uno por área del config, todos puros y todos con su `.test.ts` al lado:
`searchConfig` (lo global de una búsqueda), `platforms`, `schedule`, `regions`,
`users`, `aiServices`, `targets` (precio objetivo vs. mercado), `updates` +
`reviewSchedule` (revisión de publicaciones guardadas), `alerts` (cuándo sale
el aviso y cuántas **palabras** de descripción lleva), `groups` (agrupación por
ítem), `scraperState` (lecturas del estado que informa el scraper).

Los dos ajustes de paralelismo (`parallel_marketplaces`, `parallel_listing_updates`)
vienen **activados por defecto** en el monitor, así que se leen como "solo un
`false` explícito los apaga" — nunca como `=== true`, que leería mal un archivo
que no menciona la clave.

Ojo con `alerts` vs. `notifications`: en `ConfigModel`, `notifications` es la
lista de secciones `[notification.*]` —**quién** puede recibir— y `alerts` son
las dos claves de `[monitor]` que deciden **cómo** llega el aviso.

Los tests son de **lógica pura** — no hay jsdom ni testing-library. Si algo
necesita un componente montado, el diseño está mal: la lógica debería estar en
`lib/`.

### Invariantes que no son obvias

- **`matched` parte el grupo en dos.** `listings` son las que pasaron los
  filtros del monitor; `rejected` las que no. **Todos** los números del grupo
  (mínimo, promedio, máximo, cuántas hay, cuántas bajaron) se calculan solo con
  las primeras. Un grupo con todo descartado sigue apareciendo.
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
  marketplace no imprimió símbolo de moneda, **no se inventa uno**. CLP no está
  en el enum `Currency` del backend: números planos, sin `currency = "CLP"`.
- Routing hecho a mano por hash (`useRoute.ts`); escribir el hash es lo que
  cambia el estado, así que un click y el botón atrás toman el mismo camino.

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
