// Explorador de publicaciones del scraper de Facebook Marketplace.
//
// Dos secciones: los resultados que el scraper ya encontró (grupos ->
// publicaciones -> detalle) y las búsquedas configuradas, que se editan
// directamente sobre el config.toml del monitor a través de su API.

import { useState } from 'react'
import type { ReactNode } from 'react'
import { useConfig } from './hooks/useConfig'
import { useListings } from './hooks/useListings'
import { useLogs } from './hooks/useLogs'
import { useMonitor } from './hooks/useMonitor'
import { useRoute } from './hooks/useRoute'
import { useScraperState } from './hooks/useScraperState'
import { useSearchControls } from './hooks/useSearchControls'
import type { Group } from './lib/groups'
import { allListings } from './lib/groups'
import type { Listing } from './lib/normalize'
import { foldText } from './lib/normalize'
import { formatListingCount, formatRelative } from './lib/format'
import { ConfirmDialog } from './components/ConfirmDialog'
import { hint as monitorHint, stateLabel } from './lib/monitorLabel'
import type { GroupFilter } from './components/GroupsView'
import { GroupsView } from './components/GroupsView'
import { GroupView } from './components/GroupView'
import { ListingDetail } from './components/ListingDetail'
import { SearchesView } from './components/SearchesView'
import { TrackersView } from './components/TrackersView'
import { SettingsView } from './components/SettingsView'
import { StatusView } from './components/StatusView'
import { EmptyState, ErrorState, SkeletonGrid } from './components/ui'
import { Icon } from './components/icons'
import type { IconName } from './components/icons'

/** The delete waiting for confirmation. */
type Pending =
  | { kind: 'group'; group: Group }
  | { kind: 'listing'; listing: Listing }

function App() {
  const config = useConfig()
  // El config primero: la agrupación de los seguimientos sale de él, y es lo
  // único de la agrupación que las publicaciones no contestan solas.
  const { groups, status, error, progress, lastSync, refresh, remove } = useListings(
    config.trackerGroups,
  )
  const monitor = useMonitor()
  const { route, navigate } = useRoute()
  // The log socket runs only while its screen is open: it is a live connection
  // and a per-record re-render, neither of which the results view needs.
  const logs = useLogs(route.view === 'status')
  // A record arriving is the cue to re-read the scraper's state, which is why
  // the pulse is threaded through rather than polled harder.
  const scraper = useScraperState(logs.pulse)
  // The buttons that steer the pass under way. They read the monitor's own
  // report so a request already picked up is not claimed twice, and they refresh
  // it afterwards so its answer replaces the optimistic one straight away.
  const controls = useSearchControls(scraper.state?.scraping ?? null, scraper.refresh)

  /**
   * Abrir una tarjeta.
   *
   * Un seguimiento solo no es un grupo de uno: es una publicación concreta que
   * alguien decidió mirar, así que la tarjeta lleva a su ficha. La ruta
   * `#/grupo/<id>/<publicación>` ya existía; lo único nuevo es quién la usa.
   * Un seguimiento recién creado, cuya página el monitor todavía no leyó, no
   * tiene ficha a la que ir y cae en la vista de grupo — que dirá que está
   * vacía, en vez de dejar la pantalla en una ruta rota.
   */
  function openGroup(target: Group) {
    if (target.kind === 'tracker') {
      const only = allListings(target)[0]
      if (only) {
        navigate({ view: 'listing', groupId: target.id, listingKey: only.key })
        return
      }
    }
    navigate({ view: 'group', groupId: target.id })
  }

  const [query, setQuery] = useState('')
  // Junto a la búsqueda de texto y no en la ruta: es cómo se está mirando la
  // lista, no qué se está mirando, y un enlace compartido a "#/" tiene que
  // abrir la pantalla completa.
  const [filter, setFilter] = useState<GroupFilter>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const group =
    route.view === 'group' || route.view === 'listing'
      ? groups.find((candidate) => candidate.id === route.groupId)
      : null
  // Both halves: a rejected listing is reachable once the group is showing them,
  // and its detail has to open like any other.
  const listing =
    route.view === 'listing' && group
      ? allListings(group).find((candidate) => candidate.key === route.listingKey)
      : undefined

  async function confirmDelete() {
    if (!pending) return
    setDeleting(true)
    try {
      if (pending.kind === 'group') {
        // Everything the group holds, including what the filters rejected:
        // "eliminar grupo" means the group, not the part currently on screen.
        const keys = allListings(pending.group).map((item) => item.key)
        const deleted = await remove(keys)
        setNotice(`Se eliminó “${pending.group.name}” (${formatListingCount(deleted)}).`)
        // The group no longer exists, so no route below it can resolve.
        navigate({ view: 'groups' })
      } else {
        await remove([pending.listing.key])
        setNotice('Publicación eliminada.')
        // Leaving the detail of something just deleted would show a dead end.
        if (route.view === 'listing') navigate({ view: 'group', groupId: route.groupId })
      }
      setPending(null)
    } catch (caught) {
      setNotice(
        caught instanceof Error
          ? `No se pudo eliminar: ${caught.message}`
          : 'No se pudo eliminar.',
      )
      setPending(null)
    } finally {
      setDeleting(false)
    }
  }

  const onSearches = route.view === 'searches'
  const onTrackers = route.view === 'trackers'
  const onSettings = route.view === 'settings'
  const onStatus = route.view === 'status'
  const onConfig = onSearches || onTrackers || onSettings || onStatus
  const searchable = route.view === 'groups' || route.view === 'group'
  const busy = status === 'loading' || status === 'refreshing'
  // Lo que el monitor dice de sí mismo, en el riel: es la pregunta que se hace
  // desde cualquier pantalla, y antes solo la contestaba Estado.
  const live = stateLabel(monitor)

  const tools = (
    <div className="page-head__tools">
      {searchable && (
        <label className="search-field">
          <Icon name="search" size={16} />
          <input
            type="search"
            className="input"
            placeholder={route.view === 'groups' ? 'Buscar producto…' : 'Buscar en el grupo…'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Buscar"
          />
        </label>
      )}
      <button
        type="button"
        className="btn"
        onClick={() => void refresh()}
        disabled={busy}
        title={lastSync ? `Última sincronización ${formatRelative(lastSync)}` : undefined}
      >
        <Icon name="refresh" size={16} />
        {status === 'refreshing' ? 'Actualizando…' : 'Actualizar'}
      </button>
    </div>
  )

  /** One entry of the rail. */
  const navItem = (href: string, icon: IconName, label: string, active: boolean, extra?: ReactNode) => (
    <a
      className={`nav__item${active ? ' is-active' : ''}`}
      href={href}
      aria-current={active ? 'page' : undefined}
    >
      <Icon name={icon} />
      <span className="nav__label">{label}</span>
      {extra}
    </a>
  )

  // La miga de las pantallas que no son de resultados: la casita y el nombre.
  // Las de resultados arman la suya abajo, porque llevan grupo y publicación.
  const configTitle = onSearches
    ? 'Búsquedas'
    : onTrackers
      ? 'Seguimientos'
      : onSettings
        ? 'Ajustes'
        : onStatus
          ? 'Estado'
          : null

  return (
    <div className="app">
      <aside className="rail shell">
        <nav className="nav" aria-label="Secciones">
          <span className="nav__group">Explorar</span>
          {navItem('#/', 'results', 'Resultados', !onConfig)}
          <span className="nav__group">Configurar</span>
          {navItem('#/busquedas', 'search', 'Búsquedas', onSearches)}
          {navItem('#/seguimientos', 'tracker', 'Seguimientos', onTrackers)}
          {navItem('#/ajustes', 'settings', 'Ajustes', onSettings)}
          <span className="nav__group">Monitor</span>
          {navItem(
            '#/estado',
            'status',
            'Estado',
            onStatus,
            /* The one thing worth interrupting any screen for: a change the
               user saved that the scraper has not taken up yet. */
            monitor.configSync === 'stale' && (
              <span className="nav__dot" title="El scraper aún no cargó los últimos cambios" />
            ),
          )}
        </nav>
        <div className="rail__spacer" />
        {/* Said on every screen, not in an intro page someone skips: a demo
            that is mistaken for a live scraper is a worse demo. */}
        {import.meta.env.VITE_DEMO && (
          <div className="demo-note" role="note">
            <span className="demo-note__title">Demo</span>
            <span className="demo-note__text">
              El monitor está simulado en tu navegador: nada se scrapea de verdad y los
              cambios se pierden al recargar.
            </span>
            <a
              className="demo-note__link"
              href="https://github.com/elMaxip/platform-scrapper-ui"
              target="_blank"
              rel="noreferrer"
            >
              Ver el código
            </a>
          </div>
        )}
        <a className={`live live--${live.tone}`} href="#/estado" title="Ver el estado del scraper">
          <span className="live__dot" aria-hidden="true" />
          <span className="live__text">
            <span className="live__title">{live.text}</span>
            <span className="live__detail">{monitorHint(monitor)}</span>
          </span>
        </a>
        {lastSync > 0 && (
          <span className="rail__sync">{`Sincronizado ${formatRelative(lastSync)}`}</span>
        )}
      </aside>

      <div className="content">
      {configTitle && (
        <nav className="crumbs" aria-label="Ruta de navegación">
          <a className="crumbs__link" href="#/" aria-label="Resultados">
            <Icon name="home" size={16} />
          </a>
          <span className="crumbs__sep" aria-hidden="true">
            <Icon name="chevron" size={14} />
          </span>
          <span className="crumbs__current">{configTitle}</span>
        </nav>
      )}

      {!onConfig && route.view === 'groups' && (
        <>
        <nav className="crumbs" aria-label="Ruta de navegación">
          <a className="crumbs__link" href="#/" aria-label="Resultados" onClick={() => setQuery('')}>
            <Icon name="home" size={16} />
          </a>
          <span className="crumbs__sep" aria-hidden="true">
            <Icon name="chevron" size={14} />
          </span>
          <span className="crumbs__current">Resultados</span>
        </nav>
        <header className="page-head">
          <div className="page-head__text">
            <h2 className="page-head__title">Resultados</h2>
          </div>
          {tools}
        </header>
        </>
      )}

      {!onConfig && route.view !== 'groups' && status === 'ready' && (
        <header className="page-head">
          <div className="page-head__text">
            <nav className="crumbs" aria-label="Ruta de navegación">
              <a className="crumbs__link" href="#/" aria-label="Resultados" onClick={() => setQuery('')}>
                <Icon name="home" size={16} />
              </a>
              <span className="crumbs__sep" aria-hidden="true">
                <Icon name="chevron" size={14} />
              </span>
              <a className="crumbs__link" href="#/" onClick={() => setQuery('')}>
                Resultados
              </a>
              {group && (
                <>
                  <span className="crumbs__sep" aria-hidden="true">
                    <Icon name="chevron" size={14} />
                  </span>
                  {route.view === 'listing' ? (
                    <a className="crumbs__link" href={`#/grupo/${encodeURIComponent(group.id)}`}>
                      {group.name}
                    </a>
                  ) : (
                    <span className="crumbs__current">{group.name}</span>
                  )}
                </>
              )}
              {listing && (
                <>
                  <span className="crumbs__sep" aria-hidden="true">
                    <Icon name="chevron" size={14} />
                  </span>
                  <span className="crumbs__current">{listing.title}</span>
                </>
              )}
            </nav>
            {group && route.view === 'group' && (
              <>
                <h2 className="page-head__title">{group.name}</h2>
              </>
            )}
          </div>
          {route.view === 'group' && tools}
        </header>
      )}

      {/* The scraper announcing it has taken up a change, on whatever screen
          the user is on. Saving and the scraper using it are two different
          events; this is the second one, and it is the only one the user
          cannot see for themselves. */}
      {monitor.appliedNotice && (
        <div className="notice notice--applied" role="status">
          <span>{monitor.appliedNotice}</span>
          <button type="button" className="notice__close" onClick={monitor.dismissApplied}>
            Cerrar
          </button>
        </div>
      )}

      {notice && !onConfig && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" className="notice__close" onClick={() => setNotice(null)}>
            Cerrar
          </button>
        </div>
      )}

      <main className="main">
        {onStatus ? (
          <StatusView
            state={scraper.state}
            status={scraper.status}
            error={scraper.error}
            refresh={scraper.refresh}
            monitor={monitor}
            logs={logs}
            config={config}
            onOpenSearches={() => navigate({ view: 'searches' })}
            controls={controls}
          />
        ) : onSettings ? (
          <SettingsView config={config} vncEnabled={monitor.vncEnabled} />
        ) : onSearches ? (
          <SearchesView
            config={config}
            monitor={monitor}
            resultsCountFor={(name) =>
              groups.find((candidate) => candidate.id === foldText(name))?.count ?? 0
            }
            onOpenResults={(name) => {
              const target = groups.find((candidate) => candidate.id === foldText(name))
              if (target) openGroup(target)
              else navigate({ view: 'group', groupId: foldText(name) })
            }}
            onOpenSettings={() => navigate({ view: 'settings' })}
          />
        ) : onTrackers ? (
          <TrackersView
            config={config}
            listings={groups.flatMap(allListings)}
            resultsCountFor={(name) =>
              groups.find((candidate) => candidate.id === foldText(name))?.count ?? 0
            }
            onOpenResults={(name) => {
              const target = groups.find((candidate) => candidate.id === foldText(name))
              if (target) openGroup(target)
              else navigate({ view: 'group', groupId: foldText(name) })
            }}
          />
        ) : status === 'error' && error ? (
          <ErrorState error={error} onRetry={() => void refresh()} />
        ) : status === 'loading' ? (
          <>
            {progress > 0 && (
              <p className="loading-note">{`Sincronizando ${progress} publicaciones…`}</p>
            )}
            <SkeletonGrid />
          </>
        ) : route.view === 'groups' ? (
          <GroupsView
            groups={groups}
            targets={config.targets}
            query={query}
            filter={filter}
            onFilter={setFilter}
            onOpen={(target) => {
              setQuery('')
              openGroup(target)
            }}
            onDelete={(target) => setPending({ kind: 'group', group: target })}
            onClearQuery={() => setQuery('')}
          />
        ) : !group ? (
          <EmptyState
            title="Ese grupo ya no existe"
            message="Puede que lo hayas eliminado o que el monitor haya limpiado su caché."
            action={
              <a className="btn btn--primary" href="#/">
                Volver a los grupos
              </a>
            }
          />
        ) : route.view === 'group' ? (
          <GroupView
            group={group}
            targets={config.targets}
            query={query}
            onOpenListing={(target) => {
              setQuery('')
              navigate({ view: 'listing', groupId: group.id, listingKey: target.key })
            }}
            onDeleteListing={(target) => setPending({ kind: 'listing', listing: target })}
            onDeleteGroup={() => setPending({ kind: 'group', group })}
            onClearQuery={() => setQuery('')}
          />
        ) : listing ? (
          <ListingDetail
            listing={listing}
            onDelete={() => setPending({ kind: 'listing', listing })}
          />
        ) : (
          <EmptyState
            title="Esa publicación ya no existe"
            message="Fue eliminada o el monitor dejó de registrarla."
            action={
              <a className="btn btn--primary" href={`#/grupo/${encodeURIComponent(group.id)}`}>
                Volver al grupo
              </a>
            }
          />
        )}
      </main>
      </div>

      {pending && (
        <ConfirmDialog
          title={pending.kind === 'group' ? 'Eliminar grupo' : 'Eliminar publicación'}
          message={
            pending.kind === 'group'
              ? `Se eliminarán las ${formatListingCount(allListings(pending.group).length)} de “${pending.group.name}”. El borrado es permanente: el monitor no volverá a registrarlas aunque las encuentre de nuevo.`
              : `Se eliminará “${pending.listing.title}”. El borrado es permanente: el monitor no volverá a registrarla aunque la encuentre de nuevo.`
          }
          confirmLabel={pending.kind === 'group' ? 'Eliminar grupo' : 'Eliminar'}
          busy={deleting}
          onConfirm={() => void confirmDelete()}
          onCancel={() => !deleting && setPending(null)}
        />
      )}
    </div>
  )
}

export default App
