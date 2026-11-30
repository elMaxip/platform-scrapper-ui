// What the demo's markets sell.
//
// Invented listings, written to look like the real ones: the titles people
// actually type into Facebook ("Play 5 slim poco uso"), Mercado Libre's
// catalogue names, store SKUs that never change their title. Nothing here comes
// from a real scrape — a portfolio page is public, and the sellers in a real
// corpus did not agree to be in one.

import type { Random } from './random'

export interface PlatformMarket {
  /** Listings in the starting corpus. */
  count: number
  /** Price range, CLP. */
  min: number
  max: number
  titles: string[]
  conditions: string[]
  sellers: string[]
  locations: string[]
}

export interface Product {
  item: string
  /** The picture on the placeholder photo. */
  glyph: string
  hue: number
  markets: Record<string, PlatformMarket>
  /** Listings the monitor's own filters turn away: antikeywords, junk prices. */
  rejected: { title: string; price: number }[]
  details: string[]
}

const PEOPLE = [
  'Camila R.', 'Tomás V.', 'Javiera M.', 'Benjamín S.', 'Fernanda P.', 'Matías C.',
  'Constanza A.', 'Diego L.', 'Valentina H.', 'Ignacio F.', 'Catalina B.', 'Felipe G.',
  'Antonia N.', 'Joaquín D.', 'Isidora E.', 'Martín O.',
]
const SHOPS = ['GamerZone CL', 'TecnoMundo SpA', 'Importadora Andes', 'MegaStore Chile', 'Electro Pacífico']
const GRAN_VALPARAISO = [
  'Viña del Mar, VS', 'Valparaíso, VS', 'Quilpué, VS', 'Villa Alemana, VS', 'Concón, VS',
]
const SANTIAGO = ['Providencia, RM', 'Ñuñoa, RM', 'Las Condes, RM', 'La Florida, RM', 'Maipú, RM', 'Santiago, RM']
const USED = ['Usado - Como nuevo', 'Usado - Buen estado', 'Usado - Buen estado', 'Usado - Aceptable']

export const CATALOG: Product[] = [
  {
    item: 'ps5',
    glyph: '🎮',
    hue: 230,
    markets: {
      facebook: {
        count: 22,
        min: 290000,
        max: 520000,
        titles: [
          'PS5 Slim 1TB + 2 controles', 'Playstation 5 con lector de disco', 'PS5 digital impecable',
          'Vendo PS5 fat 825GB con caja', 'PS5 Slim + EA FC 25', 'Play 5 slim poco uso',
          'PS5 edición disco + 3 juegos', 'PlayStation 5 con dos DualSense', 'Consola PS5 estándar con boleta',
          'Ps5 slim 1 tera', 'PS5 + Spider-Man 2', 'Play 5 digital con base vertical',
        ],
        conditions: USED,
        sellers: PEOPLE,
        locations: GRAN_VALPARAISO,
      },
      mercadolibre: {
        count: 14,
        min: 449990,
        max: 699990,
        titles: [
          'Consola PlayStation 5 Slim Digital 1TB', 'Sony PlayStation 5 Slim Edición Estándar 1TB Blanco',
          'PS5 Slim con lector + Astro Bot', 'Consola PS5 Slim Bundle Gran Turismo 7',
          'PlayStation 5 Slim 1TB + 2 DualSense',
        ],
        conditions: ['Nuevo', 'Nuevo', 'Usado'],
        sellers: SHOPS,
        locations: [''],
      },
    },
    rejected: [
      { title: 'Caja vacía PS5 slim', price: 15000 },
      { title: 'Control DualSense blanco', price: 45000 },
      { title: 'Busco PS5 mala para repuesto', price: 999999 },
    ],
    details: [
      'Funciona perfecto, nunca abierta.', 'Incluye cables originales y caja.',
      'Se entrega con dos controles y cargador doble.', 'Poco uso, la vendo porque no tengo tiempo.',
      'Sin rayas, se puede probar en el lugar.', 'Boleta y garantía vigente.',
      'Entrego en metro o a domicilio dentro de la comuna.',
    ],
  },
  {
    item: 'nintendo switch',
    glyph: '🕹️',
    hue: 355,
    markets: {
      facebook: {
        count: 18,
        min: 150000,
        max: 320000,
        titles: [
          'Nintendo Switch OLED blanca', 'Switch V2 + Mario Kart 8', 'Nintendo Switch Lite turquesa',
          'Switch con joycons neón y dock', 'Nintendo Switch OLED + Zelda TOTK', 'Switch Lite gris con funda',
          'Nintendo Switch V2 batería extendida', 'Switch OLED edición Mario roja',
        ],
        conditions: USED,
        sellers: PEOPLE,
        locations: GRAN_VALPARAISO,
      },
      mercadolibre: {
        count: 12,
        min: 269990,
        max: 429990,
        titles: [
          'Consola Nintendo Switch OLED 64GB Blanca', 'Nintendo Switch Neon 32GB Estándar',
          'Nintendo Switch Lite Coral', 'Nintendo Switch OLED + Mario Kart 8 Deluxe',
        ],
        conditions: ['Nuevo', 'Nuevo', 'Usado'],
        sellers: SHOPS,
        locations: [''],
      },
    },
    rejected: [
      { title: 'Funda protectora Switch OLED', price: 9990 },
      { title: 'Joy-Con izquierdo con drift', price: 12000 },
    ],
    details: [
      'Pantalla sin rayas, siempre con mica.', 'Joycons sin drift.', 'Incluye dock y cargador original.',
      'Se va con dos juegos físicos.', 'Usada solo en modo portátil.',
    ],
  },
  {
    item: 'iphone 13',
    glyph: '📱',
    hue: 200,
    markets: {
      facebook: {
        count: 16,
        min: 230000,
        max: 450000,
        titles: [
          'iPhone 13 128GB azul', 'iPhone 13 batería 89%', 'iPhone 13 256GB medianoche',
          'iPhone 13 liberado impecable', 'iPhone 13 rosado con caja', 'iPhone 13 128 GB blanco estelar',
        ],
        conditions: USED,
        sellers: PEOPLE,
        locations: GRAN_VALPARAISO,
      },
      mercadolibre: {
        count: 10,
        min: 399990,
        max: 549990,
        titles: [
          'Apple iPhone 13 (128 GB) - Medianoche', 'Apple iPhone 13 (256 GB) - Azul',
          'iPhone 13 128GB Reacondicionado Grado A',
        ],
        conditions: ['Nuevo', 'Reacondicionado', 'Usado'],
        sellers: SHOPS,
        locations: [''],
      },
    },
    rejected: [
      { title: 'Carcasa iPhone 13 MagSafe', price: 8990 },
      { title: 'iPhone 13 pantalla rota para repuesto', price: 60000 },
    ],
    details: [
      'Batería en buen estado, sin cambios de pantalla.', 'Liberado para cualquier compañía.',
      'Se entrega con cargador y carcasa.', 'Face ID funcionando.', 'Nunca reparado.',
    ],
  },
  {
    item: 'bicicleta de ruta',
    glyph: '🚲',
    hue: 140,
    markets: {
      facebook: {
        count: 14,
        min: 250000,
        max: 1150000,
        titles: [
          'Bicicleta ruta Trek Domane AL2 talla 54', 'Specialized Allez Sport talla 56',
          'Oxford Vento aluminio talla M', 'Giant Contend 3 talla M', 'Bianchi Via Nirone 7 talla 55',
          'Cannondale CAAD Optimo talla 54', 'Bicicleta de ruta Scott Speedster 20',
        ],
        conditions: USED,
        sellers: PEOPLE,
        locations: SANTIAGO,
      },
    },
    rejected: [{ title: 'Par de ruedas ruta 700c', price: 120000 }],
    details: [
      'Grupo Shimano Claris, cambios afinados.', 'Neumáticos nuevos.', 'Mantención hecha el mes pasado.',
      'Ideal para empezar en ruta.', 'Se entrega con pedales y luces.',
    ],
  },
  {
    item: 'smart tv 55',
    glyph: '📺',
    hue: 270,
    markets: {
      lider: {
        count: 12,
        min: 269990,
        max: 599990,
        titles: [
          'Smart TV Samsung 55" Crystal UHD 4K', 'LG Smart TV 55" UHD ThinQ AI', 'TCL 55" QLED Google TV',
          'Hisense 55" 4K UHD VIDAA', 'Xiaomi TV A Pro 55" 4K',
        ],
        conditions: ['Nuevo'],
        sellers: ['Lider'],
        locations: [''],
      },
      sodimac: {
        count: 10,
        min: 279990,
        max: 649990,
        titles: [
          'Smart TV LED 55" 4K UHD Samsung', 'Televisor LG 55" NanoCell 4K', 'Smart TV TCL 55" Mini LED',
          'Smart TV Philips 55" Ambilight',
        ],
        conditions: ['Nuevo'],
        sellers: ['Sodimac'],
        locations: [''],
      },
    },
    rejected: [{ title: 'Soporte de pared TV 55"', price: 19990 }],
    details: [
      'Despacho a domicilio en 48 horas.', 'Garantía de 12 meses.', 'HDR10 y sonido Dolby Audio.',
      'Control por voz y apps preinstaladas.',
    ],
  },
]

/** Fixed pages followed by address: the `[track.*]` of the demo's file. */
export const TRACKED_PAGES: Record<string, { title: string; price: number; glyph: string; hue: number }> = {
  'taladro-bosch-gsb-13': { title: 'Taladro percutor Bosch GSB 13 RE 650W', price: 54990, glyph: '🔧', hue: 30 },
  'atornillador-makita-df333': { title: 'Atornillador inalámbrico Makita DF333 12V', price: 89990, glyph: '🪛', hue: 180 },
  'freidora-oster-4l': { title: 'Freidora de aire Oster 4 litros', price: 49990, glyph: '🍟', hue: 45 },
}

/** CLP the way Chilean sites print it: `$450.000`. */
export function clp(value: number): string {
  return '$' + Math.round(value).toLocaleString('es-CL').replace(/,/g, '.')
}

/** A photo-shaped placeholder: the real photos are someone else's. */
export function placeholderImage(glyph: string, hue: number, random: Random): string {
  const shift = random.int(-14, 14)
  const x = random.int(40, 60)
  const tilt = random.int(-10, 10)
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 300'>` +
    `<defs><radialGradient id='g' cx='${x}%' cy='30%' r='85%'>` +
    `<stop offset='0' stop-color='hsl(${hue + shift} 32% 30%)'/>` +
    `<stop offset='1' stop-color='hsl(${hue + shift} 28% 9%)'/></radialGradient></defs>` +
    `<rect width='400' height='300' fill='url(#g)'/>` +
    `<text x='200' y='160' font-size='112' text-anchor='middle' dominant-baseline='middle' ` +
    `transform='rotate(${tilt} 200 150)'>${glyph}</text></svg>`
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

/** Where "Ver publicación" goes: the platform's own search, never a made-up post. */
export function searchUrl(marketplace: string, query: string): string {
  const q = encodeURIComponent(query)
  switch (marketplace) {
    case 'facebook':
      return `https://www.facebook.com/marketplace/search?query=${q}`
    case 'mercadolibre':
      return `https://listado.mercadolibre.cl/${query.trim().replace(/\s+/g, '-')}`
    case 'lider':
      return `https://www.lider.cl/search?q=${q}`
    case 'sodimac':
      return `https://www.sodimac.cl/sodimac-cl/search?Ntt=${q}`
    default:
      return `https://www.google.com/search?q=${q}`
  }
}
