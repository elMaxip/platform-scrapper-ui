# scrapper-ui

Interfaz web para el scraper
[ai-marketplace-monitor](https://github.com/elMaxip/marketplace-scrapper-latam): explora las
publicaciones que encuentra en Facebook Marketplace y administra qué productos
busca. React + TypeScript + Vite, sin dependencias extra.

El scraper busca en Facebook Marketplace y en Mercado Libre; la interfaz trata
ambos como una sola búsqueda de producto y muestra de dónde vino cada
publicación.

Cuatro secciones:

- **Resultados** — grupos de publicaciones → publicaciones → detalle, con el
  origen de cada una, filtro por plataforma, cuánto subió o bajó cada precio,
  un sparkline de su evolución, la distancia al precio objetivo y la
  exportación del grupo a CSV.
- **Búsquedas** — alta/edición/borrado de productos, y los controles del
  monitor (forzar scraping / pausar / pausar forzosamente).
- **Ajustes** — lo que vale para todo el sistema: la programación del scraping,
  cómo se revisan las publicaciones ya guardadas, las regiones reutilizables,
  las sesiones del navegador, los usuarios a notificar y los servicios de IA.
  Las plataformas **no** se administran aquí: vienen incluidas.
- **Estado** — qué está haciendo el scraper _ahora_, con qué configuración, y
  su registro en vivo. Ver [Estado del scraper](#estado-del-scraper).

### Las plataformas vienen incluidas

Facebook Marketplace y Mercado Libre son parte del programa, no algo que se
agregue: aparecen las dos en cada búsqueda nueva y ahí se elige en cuáles corre.
Ya no hay un “Ajustes → Plataformas” donde agregarlas o quitarlas.

Antes había que agregarlas antes de poder usarlas, y ese paso tenía exactamente
un modo de fallar —olvidarlo—, cuyo resultado era una búsqueda que se veía
completa y no corría en ninguna parte. Una sección `[marketplace.*]` sigue
siendo válida en el archivo, pero ahora solo dice **cómo entrar** a una
plataforma (usuario y contraseña), no que exista.

Lo que sí es de cada búsqueda, y antes era global:

- **el idioma de Facebook** (`es_LA` por defecto), porque dos búsquedas pueden
  mirar países distintos y leer páginas en idiomas distintos;
- **si corre o no en esa plataforma**, con sus filtros propios.

Y lo que desapareció del todo: la opción “no buscar en Mercado Libre sin una
sesión iniciada”. Mercado Libre se busca siempre, con sesión o sin ella; si el
sitio empieza a pedir cuenta, el monitor espera y lo dice. Un interruptor que
apagaba la plataforma en nombre del usuario producía el peor resultado posible:
un monitor sano que no buscaba en ninguna parte. Un archivo que todavía traiga
`require_login` sigue cargando, con la clave ignorada y un aviso que la nombra.

### Cero búsquedas es un estado válido

Una instalación nueva empieza sin ninguna búsqueda, y puedes borrar la última
sin que nada se queje. El scraper se queda esperando: no abre el navegador, no
consulta nada y no gasta recursos hasta que exista al menos una búsqueda; en
cuanto la creas la toma sin reiniciar nada.

(Antes no era así por dos motivos, ambos corregidos: la plantilla de primer
arranque traía una búsqueda de ejemplo —una GoPro— que nadie había pedido, y el
cargador de configuración exigía una sección `[item]`, así que borrar la última
búsqueda se rechazaba con un error del validador.)

### Qué se configura dónde

Cada dato se pregunta en un solo lugar:

|                                                                    | Dónde vive            | En el archivo                      |
| ------------------------------------------------------------------ | --------------------- | ---------------------------------- |
| Producto (frases, palabras, vendedores excluidos, descripción)     | Búsqueda              | `[item.<nombre>]`                  |
| Notificaciones e IA (a quién avisar, qué servicio evalúa, prompts) | Búsqueda              | `[item.<nombre>]`                  |
| Precio, ubicación y filtros propios de una plataforma              | Búsqueda → plataforma | `[item.<nombre>.<marketplace>]`    |
| Precio objetivo (lo que esperas pagar ahí)                         | Búsqueda → plataforma | `target_price` en esa subtabla     |
| Si la búsqueda corre o no en una plataforma                        | Búsqueda → plataforma | `enabled` en esa subtabla          |
| Cuándo se ejecuta el scraping                                      | Ajustes               | `[monitor]`                        |
| Cómo se revisan las publicaciones guardadas                        | Ajustes               | `[monitor]`                        |
| Idioma con el que se leen las páginas de Facebook                  | Búsqueda → plataforma | `language` en esa subtabla         |
| Cómo entrar a una plataforma (usuario/contraseña)                  | Ajustes               | `[marketplace.<nombre>]`, opcional |
| Usuarios que reciben avisos                                        | Ajustes               | `[user.<nombre>]`                  |
| Servicios de IA                                                    | Ajustes               | `[ai.<nombre>]`                    |

Antes, el precio, la ubicación y los filtros se podían escribir en tres lugares
a la vez (los ajustes de la plataforma, la búsqueda, y la subtabla de la
búsqueda para esa plataforma), y por eso el mismo campo mostraba valores
distintos según por dónde se entrara. Ahora se **leen** de los tres —para que un
archivo viejo siga mostrando lo que de verdad hace— y se **escriben** en uno
solo: la subtabla de la plataforma dentro de la búsqueda. Si quedan ajustes
antiguos, Ajustes ofrece moverlos de una vez (`migrationContent` en
`src/lib/configModel.ts`).

## De dónde salen los datos

El scraper guarda cada avistamiento en su caché de disco
(`~/.ai-marketplace-monitor/cache.db`) y su configuración en
`~/.ai-marketplace-monitor/config.toml`. Su propio servidor web expone ambos:

| Endpoint                                        | Uso                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/listings?since=N&limit=M`             | Sincronización incremental de publicaciones: `{epoch, revision, cursor, more, count, records[]}`.                                                                                                                                                                                                                                                |
| `POST /api/listings/delete`                     | Borra publicaciones por su clave `marketplace:id`. **Permanente**: deja una lápida y el monitor no vuelve a registrarlas.                                                                                                                                                                                                                        |
| `GET /api/listings/export.csv?item=<nombre>`    | Todas las publicaciones de un grupo, en CSV.                                                                                                                                                                                                                                                                                                     |
| `GET /api/config/file/primary`                  | El config.toml completo (con los secretos enmascarados) más el escaneo de sus secciones.                                                                                                                                                                                                                                                         |
| `PUT /api/config/file/primary`                  | Escribe el archivo. El servidor lo valida con el cargador real y rechaza lo inválido con su propio mensaje.                                                                                                                                                                                                                                      |
| `GET /api/status`                               | Archivos de config, switch de pausa (`pause`, persistente en `paused.json`), qué está haciendo el scraping ahora (`scraping`, incluidas las plataformas en enfriamiento), la fase del bucle (`phase`), si el scraper ya cargó lo último guardado (`config_sync`) y cuál fue el último cambio que tomó estando en marcha (`config_sync.applied`). |
| `GET /api/scraper/state`                        | El estado detallado: fase y desde cuándo, búsquedas cargadas con su última y próxima ejecución, avance de la revisión de publicaciones, y configuración guardada vs. cargada.                                                                                                                                                                    |
| `GET /api/logs`                                 | Las últimas líneas del log del monitor (su búfer circular).                                                                                                                                                                                                                                                                                      |
| `WS /ws/stream`                                 | Las líneas nuevas, en vivo. El proxy de Vite lo reenvía (`ws: true` en `vite.config.ts`).                                                                                                                                                                                                                                                        |
| `GET /api/marketplace/sessions`                 | Qué sesión hay guardada por plataforma: cuántas cookies, de qué dominios, hasta cuándo. **Nunca** los valores.                                                                                                                                                                                                                                   |
| `POST/DELETE /api/marketplace/<nombre>/session` | Importa o borra una sesión traída de tu navegador.                                                                                                                                                                                                                                                                                               |
| `GET/POST /api/monitor/pause`                   | Mueve el switch. Con `force: true` además pide cortar la búsqueda en curso.                                                                                                                                                                                                                                                                      |
| `POST /api/monitor/run`                         | Ejecuta una pasada completa ya. Se **rechaza** —no se encola— si ya hay una corriendo.                                                                                                                                                                                                                                                           |
| `POST /api/monitor/restart`                     | Lo anterior por las malas: toca el config para despertar al monitor. Sigue existiendo, ya no se usa desde aquí.                                                                                                                                                                                                                                  |

Esta app no inventa campos: todo lo que muestra viene de esos registros. Lo
único derivado en el cliente es el precio numérico y la comuna/ciudad, portados
desde el `normalize.js` del propio dashboard del monitor a `src/lib/normalize.ts`.

### Publicaciones descartadas por los filtros

El monitor guarda **todo** lo que ve, incluido lo que sus propios filtros
rechazan: una palabra excluida, un vendedor vetado, una ubicación fuera de zona.
Eso está bien para su dashboard, que reporta sobre el mercado; pero esta app la
lee quien escribió esos filtros, y “excluir: juego, mando” significa _no me las
muestres_.

Así que el grupo va partido en dos. `listings` son las que pasaron —y **todos**
los números del grupo (mínimo, promedio, máximo, cuántas hay, cuántas bajaron)
se calculan solo con ésas—; `rejected` son las descartadas: se guardan, se
cuentan aparte y solo se muestran si las pides (`Mostrar N descartadas`, en el
grupo). Cuando aparecen, van marcadas y atenuadas.

Nada se oculta sin decirlo: la tarjeta del grupo lleva un chip con cuántas hay
detrás. Un grupo cuyas publicaciones fueron descartadas **todas** sigue
apareciendo, porque un filtro demasiado amplio tiene que verse y no vaciar la
pantalla en silencio.

### Grupos de resultados

El scraper no guarda ninguna relación entre publicaciones salvo el **ítem de
búsqueda** bajo el que aparecieron (`items[]` / `name`). Ese ítem es el grupo:
una tarjeta por producto configurado, con precio mínimo, promedio y cantidad de
publicaciones (`src/lib/groups.ts`). Como el ítem es el mismo en todas las
plataformas, las publicaciones de Facebook y de Mercado Libre caen en el mismo
grupo sin ningún trabajo extra; la tarjeta muestra cuántas puso cada una.

### Cambios de precio

El monitor guarda una serie de precios por publicación (`price_points`, que solo
crece cuando el precio cambia). La interfaz compara el último con el anterior y
muestra el movimiento en los dos sentidos: **verde** si bajó (`↓ Bajó $60.000`)
y **rojo** si subió (`↑ Subió $15.000`). El grupo cuenta cuántas hicieron cada
cosa y hay un orden para cada dirección. Nada de esto se calcula en el backend:
es una lectura de lo que ya se guardaba.

El color dice qué significa el cambio para quien compra, no solo que algo
cambió: antes el único badge que existía —el de bajada, la buena noticia— era
naranja rojizo.

### Sparkline

Cada tarjeta y cada detalle dibujan la serie de precios como una línea de unos
treinta píxeles. Sirve para ver la tendencia de un vistazo, no para reemplazar
un gráfico: sin ejes, sin leyenda, sin tooltip.

Está dibujado a mano (`src/components/Sparkline.tsx`) en vez de con una
librería de gráficos. Es una `polyline` y esta app no tiene dependencias de
runtime; traer varios cientos de kilobytes para eso no se paga. Si alguna vez
hace falta un gráfico de verdad —con ejes, zoom, hover— eso sí es trabajo para
una librería madura, y no una extensión de este archivo.

Los datos ya vienen: `price_points` viaja dentro de cada registro del feed, así
que cien tarjetas son cien bucles y ninguna petición extra. Con un solo precio
registrado no se dibuja una línea plana —eso afirmaría que el precio estuvo
estable— sino que se dice que hay un solo dato.

### Precio objetivo

Cada plataforma de una búsqueda puede tener su `target_price`: lo que esperas
pagar **ahí**. No filtra nada ni se le envía al marketplace. El grupo muestra la
distancia entre ese objetivo y la publicación válida más barata _de esa misma
plataforma_ —una ganga en Facebook no dice nada del objetivo de Mercado Libre—
y solo cuenta publicaciones que pasaron los filtros del monitor (`matched`).

### Exportar a CSV

Desde un grupo, `Exportar CSV` baja **todas** sus publicaciones, no las que
estén visibles: las filas las arma el backend leyendo el store
(`webui/listings_export.py`). Trae el precio actual, el anterior, la variación,
el mínimo histórico, plataforma, vendedor, ubicación, estado, nota de la IA,
fechas y URL. Con BOM UTF-8, que es lo que hace que Excel muestre `Ñuñoa` en vez
de `Ã‘uÃ±oa`.

### Edición de la configuración

No hay endpoints por campo: el archivo se lee entero, se reemplaza el bloque de
una sección usando el rango de líneas que informa el servidor, y se envía
completo con `base_mtime` para detectar ediciones concurrentes
(`src/lib/toml.ts`, `src/hooks/useConfig.ts`). Consecuencias:

- Todo lo que está fuera de la sección editada queda intacto, incluidas las
  máscaras `<REDACTED>` de usuario y contraseña, que el servidor restituye.
- Todo lo que es propio de una plataforma se escribe en su subtabla
  (`[item.'ps5'.mercadolibre]`): precio, ubicación, filtros, y `enabled = false`
  cuando esa búsqueda no corre ahí. Si no queda nada, la subtabla se elimina —
  ausente significa “corre aquí, sin filtros propios”.
- Los comentarios **dentro** de la sección que editas se pierden al reescribirla.
- Las claves que el formulario no conoce se conservan tal cual.
- El escaneo de secciones del monitor no asocia campos a encabezados con
  comillas (`[item.'playstation 5']` llega con `fields: {}`), así que en ese caso
  el cuerpo se parsea en el cliente (`src/lib/tomlParse.ts`).

## Chile: lo que funciona y lo que no

El backend **no** está limitado a EE.UU. y Canadá, pero sí tiene puntos ciegos:

- **Regiones**: ya no viene ninguna predefinida. El paquete traía trece
  (`usa`, `can`, `mex`, `bra`, `arg`, `aus`…) y **ninguna de Chile**, así que
  para el caso de uso de este proyecto el selector estaba lleno de lugares
  imposibles y vacío de los útiles. En su lugar, las regiones se guardan en
  **Ajustes → Regiones guardadas**: un conjunto de ciudades con el nombre que
  tú le pongas, definido una vez y elegido por nombre en cada búsqueda. La
  ciudad sigue siendo el id de Facebook (el que aparece en
  `facebook.com/marketplace/<id>/search`); la diferencia es que se escribe una
  sola vez. Se guardan como `[region.*]` en el mismo `config.toml`, que es lo
  que el monitor ya resolvía antes de buscar.
- **Moneda**: el enum `Currency` no incluye CLP. No pongas `currency = "CLP"`
  (falla la validación) ni precios del tipo `"100 USD"` para una búsqueda
  chilena: usa números planos, que se envían tal cual a Facebook.
- **Radio**: se manda como `radius=N` y lo interpreta Facebook en km o millas
  según el país de la cuenta. En Chile, km.
- **Idioma**: `language = "es_LA"` cae al diccionario `[translation.es]`, que sí
  existe.
- **Precios CLP**: `extract_price` ya contemplaba el formato "450 000" con
  espacio duro, pero `user.py::_is_discounted` limpiaba solo espacios normales,
  así que la detección de "bajó de precio" nunca funcionaba con precios
  chilenos. Corregido: ahora ambos usan `utils.price_value`.
- **Mercado Libre**: su API pública dejó de servir búsquedas anónimas en abril
  de 2025 (403), así que se lee el sitio con el mismo navegador del monitor —
  que debe correr **sin** `--headless`, porque a un Chromium headless le
  responde 403. No tiene filtro de ubicación: sus equivalentes son los de envío.
  Ver `docs/mercadolibre.md` en el backend.
- **Mercado Libre pide cuenta**: después de bastantes páginas deja de servir la
  publicación y sirve un “crea tu cuenta”. El monitor lo reconoce y deja de
  pedirle páginas por un rato (15 min, 30, 1 h, 2 h, 4 h según insista), y la
  barra de estado lo dice. No hay forma de apagar la plataforma por eso: se
  busca siempre, y lo que ayuda de verdad es darle una sesión.
- **Mercado Libre no siempre deja iniciar sesión dentro del navegador
  automatizado**: acepta el formulario y te devuelve a la portada sin sesión.
  Para eso está **Ajustes → Sesiones del navegador**: pegas las cookies de tu
  navegador normal (la línea `Cookie:` de devtools, el JSON de una extensión, o
  un `storageState` de Playwright) y el monitor las carga en su navegador. Las
  de otros sitios se descartan y desde la interfaz no se pueden volver a leer:
  solo muestra cuántas hay, de qué dominios y hasta cuándo valen.

## Cómo ejecutarla

1. Levanta el monitor con su interfaz web (escucha en `127.0.0.1:8467`):

   ```
   ai-marketplace-monitor --webui
   ```

2. Arranca el frontend:

   ```
   pnpm dev
   ```

Vite hace proxy de `/api` hacia el monitor (ver `vite.config.ts`), lo que evita
CORS y mantiene la petición en loopback — que es donde el monitor no pide
contraseña ni token CSRF. Si corre en otra dirección:

```
VITE_MONITOR_API=http://192.168.1.50:8467 pnpm dev
```

Si el monitor no está corriendo, la app lo dice en pantalla en lugar de quedarse
cargando, y el indicador de estado muestra “Apagado”.

### En contenedores

Los dos servicios juntos, sin instalar nada más que Docker:

```
docker compose build
docker compose up
```

y la interfaz queda en <http://localhost:8080> — y, si configuras Tailscale
(más abajo), también en `https://marketplace.<tu-tailnet>.ts.net` desde
cualquier lugar.

`docker-compose.yml` construye ambas imágenes desde el código (`build:`, no
`image:`, porque todavía no están publicadas). El scraper sale de su propio
repositorio — la ruta relativa que hay en el archivo asume que está en
`../../Python/ai-marketplace-monitor`, y es lo único que hay que cambiar si esa
carpeta se mueve.

**Cómo se hablan las dos mitades**, que es la parte fácil de equivocar:

```text
el navegador  →  ui:8080 (publicado como localhost:8080)  →  monitor:8467
la ui         →  monitor:8467, por la red de Compose
```

El navegador **nunca** habla con el monitor directamente. La app pide `/api` y
`/ws` como rutas **relativas**, así que todo va a quien sirvió la página: nginx,
dentro del contenedor de la UI, que las reenvía. Eso mantiene cada petición en
el mismo origen, que es lo que evita CORS en lugar de configurarlo.

`monitor` es un nombre de host porque el DNS de Docker resuelve el nombre de un
servicio a su contenedor. **No es `localhost`:** dentro de un contenedor
`localhost` es _ese_ contenedor, y en el navegador es la máquina del usuario —
ninguno de los dos es el monitor.

El puerto del monitor **no se publica**: lo único que le habla es el contenedor
de la UI, por la red privada que crea Compose. Por eso el monitor puede correr
con `AIMM_WEBUI_OPEN=1` (sin contraseña): dentro de un contenedor tiene que
escuchar en `0.0.0.0` para ser alcanzable desde el contenedor de al lado, y esa
dirección es justamente lo que el monitor lee para decidir si pide contraseña.
Si publicas ese puerto, o levantas esto en una máquina que otros alcanzan, saca
esa variable y configura `FACEBOOK_USERNAME` / `FACEBOOK_PASSWORD`.

Las credenciales y las claves de API se pasan desde el entorno (o desde un
`.env` junto al compose), no escritas en el archivo. Lo que el monitor no puede
perder —config, publicaciones guardadas, caché de IA y los perfiles del
navegador que lo mantienen con sesión iniciada— vive en el volumen
`monitor-data`.

### Iniciar / pausar / detener

El scraper está siempre en **uno de tres estados**, y cada estado ofrece
solamente los movimientos que existen desde él:

```text
DETENIDO
  └── Iniciar → EJECUTANDO

EJECUTANDO
  ├── Pausar → PAUSADO
  └── Detener → DETENIDO

PAUSADO
  └── Reanudar → EJECUTANDO
```

- **Iniciar** — vuelve a ponerlo en marcha y busca ya, sin esperar al
  intervalo. Solo desde **DETENIDO**.
- **Pausar** — no empieza ninguna búsqueda nueva; la que está corriendo termina
  y se notifica como siempre. **Naranja**, no rojo: es reversible y no tira
  nada a la basura.
- **Detener** — además corta la búsqueda en curso y cierra los navegadores.
  Rojo, porque se pierde el trabajo a medio hacer.
- **Reanudar** — suelta la pausa y vuelve a la programación normal, sin buscar
  ahora mismo. Solo desde **PAUSADO**.

Lo importante es que **“Pausar” y “Detener” no se deshacen igual**: de una
pausa se vuelve reanudando, de un corte se vuelve iniciando. Antes los dos
dejaban en pantalla el mismo par de botones —“Iniciar” _y_ “Reanudar”—, que es
la interfaz dando dos respuestas a una pregunta que tiene una, sin decir cuál
de los dos cortes había ocurrido.

El estado lo **informa el monitor** (`run_state` en `/api/status`), no se deduce
aquí de si hay o no una búsqueda corriendo: son dos preguntas distintas, y
responder la primera con la segunda era exactamente el error.

Detener **se pide, no se ejecuta**: los objetos de Playwright
pertenecen al hilo que los creó, así que el servidor web no puede cerrar una
página él mismo. Levanta una bandera y el bucle de scraping la lee en su
próximo punto seguro —entre dos publicaciones, nunca a mitad de un registro— y
ahí sí cierra pestañas, contexto y proceso del navegador. Suele tardar segundos;
mientras tanto la barra lo dice.

Los dos estados se guardan en disco: un monitor que se reiniciara a mitad de un
corte y volviera buscando arruinaría el sentido del botón.

“Detener” detiene el **scraping**, que es lo que uno quiere decir con eso, y no
el proceso: esta página la sirve el propio monitor, así que un apagado de
verdad se llevaría la página por delante sin forma de reencenderla desde el
navegador.

### Advertencia de sesión al iniciar

Al pulsar **Iniciar**, antes de arrancar, se comprueba si las plataformas en
las que va a buscar tienen alguna forma de estar autenticadas: una sesión
importada, o —solo Facebook— usuario y contraseña en la configuración. Si a
alguna le falta, aparece un aviso que la nombra.

Es un **aviso, no un bloqueo**: el botón principal del diálogo es “Iniciar de
todas formas” y la ejecución sigue exactamente como se pidió. Aparece **cada
vez**, no solo la primera, porque el estado que describe cambia entre una
ejecución y la siguiente, y una advertencia que sale una sola vez es una que
nadie ve el día que importa.

Lo que dice, y por qué vale la pena decirlo: ninguna de las dos plataformas
rechaza de plano a un visitante anónimo, así que sin sesión la búsqueda corre
igual y **vuelve con menos de lo que debería** sin que nada lo indique.
Facebook le esconde partes de la publicación a quien no conoce, Mercado Libre
empieza a pedir cuenta después de unas cuantas páginas, y las dos detectan que
el navegador es automatizado —motivo por el cual iniciar sesión _desde_ ese
navegador suele fallar—. Lo que sí funciona es traer las cookies del navegador
propio, en **Ajustes → Sesiones del navegador**.

### Plataformas en paralelo

Por defecto el monitor recorre **una sola cola** de búsquedas. Esa cola ahora
**alterna entre plataformas** (Facebook, Mercado Libre, Facebook…) en vez de
agotar una y después empezar la otra. No es cosmético: construída por
plataforma y recorrida en ese orden, la segunda no se tocaba hasta terminar
entera la primera —y una pasada de Facebook sobre un puñado de productos es
casi una hora—, así que con un detener o un reinicio de por medio (que mandan
la pasada de vuelta al principio de la cola) la última plataforma quedaba
programada, se reportaba como configurada, y **no corría nunca**.

Además, en **Ajustes → Configuración general del scraper** hay un interruptor,
apagado por defecto:
**cada plataforma con su propio navegador, al mismo tiempo**. Encendido, cada
plataforma recibe un hilo y un navegador propios y avanzan a la vez; un error o
el fin de una no toca a la otra, y si una no puede abrir su navegador se busca
igual, por turnos, en vez de saltarla. Apagado por defecto porque es un
Chromium por plataforma: el doble de memoria y más tráfico desde la misma
cuenta.

**Por qué un navegador y no una pestaña**: la API síncrona de Playwright está
atada al hilo que la creó —tocar una página desde otro hilo no compite, falla—
y un perfil de Chromium lo toma en exclusiva el proceso que lo abre. Así que un
segundo flujo de trabajo no puede pedir prestado el navegador del primero:
necesita el suyo, con su perfil (`browser-profile-<plataforma>`), sembrado desde
las mismas sesiones guardadas para que abra ya con la sesión iniciada. Facebook,
que va primero, se queda con el navegador y el perfil de siempre.

### Revisión de publicaciones guardadas

En **Ajustes → Revisión de publicaciones guardadas** se configuran cuatro cosas:

- **Revisar mientras se buscan publicaciones nuevas** (apagado por defecto).
  Apagado, buscar y revisar se turnan el único navegador: mientras revisa, no
  busca. Encendido, la revisión tiene navegador e hilo propios y las dos cosas
  ocurren **de verdad al mismo tiempo**.
- **Publicaciones por revisión**: cuántas se vuelven a abrir cada vez (10, 50,
  100…).
- **Cuándo**: las mismas tres modalidades que la programación de búsquedas
  —intervalo fijo, intervalo aleatorio entre un mínimo y un máximo, y horarios
  fijos— y se pueden combinar: gana la que caiga antes.
- **Cada cuánto vale la pena volver a abrir una publicación**, que es una
  pregunta distinta: no _cuándo ocurre_ una revisión sino _a qué publicaciones
  les toca_.

La pestaña **Estado** muestra cuándo fue la última revisión, cuándo es la
próxima, si hay una corriendo ahora y qué programación la decide — todo
informado por el monitor, no deducido del archivo. El momento de la próxima se
sortea una vez, al terminar una ronda, y se guarda: un intervalo aleatorio
preguntado dos veces daría dos respuestas, y una “próxima revisión” que se
mueve cada vez que refrescas la página es peor que ninguna.

**Cómo no se pisan los dos flujos**, ahora que corren a la vez:

- la cola de revisión se arma por `last_seen` —cuándo se miró cada publicación
  por última vez, que escriben los dos flujos—, así que una publicación que la
  búsqueda acaba de traer no es “vieja” y no entra en la cola;
- la frescura se vuelve a comprobar **en el momento de leerla**, no solo al
  armar la cola: entre el momento de armarla y el turno de una publicación, el
  otro flujo pudo haberla leído;
- la que se está leyendo en ese instante queda **reservada**, y el segundo flujo
  la salta en vez de esperar: los dos harían la misma carga de página;
- una plataforma que rechazó a cualquiera de los dos queda en un enfriamiento
  que **ambos leen**, para que el segundo navegador no siga golpeando una puerta
  que el primero ya encontró cerrada.

De Facebook Marketplace, una publicación marcada **Vendido** o cuya página ya no
existe se elimina sola, con lápida, para que no vuelva. Un timeout, un error de
red, un bloqueo o un login de por medio no eliminan nada: se parecen mucho a una
publicación borrada y no prueban nada.

### Llegar a la interfaz desde cualquier lugar

**Lo primero, porque es lo que más se confunde: son dos lados distintos.**

|                                              | ¿Hay que instalar Tailscale?               |
| -------------------------------------------- | ------------------------------------------ |
| La máquina donde corre el scraper            | **No.** Va dentro de Docker, en el compose |
| El teléfono o el portátil desde el que miras | **Sí**, una vez por dispositivo            |

Que el scraper no necesite nada instalado es el motivo de que esto viva en el
compose: cambias de máquina, copias la carpeta, `docker compose up`, y el
contenedor vuelve a unirse solo. En los dispositivos desde los que _miras_ no
hay forma de evitarlo — Tailscale es una red privada, y para estar dentro de
una red hay que estar dentro.

A cambio, el día a día es: instalas la app una vez, entras con tu cuenta, y
desde ese momento abres la URL de abajo y ya está. Sin contraseñas y sin
configurar nada por dispositivo, porque el contenedor aparece como una máquina
más de tu propia cuenta.

(Si algún día quieres entrar desde un computador ajeno, sin instalar nada, eso
es **Funnel** — está al final de esta sección, y trae contraseña obligatoria.)

El compose trae un tercer contenedor, `tailscale`, que une el sistema a tu
tailnet y sirve la interfaz en:

```
https://<TS_HOSTNAME>.<tu-tailnet>.ts.net
```

Certificado HTTPS de verdad, sin abrir un puerto en el router, sin DNS
dinámico, y sin nada visible desde internet: solo tus dispositivos con
Tailscale llegan. Como vive en el compose y no en el sistema operativo, el día
que muevas todo a un servidor en casa se levanta igual, sin volver a
configurarlo.

**No es un punto único de fallo, y no comparte la red con nadie.** Es un
contenedor más en la red de Compose, y su `serve.json` apunta a `http://ui:8080`
— un nombre de servicio, no una dirección. Las dos mitades de eso son cicatriz.

_No_ es la interfaz la que comparte la red de Tailscale, que es como suelen
mostrarlo los ejemplos que circulan: cuando la credencial es inválida, el
contenedor mata su propio `tailscaled` y reinicia en bucle, y todo lo que
comparta _su_ red se queda sin conexión. Con ese orden, una clave mal pegada
dejaba la interfaz caída **incluso en localhost**.

Y tampoco al revés (`network_mode: service:ui`), que fue el arreglo de lo
anterior y estaba roto por su cuenta: eso no se engancha al _servicio_ `ui`,
se engancha al **contenedor** que el servicio tenga en ese momento, por su ID.
Watchtower recrea `ui` en cada actualización —la suya, y también la del monitor,
porque lo para por dependencia— y el contenedor nuevo tiene otro ID. Tailscale
se quedaba apuntando a un espacio de red que ya no existía (`LinkChange: all
links down`), sin red y sin recuperarse, y sin dar ningún error: no falló nada,
simplemente le quitaron la tarjeta. El resultado era que **cada actualización
automática mataba el acceso remoto**, se hubiera actualizado la imagen que se
hubiera actualizado.

Con el nombre de servicio, el DNS de Docker lo resuelve en cada conexión al
contenedor que responda por `ui` en ese instante, así que recrear la interfaz
—por watchtower, con `docker compose up -d ui`, o como sea— deja de ser un
evento. Y si Tailscale no puede conectarse, lo único que se pierde sigue siendo
el acceso remoto: `http://localhost:8080` funciona igual.

#### Lo que hay que hacer una vez

Todo lo demás es automático; esto no puede serlo, porque Tailscale no deja
unir una máquina sin autenticarla.

1. **Activa HTTPS en tu tailnet**, si no lo está.
   [Admin console → DNS](https://login.tailscale.com/admin/dns): activa
   **MagicDNS** y **HTTPS Certificates**. Sin esto no hay certificado y la URL
   no funciona.

2. **Declara el tag.** En
   [Admin console → Access controls](https://login.tailscale.com/admin/acls),
   añade `tag:aimm` a `tagOwners` con tu usuario como dueño:

   ```json
   "tagOwners": {
     "tag:aimm": ["autogroup:admin"]
   }
   ```

   El tag existe porque un OAuth client solo puede autenticar nodos
   etiquetados. También es lo que hace que el nodo sea tuyo-pero-no-personal:
   no caduca con tu sesión.

3. **Crea el OAuth client.** En
   [Admin console → Settings → OAuth clients](https://login.tailscale.com/admin/settings/oauth),
   uno nuevo con permiso de **escritura** sobre `auth_keys`, alcance
   `tag:aimm`. Copia el secreto que te muestra una sola vez (empieza por
   `tskey-client-`).

   Un OAuth client y no una auth key porque las auth keys caducan a los 90 días
   como mucho: un monitor que deja de ser accesible tres meses después de
   montarlo es peor que uno que nunca lo fue.

4. **Pégalo en `.env`**, copiando la plantilla:

   ```
   cp .env.example .env
   ```

   ```
   TS_AUTHKEY=tskey-client-xxxxxxxx?ephemeral=false&preauthorized=true
   TS_HOSTNAME=marketplace
   TS_TAG=tag:aimm
   ```

   `?ephemeral=false` importa: sin él el nodo se borra al apagarse y vuelve con
   otro nombre, así que la URL cambiaría cada vez que reinicies.

5. `docker compose up -d`, y ya.

   ```
   docker compose logs tailscale        # debería decir que se autenticó
   ```

`.env` está en `.gitignore`: ese secreto no debe acabar en el repositorio.

#### Qué queda accesible

- **La interfaz**, entera.
- **El navegador del scraper**, en `/vnc` — la vista en vivo del Chromium.
  Es lo que te deja resolver un CAPTCHA, escribir un código de verificación o
  terminar un login de Facebook desde el teléfono, estando lejos de la máquina.
  La interfaz enlaza a él desde **Estado → Navegador del scraper** (y también
  desde _Ajustes → Sesiones del navegador_) cuando el scraper corre con
  pantalla, o sea en contenedor.

  El enlace lleva `?path=ws/vnc` y eso no es decorativo: noVNC decide por su
  cuenta a dónde abre su websocket, y su ruta por omisión es `websockify`, que
  aquí no la sirve nadie — cae en el _fallback_ de la SPA, contesta
  `index.html`, y noVNC dice lo único que puede decir de eso: _failed to
  connect to server_. Host, puerto y `ws`/`wss` sí se dejan que los deduzca de
  la página, que es lo que hace que el mismo enlace funcione en
  `localhost:8080` y en `https://<nodo>.ts.net`. Está en `src/lib/novnc.ts`,
  con su test.

La API del monitor **no** se publica: la interfaz ya la proxya, y su puerto
sigue sin salir de la red privada del compose.

#### Sin contraseña, y por qué está bien

La interfaz sigue abierta (`AIMM_WEBUI_OPEN=1`) porque la red _es_ la barrera:
para llegar a esa URL hay que estar en tu tailnet, que es una lista de
dispositivos que tú autorizaste uno a uno.

Eso deja de ser cierto si activas **Funnel**, que publica la misma URL en
internet abierto. El bloque `configs:` del final de `docker-compose.yml` —donde
vive la configuración del `serve`— deja `AllowFunnel` vacío, o sea que no lo
activa. Si algún día lo
haces, quítale `AIMM_WEBUI_OPEN` al monitor y configúrale usuario y contraseña
primero: quien llegue a esa página puede editar tu configuración, ver tus
publicaciones y leer tus credenciales enmascaradas.

## Estado del scraper

La pestaña **Estado** responde a una pregunta que ninguna otra pantalla puede
responder honestamente: _¿qué está haciendo el scraper en este momento, y con
qué configuración?_

La distinción que sostiene toda la pantalla:

|                            | Qué es                                                                                                                                                                                                                                                                                                    | Quién la sabe                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| **Archivo guardado**       | El `config.toml` en disco: lo último que guardaste, con sus comentarios. Es la **entrada**.                                                                                                                                                                                                               | Esta app puede leerlo cuando quiera. |
| **Configuración efectiva** | Lo que el hilo del scraper hizo con ese archivo: valores por defecto aplicados, lo que cada búsqueda hereda de su plataforma incorporado, una entrada por par (producto, plataforma). Es una estructura de datos, no un archivo — por eso se muestra como JSON: no hay ningún `.toml` al que corresponda. | Solo el monitor.                     |
| Estado **runtime**         | Qué está pasando: la fase, la búsqueda en curso, cuándo corrió cada una y cuándo vuelve.                                                                                                                                                                                                                  | Solo el monitor.                     |

Guardar un cambio y que el scraper lo use son dos eventos distintos. Entre uno y
otro pasa un rato —la ejecución que ya empezó termina con la configuración con
la que empezó— y durante ese rato una interfaz que dedujera el estado del
archivo estaría mintiendo. Por eso **nada** de esta pantalla se deduce: todo lo
informa el propio monitor a través de `/api/scraper/state`.

### Cómo se compara

Con hashes de los archivos de configuración, no con marcas de tiempo del
navegador (que solo probarían que _esta app_ guardó algo):

```text
guardada:  e45c5fd6da67…      cargada por el scraper:  7851477efbe6…
                     ⚠ El scraper todavía no ha aplicado los últimos cambios.
```

Cuando coinciden, y solo entonces, se muestra el visto bueno. El aviso aparece
también en la barra del monitor de **Búsquedas** y como un punto ámbar en la
pestaña **Estado**, porque es la clase de cosa que conviene ver estés donde
estés. Vale para todo: crear, modificar o eliminar búsquedas, cambiar filtros,
precios, programación o ajustes de plataforma.

### Cuándo se aplica lo que guardas

En cuanto se puede hacerlo con seguridad, sin reiniciar nada. El monitor mira el
archivo desde los mismos puntos en los que ya se detiene a preguntarse si lo
cancelaron —entre publicación y publicación, entre frases de búsqueda, antes de
navegar— y lo que hace después depende de **a quién afecta el cambio**:

| Guardaste…                                                                                                           | Qué hace el scraper                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Eliminaste, desactivaste o modificaste **la búsqueda que está corriendo** (o cambiaste los ajustes de su plataforma) | La corta ahí mismo y **pasa a la siguiente**. Terminarla sería gastar una carga de página y una ronda de IA en resultados juzgados con filtros que ya reemplazaste. El navegador queda abierto: no pasó nada malo. |
| Agregaste o modificaste **otra** búsqueda                                                                            | La que está corriendo termina intacta y el cambio entra apenas termina. Las búsquedas que agregaste o modificaste se ejecutan enseguida; las que no tocaste conservan su lugar en la programación.                 |
| Cambiaste la frecuencia, un token, un servicio de IA                                                                 | Igual: la búsqueda en curso no se toca, y la nueva configuración entra al terminar.                                                                                                                                |
| El archivo quedó a medio guardar o con un error de sintaxis                                                          | No se adopta. El scraper sigue con la que ya tenía y lo avisa una vez, no en cada punto de control.                                                                                                                |

Cuando el cambio entra, aparece un mensaje —en la pantalla en la que estés—
diciendo qué se aplicó y que **ya se está usando**:

```text
Configuración aplicada: se eliminó la búsqueda “bici”. El scraper ya la está
usando. Se detuvo la búsqueda de “bici” que estaba en curso (la eliminaste) y se
pasa a la siguiente.
```

Que dos hashes coincidan prueba que _algún_ cambio entró; este mensaje dice
**cuál**, y qué costó. Sale de `config_sync.applied` (en `/api/status`) y de
`config.applied` (en `/api/scraper/state`), que el monitor escribe cuando
efectivamente toma la configuración nueva — nunca cuando esta app guarda.

Una búsqueda cortada así figura como `se detuvo porque cambiaste esa búsqueda`,
no como un fallo: es el monitor haciendo lo que le pediste.

### Qué más muestra

- **Versión en ejecución** — el tag de git de cada imagen, la de la interfaz y
  la del backend. Ver [Qué versión está corriendo](#qué-versión-está-corriendo).
- **Estado general** — la fase (`Esperando configuración`, `Ejecutando`,
  `Actualizando publicaciones`, `Pausado`, `Error`…), desde cuándo está en ella,
  la última ejecución y cuántas búsquedas activas hay. Cero es una respuesta
  normal, no un error.
- **Búsquedas que el scraper está usando** — las que el proceso tiene
  _cargadas_, por producto y plataforma, con la consulta, el precio, la última
  ejecución (y cuántas encontró) y la próxima. Una búsqueda eliminada mientras
  corría sigue apareciendo, marcada, hasta que termine: esconderla afirmaría que
  el scraper dejó de hacer algo que sigue haciendo.
- **Actualización de publicaciones existentes** — si está activa, en qué
  plataformas, cuántas quedan pendientes, cuál está revisando ahora mismo y qué
  hizo la última tanda.
- **Errores recientes** — las últimas líneas de nivel ERROR, tomadas del mismo
  búfer de log que la consola.
- **Registro del scraper** — las mismas líneas que el monitor escribe en su
  terminal, en vivo por WebSocket, con filtro por nivel y autoscroll que se
  suelta si subes a leer algo. Se guardan las últimas 600 en la pestaña.
- **Configuración** — el archivo guardado (TOML) o la configuración que usa el
  scraper (ya resuelta), con resaltado y botón de copiar. Solo lectura: editar
  se hace en Búsquedas y Ajustes, que escriben claves concretas y validan contra
  el cargador real del monitor.

### Qué versión está corriendo

Estado → **Versión en ejecución** muestra dos números, y los dos son **el tag de
git** con el que se construyó cada imagen:

```text
Interfaz          1.0.2      tag de git de la imagen
Backend (monitor) 1.0.2      tag de git de la imagen
```

Es el número que hay que mirar después de publicar una versión: se empuja un tag
`v1.0.3`, GitHub Actions construye y publica las imágenes, watchtower las baja y
reinicia los contenedores, y aquí aparece `1.0.3`. Si sigue apareciendo el
anterior, la actualización no llegó.

Ninguna de las dos mitades lo deduce: una imagen no tiene un checkout de git al
que preguntarle, así que el tag se congela en el momento de construirla y cada
mitad lo lee de donde quedó.

- **Interfaz** — `VITE_APP_VERSION`, incrustado en el bundle por Vite
  (`Dockerfile` ← `.github/workflows/docker.yml`). También sale por la consola
  del navegador al cargar la página, como `[VERSION] Interfaz 1.0.2 — …`.
- **Backend** — `AIMM_VERSION`, la misma variable en la imagen del monitor. Se
  informa en `/api/status` y el monitor la escribe en su registro al arrancar,
  así que se ve en la consola de logs de esta misma pantalla:
  `[VERSION] Backend (monitor) 1.0.2 — tag de git de la imagen · paquete 0.10.2`.

Los dos números que ese renglón trae no son el mismo dato, y la diferencia es la
razón de que la pantalla diga de dónde viene cada uno. **El tag es la versión
publicada**; el «paquete» es lo que dice el `pyproject.toml` del monitor, que en
este fork sigue el numerado de upstream (`0.10.x`) mientras sus propias
_releases_ se etiquetan `v1.x`. Antes solo se mostraba el segundo, y por eso un
contenedor recién actualizado seguía informando `0.10.2`.

Cuando no hay tag —`pnpm dev`, o un `docker build` sin `--build-arg`— se dice
así, en lugar de inventar uno: la interfaz muestra `dev` («compilación local») y
el backend muestra el número del paquete, marcado como que no es el tag.

### Cómo se actualiza

Sin recargar la página y sin polling agresivo. El WebSocket de logs ya existe y
lleva una línea por cada cosa que el monitor hace, así que cada línea que llega
dispara una relectura del estado (limitada a una cada segundo y medio). Debajo
hay un temporizador como piso: 4 s mientras algo ocurre, 12 s cuando no.

## Estructura

```
src/
  api/         clientes y tipos (/api/listings, /api/config, /api/monitor,
               /api/scraper/state y el WebSocket de logs en scraper.ts)
  lib/         normalización de precios y ubicación, agrupación, formato,
               lectura y escritura de TOML, y el modelo de la configuración:
                 configModel.ts   el archivo → lo que ven las pantallas, y el
                                  texto de cada cambio (funciones puras)
                 searchConfig.ts  lo global de una búsqueda
                 platforms.ts     lo que entiende cada plataforma
                 schedule.ts      la programación del sistema
                 users.ts         los destinatarios de las notificaciones
                 aiServices.ts    los servicios de IA
                 targets.ts       el precio objetivo frente al mercado
                 updates.ts       cómo se revisan las publicaciones guardadas
                 alerts.ts        cuándo sale el aviso y cuánta descripción
                                  lleva (ojo: `notifications` en el modelo son
                                  las secciones [notification.*], o sea *quién*
                                  recibe; `alerts` es *cómo* llega)
                 scraperState.ts  lecturas puras del estado que informa el
                                  scraper (búfer de log, agrupación, frases)
  hooks/       listings en memoria, configuración, estado del monitor, estado
               detallado del scraper, log en vivo, routing
  components/  tarjetas, vistas, detalle, formularios, estados y diálogos
docker/
  nginx.conf.template   el proxy de producción: sirve la SPA y reenvía /api y
                        /ws al monitor
Dockerfile              build multi-stage: Node compila, nginx sirve
docker-compose.yml      los dos servicios, su red y el volumen del monitor
```

Todo lo que reescribe el archivo vive en `src/lib/configModel.ts` y es puro:
entra el archivo que sirvió el servidor y sale el texto a guardar. `useConfig`
solo hace la petición, guarda el estado y traduce los errores.

## Comandos

- `pnpm dev` — servidor de desarrollo con proxy al monitor.
- `pnpm build` — chequeo de tipos + build de producción.
- `pnpm lint` — ESLint.
- `pnpm test` — Vitest sobre la lógica pura (`src/lib/*.test.ts`): de dónde sale
  un cambio de precio, cómo se mide el precio objetivo, y qué texto queda en el
  config.toml al guardar.
- `docker compose build` / `docker compose up` — el sistema entero en
  contenedores (ver _Cómo ejecutarla → En contenedores_).

## Notas

- Las URLs de imagen de Facebook están firmadas y **expiran**: toda imagen se
  renderiza dentro de un marco de proporción fija con placeholder
  (`src/components/SafeImage.tsx`).
- Los precios llegan como texto (`"450 000"`, `"180 000 | $200 000"`) y se
  parsean en el cliente; cuando el marketplace no imprimió símbolo de moneda, no
  se inventa ninguno.
