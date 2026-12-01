import {
  Activity,
  ArrowDownToLine,
  BadgeCheck,
  Bike,
  Boxes,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Clock3,
  Eye,
  FileJson2,
  Package,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { adminApi, delivery as deliveryApi } from '../services/api.js'
import { readAuditLogs } from '../services/auditLog.js'

const pageSizes = [10, 25, 50]
const dateRanges = ['All Time', 'Today', 'Last 7 Days', 'Last 30 Days']
const categories = ['All', 'Auth', 'Orders', 'Products', 'Users', 'Settings']
const roles = ['All Roles', 'Admin', 'Delivery', 'Customer']

function getRangeStart(range) {
  if (range === 'All Time') return undefined
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  if (range === 'Last 7 Days') date.setDate(date.getDate() - 6)
  if (range === 'Last 30 Days') date.setDate(date.getDate() - 29)
  return date.toISOString()
}

function getLogCategory(entry) {
  const action = String(entry.action || '').toLowerCase()
  const entity = String(entry.entity || entry.resource || entry.category || '').toLowerCase()
  if (/login|log.?out|password|auth|security|sign.?in|sign.?out|reset/.test(action)) return 'Auth'
  if (entity.includes('order')) return 'Orders'
  if (/product|inventory|catalog|category/.test(entity)) return 'Products'
  if (/setting|coupon/.test(entity)) return 'Settings'
  if (/user|customer|delivery|staff|account/.test(entity)) return 'Users'
  return 'Users'
}

function formatAction(action = '') {
  const normalized = String(action).toUpperCase()
  if (/LOGIN|SIGN.?IN/.test(normalized)) return 'Signed in'
  if (/LOGOUT|SIGN.?OUT/.test(normalized)) return 'Signed out'
  if (/PASSWORD|RESET/.test(normalized)) return 'Security update'
  if (/DELETE|REMOVE|ARCHIVE/.test(normalized)) return 'Deleted'
  if (/APPROV/.test(normalized)) return 'Approved'
  if (/CREATE|REGISTER|PLACE_ORDER/.test(normalized)) return 'Created'
  if (/STATUS|CANCEL|DECLIN|ADVANCE/.test(normalized)) return 'Status Changed'
  if (/UPDATE|EDIT|CHANGE/.test(normalized)) return 'Updated'
  return String(action).replace(/[_-]+/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()) || 'Activity'
}

function normalizeLog(entry) {
  const actor = entry.actor || {}
  const entity = entry.entity || entry.resource || entry.category || 'Activity'
  const details = entry.details || entry.description || ''
  return {
    ...entry,
    id: String(entry.id || `${entry.timestamp || entry.createdAt}-${entry.action || 'event'}`),
    timestamp: entry.timestamp || entry.createdAt || new Date().toISOString(),
    actor: {
      id: actor.id || entry.actorId || '',
      name: actor.name || entry.actorName || 'Unknown user',
      role: String(actor.role || entry.actorRole || 'unknown').toLowerCase(),
      email: actor.email || entry.actorEmail || '',
    },
    action: entry.action || 'Activity recorded',
    entity,
    entityId: entry.entityId || '',
    resource: entry.resource || entity,
    details: String(details || `${formatAction(entry.action)} ${String(entity).toLowerCase()}.`),
    ipAddress: entry.ipAddress || '',
    userAgent: entry.userAgent || '',
  }
}

function matchesLog(entry, search, role, category) {
  const query = search.trim().toLowerCase()
  const fields = [
    entry.actor.name,
    entry.actor.email,
    entry.actor.role,
    entry.action,
    entry.entity,
    entry.entityId,
    entry.resource,
    entry.details,
  ]
  return (!query || fields.some((value) => String(value || '').toLowerCase().includes(query)))
    && (role === 'All Roles' || entry.actor.role === role.toLowerCase())
    && (category === 'All' || getLogCategory(entry) === category)
}

function summarize(logs) {
  return {
    total: logs.length,
    auth: logs.filter((entry) => getLogCategory(entry) === 'Auth').length,
    adminStaff: logs.filter((entry) => ['admin', 'delivery'].includes(entry.actor.role)).length,
    catalogOrder: logs.filter((entry) => ['Orders', 'Products', 'Settings'].includes(getLogCategory(entry))).length,
  }
}

function formatDate(value, options) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleDateString(undefined, options)
}

function formatTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Unknown time'
    : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
}

function formatIpAddress(value) {
  const address = String(value || '').trim().replace(/^::ffff:/i, '')
  if (!address) return 'Not captured'
  if (address === '::1' || address === '0:0:0:0:0:0:0:1') return '127.0.0.1 (localhost)'
  return address
}

function formatUserAgent(value) {
  const userAgent = String(value || '').trim()
  if (!userAgent) return 'Not captured'

  const browser = /Edg(?:e|A|iOS)?\//i.test(userAgent)
    ? 'Edge'
    : /OPR\//i.test(userAgent)
      ? 'Opera'
      : /Chrome\//i.test(userAgent)
        ? 'Chrome'
        : /Firefox\//i.test(userAgent)
          ? 'Firefox'
          : /Version\/[\d.]+.*Safari\//i.test(userAgent)
            ? 'Safari'
            : /MSIE|Trident\//i.test(userAgent)
              ? 'Internet Explorer'
              : /curl\//i.test(userAgent)
                ? 'curl'
                : 'Unknown browser'
  const operatingSystem = /Windows NT/i.test(userAgent)
    ? 'Windows'
    : /iPhone|iPad|iPod/i.test(userAgent)
      ? 'iOS'
      : /Android/i.test(userAgent)
        ? 'Android'
        : /Mac OS X|Macintosh/i.test(userAgent)
          ? 'macOS'
          : /CrOS/i.test(userAgent)
            ? 'ChromeOS'
            : /Linux/i.test(userAgent)
              ? 'Linux'
              : 'Unknown OS'

  return `${browser} · ${operatingSystem}`
}

function relativeTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  if (seconds < 2_592_000) return `${Math.floor(seconds / 86400)}d ago`
  return formatDate(date, { month: 'short', day: 'numeric' })
}

function getInitials(name) {
  return String(name || 'Unknown user')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
}

function actionTone(action) {
  const normalized = action.toLowerCase()
  if (normalized.includes('signed out')) return 'border-slate-200 bg-slate-100 text-slate-700'
  if (/deleted|failed|suspend/.test(normalized)) return 'border-rose-200 bg-rose-50 text-rose-700'
  if (/updated|status changed|security/.test(normalized)) return 'border-amber-200 bg-amber-50 text-amber-800'
  return 'border-emerald-200 bg-emerald-50 text-emerald-700'
}

function categoryIcon(entry) {
  const category = getLogCategory(entry)
  if (category === 'Auth') return ShieldCheck
  if (category === 'Orders') return ClipboardList
  if (category === 'Products') return Package
  if (category === 'Settings') return Settings
  return UserRound
}

function resourceLabel(entry) {
  const category = getLogCategory(entry)
  const kind = category === 'Orders' ? 'Order' : category === 'Products' ? 'Product' : category === 'Auth' ? 'Account' : entry.entity
  const orderCode = String(entry.details).match(/\bGDS-[\w-]+\b/i)?.[0]
  if (category === 'Orders' && orderCode) return `Order #${orderCode}`
  return entry.entityId ? `${kind} · ${entry.entityId}` : String(entry.resource || kind)
}

function toCsvCell(value) {
  let text = String(value ?? '')
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function getDetailsPayload(entry) {
  try {
    return JSON.stringify(JSON.parse(entry.details), null, 2)
  } catch {
    return entry.details
  }
}

function AuditLogs() {
  const { user } = useAuth()
  const [logs, setLogs] = useState([])
  const [summary, setSummary] = useState({ total: 0, auth: 0, adminStaff: 0, catalogOrder: 0 })
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('All Roles')
  const [category, setCategory] = useState('All')
  const [dateRange, setDateRange] = useState('All Time')
  const [pageSize, setPageSize] = useState(10)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [source, setSource] = useState('server')
  const [fallbackReason, setFallbackReason] = useState('')
  const [loadError, setLoadError] = useState('')
  const [exportError, setExportError] = useState('')
  const [selectedLog, setSelectedLog] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const rangeStart = useMemo(() => getRangeStart(dateRange), [dateRange])
  const deferredSearch = search.trim()

  const requestParams = useMemo(() => ({
    page,
    limit: pageSize,
    ...(rangeStart ? { from: rangeStart } : {}),
    ...(deferredSearch ? { search: deferredSearch } : {}),
    ...(role !== 'All Roles' ? { role: role.toUpperCase() } : {}),
    ...(category !== 'All' ? { category } : {}),
  }), [category, deferredSearch, page, pageSize, rangeStart, role])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setLoadError('')
      try {
        const auditLogsApi = user?.role === 'delivery' ? deliveryApi : adminApi
        const { data } = await auditLogsApi.auditLogs(requestParams)
        if (!active) return
        const nextLogs = (data.logs || []).map(normalizeLog)
        setLogs(nextLogs)
        setTotal(Number(data.pagination?.total || 0))
        setTotalPages(Number(data.pagination?.totalPages || 0))
        setSummary(data.summary || summarize(nextLogs))
        setSource('server')
        setFallbackReason('')
      } catch (error) {
        if (!active) return
        try {
          const localLogs = readAuditLogs().map(normalizeLog)
          const start = rangeStart ? new Date(rangeStart).getTime() : 0
          const matchingLogs = localLogs
            .filter((entry) => new Date(entry.timestamp).getTime() >= start)
            .filter((entry) => user?.role === 'admin' || entry.actor.id === user?.id)
            .filter((entry) => matchesLog(entry, deferredSearch, role, category))
          const startIndex = (page - 1) * pageSize
          setLogs(matchingLogs.slice(startIndex, startIndex + pageSize))
          setTotal(matchingLogs.length)
          setTotalPages(Math.ceil(matchingLogs.length / pageSize))
          setSummary(summarize(localLogs.filter((entry) => new Date(entry.timestamp).getTime() >= start)))
          setSource('local')
          setFallbackReason(error?.response?.data?.error || error.message || 'The audit service is unavailable.')
        } catch (localError) {
          console.error('Unable to load audit logs from the server or browser:', localError)
          setLoadError('Audit logs could not be loaded from the server or this browser.')
          setLogs([])
          setTotal(0)
          setTotalPages(0)
        }
      } finally {
        if (active) setLoading(false)
      }
    }, deferredSearch ? 250 : 0)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [deferredSearch, page, pageSize, rangeStart, refreshKey, role, category, user?.id, user?.role, requestParams])

  useEffect(() => {
    if (!selectedLog) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setSelectedLog(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [selectedLog])

  const clearFilters = () => {
    setSearch('')
    setRole('All Roles')
    setCategory('All')
    setDateRange('All Time')
    setPage(1)
  }

  const exportLogs = async () => {
    setExportError('')
    setExporting(true)
    try {
      let exportEntries
      if (source === 'server') {
        const auditLogsApi = user?.role === 'delivery' ? deliveryApi : adminApi
        const firstResponse = await auditLogsApi.auditLogs({ ...requestParams, page: 1, limit: 100 })
        exportEntries = (firstResponse.data.logs || []).map(normalizeLog)
        const pages = Number(firstResponse.data.pagination?.totalPages || 1)
        for (let currentPage = 2; currentPage <= pages; currentPage += 1) {
          const { data } = await auditLogsApi.auditLogs({ ...requestParams, page: currentPage, limit: 100 })
          exportEntries.push(...(data.logs || []).map(normalizeLog))
        }
      } else {
        const localLogs = readAuditLogs().map(normalizeLog)
        const start = rangeStart ? new Date(rangeStart).getTime() : 0
        exportEntries = localLogs
          .filter((entry) => new Date(entry.timestamp).getTime() >= start)
          .filter((entry) => user?.role === 'admin' || entry.actor.id === user?.id)
          .filter((entry) => matchesLog(entry, deferredSearch, role, category))
      }
      const columns = ['Event ID', 'Timestamp', 'Actor', 'Email', 'Role', 'Action', 'Category', 'Resource', 'Details', 'IP Address']
      const rows = exportEntries.map((entry) => [
        entry.id,
        entry.timestamp,
        entry.actor.name,
        entry.actor.email,
        entry.actor.role,
        formatAction(entry.action),
        getLogCategory(entry),
        resourceLabel(entry),
        entry.details,
        entry.ipAddress,
      ])
      const csv = [columns, ...rows].map((row) => row.map(toCsvCell).join(',')).join('\r\n')
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error('Unable to export audit logs:', error)
      setExportError(error?.response?.data?.error || 'The filtered audit logs could not be exported.')
    } finally {
      setExporting(false)
    }
  }

  const pageStart = total ? (page - 1) * pageSize + 1 : 0
  const pageEnd = Math.min(page * pageSize, total)
  const cards = [
    { title: 'Total Events', value: summary.total, icon: Activity, tone: 'bg-emerald-50 text-emerald-700' },
    { title: 'Auth & Security', value: summary.auth, icon: Shield, tone: 'bg-blue-50 text-blue-700' },
    { title: 'Admin & Staff Actions', value: summary.adminStaff, icon: Bike, tone: 'bg-violet-50 text-violet-700' },
    { title: 'Catalog & Order Changes', value: summary.catalogOrder, icon: Boxes, tone: 'bg-amber-50 text-amber-700' },
  ]

  return (
    <div className="w-full space-y-6">
      <header className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#008a45]">
            <ShieldCheck aria-hidden="true" size={17} />
            Activity &amp; compliance
          </div>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Audit logs</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-500">
            A complete, searchable record of account activity and operational changes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800">
            <span className={`relative flex h-2 w-2 ${source === 'server' ? '' : ''}`}>
              <span className={`absolute inline-flex h-full w-full rounded-full opacity-50 ${source === 'server' ? 'animate-ping bg-emerald-500' : 'bg-amber-500'}`} />
              <span className={`relative inline-flex h-2 w-2 rounded-full ${source === 'server' ? 'bg-emerald-600' : 'bg-amber-500'}`} />
            </span>
            {source === 'server' ? 'System Audit Trail' : 'Local fallback'}
          </span>
          <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700">
            <CalendarDays aria-hidden="true" size={16} className="text-slate-400" />
            <span className="sr-only">Date range</span>
            <select
              value={dateRange}
              onChange={(event) => { setDateRange(event.target.value); setPage(1) }}
              aria-label="Date range"
              className="max-w-32 bg-transparent text-sm outline-none"
            >
              {dateRanges.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-emerald-300 hover:text-[#008a45] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw aria-hidden="true" size={16} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportLogs}
            disabled={exporting || loading}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#059669] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#008a45] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ArrowDownToLine aria-hidden="true" size={16} className={exporting ? 'animate-bounce' : ''} />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
      </header>

      {source === 'local' && fallbackReason && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <CircleAlert aria-hidden="true" size={17} className="mt-0.5 shrink-0" />
          <p>Showing locally stored events because the system audit feed is unavailable. {fallbackReason}</p>
        </div>
      )}
      {loadError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          {loadError}
        </div>
      )}
      {exportError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          {exportError}
        </div>
      )}

      <section aria-label="Audit activity summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        {cards.map(({ title, value, icon: Icon, tone }) => (
          <article key={title} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-sm font-medium text-slate-500">{title}</p>
              <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{loading ? '—' : Number(value || 0).toLocaleString()}</p>
              <p className="mt-1 text-xs text-slate-400">{dateRange === 'All Time' ? 'Across all recorded activity' : dateRange}</p>
            </div>
            <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${tone}`}>
              <Icon aria-hidden="true" size={22} />
            </span>
          </article>
        ))}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:p-5 xl:flex-row xl:items-center">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 transition focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100">
            <Search aria-hidden="true" size={17} className="shrink-0 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1) }}
              placeholder="Search actor, email, action, resource, or details..."
              aria-label="Search audit logs"
              className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="text-slate-400 hover:text-slate-700">
                <X aria-hidden="true" size={16} />
              </button>
            )}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 px-3">
              <span className="text-xs font-medium text-slate-500">Role</span>
              <select value={role} onChange={(event) => { setRole(event.target.value); setPage(1) }} aria-label="Filter by role" className="bg-white text-sm font-medium text-slate-700 outline-none">
                {roles.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 px-3">
              <span className="text-xs font-medium text-slate-500">Category</span>
              <select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1) }} aria-label="Filter by category" className="bg-white text-sm font-medium text-slate-700 outline-none">
                {categories.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <button type="button" onClick={clearFilters} className="h-11 rounded-xl px-3 text-sm font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">
              Clear filters
            </button>
            <span className="inline-flex h-8 items-center rounded-full bg-emerald-50 px-3 text-xs font-bold text-emerald-800">
              {total.toLocaleString()} matching
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3.5">Date &amp; time</th>
                <th scope="col" className="px-5 py-3.5">Actor</th>
                <th scope="col" className="px-5 py-3.5">Action</th>
                <th scope="col" className="px-5 py-3.5">Resource</th>
                <th scope="col" className="px-5 py-3.5">Details</th>
                <th scope="col" className="px-5 py-3.5"><span className="sr-only">View details</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((entry) => {
                const action = formatAction(entry.action)
                const ResourceIcon = categoryIcon(entry)
                return (
                  <tr
                    key={entry.id}
                    tabIndex={0}
                    onClick={() => setSelectedLog(entry)}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedLog(entry) } }}
                    className="cursor-pointer align-middle outline-none transition hover:bg-emerald-50/40 focus-visible:bg-emerald-50/60"
                  >
                    <td className="whitespace-nowrap px-5 py-4">
                      <p className="font-semibold text-slate-800">{formatDate(entry.timestamp, { month: 'short', day: 'numeric', year: 'numeric' })}</p>
                      <p className="mt-1 text-xs text-slate-500">{formatTime(entry.timestamp)}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{relativeTime(entry.timestamp)}</p>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex min-w-40 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">
                          {getInitials(entry.actor.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-slate-800">{entry.actor.name}</span>
                          <span className="mt-1 block max-w-48 truncate text-xs text-slate-500">{entry.actor.email || entry.actor.role}</span>
                          <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${entry.actor.role === 'admin' ? 'bg-violet-50 text-violet-700' : entry.actor.role === 'delivery' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                            {entry.actor.role}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${actionTone(action)}`}>
                        <BadgeCheck aria-hidden="true" size={13} />
                        {action}
                      </span>
                      <p className="mt-1.5 text-xs text-slate-400">{getLogCategory(entry)}</p>
                    </td>
                    <td className="px-5 py-4">
                      <span className="flex min-w-36 items-center gap-2 font-medium text-slate-700">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                          <ResourceIcon aria-hidden="true" size={15} />
                        </span>
                        <span className="max-w-44 truncate">{resourceLabel(entry)}</span>
                      </span>
                    </td>
                    <td className="max-w-sm px-5 py-4 text-slate-600">
                      <p className="line-clamp-2 min-w-52">{entry.details || `${action} ${String(entry.entity).toLowerCase()}.`}</p>
                    </td>
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); setSelectedLog(entry) }}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#008a45] transition hover:bg-emerald-50"
                      >
                        <Eye aria-hidden="true" size={14} />
                        View
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!loading && !loadError && logs.length === 0 && (
            <div className="px-6 py-16 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                <ClipboardList aria-hidden="true" size={27} />
              </span>
              <h2 className="mt-4 text-base font-semibold text-slate-800">No audit activity found</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                No events match these filters. Try a different search or clear the selected filters.
              </p>
              <button type="button" onClick={clearFilters} className="mt-4 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#008a45] hover:bg-emerald-50">
                <Check aria-hidden="true" size={15} />
                Clear filters
              </button>
            </div>
          )}
          {loading && (
            <div className="flex items-center justify-center gap-2 px-6 py-14 text-sm font-medium text-slate-500">
              <RefreshCw aria-hidden="true" size={17} className="animate-spin text-emerald-600" />
              Loading audit events…
            </div>
          )}
        </div>

        <footer className="flex flex-col gap-3 border-t border-slate-200 px-4 py-4 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-slate-500">
            <span>Showing <strong className="font-semibold text-slate-800">{pageStart}–{pageEnd}</strong> of <strong className="font-semibold text-slate-800">{total.toLocaleString()}</strong></span>
            <label className="flex items-center gap-2">
              <span className="text-xs">Rows per page</span>
              <select
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }}
                aria-label="Rows per page"
                className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-none focus:border-emerald-500"
              >
                {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || loading} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
              <ChevronLeft aria-hidden="true" size={16} /> Prev
            </button>
            <span className="min-w-16 text-center text-xs font-medium text-slate-500">{totalPages ? `${page} / ${totalPages}` : '0 / 0'}</span>
            <button type="button" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={page >= totalPages || loading} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
              Next <ChevronRight aria-hidden="true" size={16} />
            </button>
          </div>
        </footer>
      </section>

      {selectedLog && (
        <div className="fixed inset-0 z-[70] flex justify-end" role="presentation">
          <button type="button" aria-label="Close event details" onClick={() => setSelectedLog(null)} className="absolute inset-0 cursor-default bg-slate-950/35 backdrop-blur-[1px]" />
          <aside role="dialog" aria-modal="true" aria-labelledby="audit-detail-heading" className="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  <Activity aria-hidden="true" size={14} /> Event details
                </p>
                <h2 id="audit-detail-heading" className="mt-1 text-xl font-bold text-slate-900">{formatAction(selectedLog.action)}</h2>
                <p className="mt-1 text-sm text-slate-500">{resourceLabel(selectedLog)}</p>
              </div>
              <button type="button" onClick={() => setSelectedLog(null)} aria-label="Close details" className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                <X aria-hidden="true" size={19} />
              </button>
            </div>
            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailItem label="Event ID" value={selectedLog.id} icon={FileJson2} />
                <DetailItem label="Exact timestamp" value={`${formatDate(selectedLog.timestamp, { month: 'long', day: 'numeric', year: 'numeric' })} · ${formatTime(selectedLog.timestamp)}`} icon={Clock3} />
                <DetailItem label="Actor" value={selectedLog.actor.name} icon={UserRound} />
                <DetailItem label="Role" value={selectedLog.actor.role} icon={selectedLog.actor.role === 'delivery' ? Bike : ShieldCheck} capitalize />
                {selectedLog.actor.email && <DetailItem label="Email" value={selectedLog.actor.email} icon={UserRound} />}
                <DetailItem label="Action" value={formatAction(selectedLog.action)} icon={Activity} />
                <DetailItem label="Resource" value={resourceLabel(selectedLog)} icon={Package} />
                <DetailItem label="IP address" value={formatIpAddress(selectedLog.ipAddress)} icon={Shield} />
                <DetailItem
                  label="User agent"
                  value={formatUserAgent(selectedLog.userAgent)}
                  subvalue={selectedLog.userAgent}
                  icon={Eye}
                />
              </div>
              <section>
                <h3 className="mb-2 text-sm font-semibold text-slate-800">Details &amp; payload</h3>
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-5 text-slate-700">{getDetailsPayload(selectedLog) || 'No additional payload was recorded.'}</pre>
              </section>
            </div>
            <div className="border-t border-slate-200 px-6 py-4">
              <button type="button" onClick={() => setSelectedLog(null)} className="w-full rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Close details
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

function DetailItem({ label, value, icon: Icon, capitalize = false, subvalue }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        <Icon aria-hidden="true" size={13} />
        {label}
      </p>
      <p className={`mt-2 break-words text-sm font-medium text-slate-800 ${capitalize ? 'capitalize' : ''}`}>{value}</p>
      {subvalue && <p className="mt-1 break-all text-[11px] leading-4 text-slate-400" title={subvalue}>{subvalue}</p>}
    </div>
  )
}

export default AuditLogs
