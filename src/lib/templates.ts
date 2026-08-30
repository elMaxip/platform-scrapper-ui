// El texto del aviso, escrito por quien lo recibe.
//
// `lib/messages.py` del monitor decide qué dice una notificación: título,
// precio, movimiento, datos, enlace, en ese orden, porque ese es el orden en
// que se leen. Es un buen valor por defecto y sigue siendo el valor por
// defecto. No es, sin embargo, una opinión que los demás tengan que compartir:
// quien mira márgenes de reventa quiere los números y nada más, y quien busca
// un regalo quiere la foto y la descripción.
//
// Este módulo es el espejo cliente de `templates.py`: conoce las variables,
// valida lo escrito y sabe previsualizarlo. No manda nada — el render de verdad
// ocurre en el monitor, que es quien tiene la publicación. Está duplicado a
// propósito, igual que `pricePatterns.ts`: el servidor rechaza una plantilla
// inválida con su propio mensaje, pero eso llega recién al guardar, y un editor
// que no sabe si `{titel}` existe es un editor que deja publicar un aviso sin
// título durante semanas.
//
// **Si cambian las variables del backend, cambian también acá.**

/** Una variable y qué guarda. El orden es el de un mensaje, no alfabético. */
export interface TemplateVariable {
  name: string
  description: string
}

/**
 * Todo lo que una plantilla puede usar. Refleja `VARIABLES` en `templates.py`.
 *
 * El orden importa: quien lee la lista de arriba a abajo está leyendo la forma
 * de una notificación.
 */
export const TEMPLATE_VARIABLES: TemplateVariable[] = [
  {
    name: 'notification_type',
    description: 'Por qué llega el aviso: “nueva”, “más barata”, “la más barata”…',
  },
  { name: 'title', description: 'El título tal como lo escribió quien publica' },
  { name: 'price', description: 'El precio actual, tal como lo imprimió el marketplace' },
  { name: 'new_price', description: 'Lo mismo que {price}, para plantillas de baja de precio' },
  { name: 'old_price', description: 'El precio anterior, cuando se sabe cuál era' },
  { name: 'discount', description: 'Cuánto bajó, con el mismo símbolo que el precio' },
  { name: 'discount_percent', description: 'Cuánto bajó, en porcentaje' },
  { name: 'location', description: 'La ubicación que muestra la publicación' },
  { name: 'condition', description: 'Estado del producto, si la plataforma lo dice' },
  {
    name: 'stock',
    description: 'Cuántas unidades dice la tienda que quedan, cuando lo publica',
  },
  {
    name: 'availability',
    description: '“in_stock” o “out_of_stock”, cuando la plataforma lo dice',
  },
  { name: 'marketplace', description: 'La plataforma: “Facebook Marketplace”, “Mercado Libre”…' },
  {
    name: 'item',
    description:
      'El nombre de la búsqueda que la encontró; en un seguimiento, el grupo al que pertenece, o su propio nombre si no está en ninguno',
  },
  { name: 'seller', description: 'Quien vende, si la plataforma lo muestra' },
  { name: 'rating', description: 'El puntaje de la IA, de 1 a 5' },
  { name: 'verdict', description: 'El veredicto de la IA en una palabra' },
  { name: 'comment', description: 'El comentario de la IA' },
  { name: 'description', description: 'La descripción del vendedor, recortada según los ajustes' },
  { name: 'url', description: 'La dirección de la publicación' },
  { name: 'link', description: 'Un enlace con texto (“Ver publicación”), o la dirección' },
  { name: 'image', description: 'La dirección de la imagen' },
]

const KNOWN = new Set(TEMPLATE_VARIABLES.map((variable) => variable.name))

/**
 * Los tipos de aviso que pueden tener texto propio.
 *
 * `key` es la clave TOML, y refleja `TEMPLATE_KEYS` en `templates.py`. El
 * primero es el comodín: se usa para cualquier tipo que no tenga el suyo, que
 * es lo que permite escribir una sola plantilla y después cambiarle las
 * palabras a un solo caso.
 */
export interface TemplateKind {
  key: string
  label: string
  hint: string
}

export const TEMPLATE_KINDS: TemplateKind[] = [
  {
    key: 'template',
    label: 'Para todos los avisos',
    hint: 'Se usa cuando el tipo de aviso no tiene un texto propio más abajo.',
  },
  {
    key: 'template_new',
    label: 'Nueva publicación',
    hint: 'Algo que no existía antes en la caché.',
  },
  {
    key: 'template_price_drop',
    label: 'Bajó de precio',
    hint: 'Una publicación ya conocida, ahora más barata que la última vez que te avisamos.',
  },
  {
    key: 'template_top',
    label: 'Nuevo top 1',
    hint: 'La publicación válida más barata de una búsqueda, cuando ese número baja.',
  },
  {
    key: 'template_updated',
    label: 'La editaron',
    hint: 'Quien publica cambió el título, la descripción o algún dato.',
  },
  {
    key: 'template_reminder',
    label: 'Recordatorio',
    hint: 'Volvió a dar la vuelta el intervalo de “recordarme”, si lo configuraste.',
  },
  {
    key: 'template_low_stock',
    label: 'Stock bajo',
    hint: 'A un seguimiento le quedan tantas unidades o menos de las que pediste.',
  },
]

export const TEMPLATE_KEYS = TEMPLATE_KINDS.map((kind) => kind.key)

/** `{nombre}` — letras, dígitos y guiones bajos. */
const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g

/** Cada variable que usa la plantilla, en orden, con repeticiones. */
export function placeholders(template: string): string[] {
  return [...(template ?? '').matchAll(PLACEHOLDER)].map((match) => match[1])
}

/**
 * Las que no existen, sin repetir, en orden de aparición.
 *
 * Sin repetir porque una plantilla que usa `{titel}` tres veces tiene **un**
 * error, y decírselo tres veces es decírselo una vez, mal.
 */
export function unknownPlaceholders(template: string): string[] {
  const bad: string[] = []
  for (const name of placeholders(template)) {
    if (!KNOWN.has(name) && !bad.includes(name)) bad.push(name)
  }
  return bad
}

/**
 * Qué tiene de malo una plantilla, o null.
 *
 * Vacía no es un error: es como un canal dice “usa el mensaje de siempre”, y
 * eso tiene que seguir siendo expresable o una plantilla no se podría deshacer
 * una vez escrita.
 */
export function validateTemplate(template: string): string | null {
  const bad = unknownPlaceholders(template)
  if (!bad.length) return null
  const names = bad.map((name) => `{${name}}`).join(', ')
  return bad.length === 1
    ? `${names} no es una variable.`
    : `${names} no son variables.`
}

/** Los problemas de todas las plantillas de un usuario, con el tipo al que pertenecen. */
export function validateTemplates(templates: Record<string, string>): string | null {
  for (const kind of TEMPLATE_KINDS) {
    const problem = validateTemplate(templates[kind.key] ?? '')
    if (problem) return `${kind.label}: ${problem}`
  }
  return null
}

/**
 * Una publicación verosímil, para ver cómo queda la plantilla.
 *
 * Números chilenos sin símbolo, porque eso es lo que imprime Facebook acá y es
 * justamente el caso que una vista previa hecha con dólares esconde.
 */
export const SAMPLE: Record<string, string> = {
  notification_type: 'más barata',
  title: 'PlayStation 5 Slim con dos controles',
  price: '359.990',
  new_price: '359.990',
  old_price: '399.990',
  discount: '40.000',
  discount_percent: '-10%',
  location: 'Ñuñoa, Región Metropolitana',
  condition: 'Usado - Como nuevo',
  stock: '2',
  availability: 'in_stock',
  marketplace: 'Facebook Marketplace',
  item: 'ps5',
  seller: 'Camila',
  rating: '4',
  verdict: 'Good match',
  comment: 'Precio bajo el promedio del mercado.',
  description: 'Vendo PS5 poco uso, con caja y boleta.',
  url: 'https://www.facebook.com/marketplace/item/123456789',
  link: 'Ver publicación',
  image: 'https://example.com/ps5.jpg',
}

/** Separadores que una plantilla pone *entre* dos datos. Sin “/”: rompería {url}. */
const SEPARATORS = ' ·-–—:,|'

function trimSeparators(line: string): string {
  let text = line.replace(/[ \t]{2,}/g, ' ').trim()
  while (text && SEPARATORS.includes(text[0])) text = text.slice(1)
  while (text && SEPARATORS.includes(text[text.length - 1])) text = text.slice(0, -1)
  return text.trim()
}

/**
 * La plantilla rellenada, con las mismas reglas que aplica el monitor.
 *
 * La regla que importa es la de la línea: una línea cuyas variables salieron
 * todas vacías se elimina entera, porque “Ubicación: ” sin nada después es peor
 * que no tener la línea — y la mitad de lo que imprime un marketplace falta la
 * mitad de las veces. Una línea sin variables siempre se conserva: es un
 * separador o un encabezado, y quien lo escribió lo escribió a propósito.
 *
 * Es una reimplementación de `templates.render`, no una llamada al servidor: la
 * vista previa tiene que responder mientras se escribe.
 */
export function renderTemplate(
  template: string,
  values: Record<string, string> = SAMPLE,
): string {
  const lines: string[] = []

  for (const line of (template ?? '').split('\n')) {
    const names = placeholders(line)
    if (!names.length) {
      lines.push(line)
      continue
    }
    // “Todas vacías” y no “alguna”: en “{price} · {location}” el precio sigue
    // valiendo la pena aunque no haya ubicación.
    if (names.every((name) => !(values[name] ?? '').trim())) continue
    lines.push(trimSeparators(line.replace(PLACEHOLDER, (_match, name) => values[name] ?? '')))
  }

  // Las líneas en blanco que escribió el usuario se conservan entre bloques,
  // pero no las que dejó atrás una línea eliminada: tres datos ausentes
  // seguidos no deberían abrir un hoyo en medio del mensaje.
  const tidied: string[] = []
  for (const line of lines) {
    if (!line.trim() && (!tidied.length || !tidied[tidied.length - 1].trim())) continue
    tidied.push(line)
  }
  while (tidied.length && !tidied[tidied.length - 1].trim()) tidied.pop()

  return tidied.join('\n')
}

/** Un punto de partida para quien abre el editor con el campo vacío. */
export const STARTER_TEMPLATE = `🔔 {notification_type}

{title}
💰 {price}
📉 {discount} ({discount_percent})
📍 {location}
🛒 {marketplace}

{url}`
