import { useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Banknote,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Eye,
  Landmark,
  Smartphone,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import ImageWithFallback from '../../components/ImageWithFallback.jsx'
import { adminApi, getApiErrorMessage } from '../../services/api.js'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import formatCurrency from '../../utils/formatCurrency.js'

const chart = { left: 48, right: 544, top: 24, bottom: 170 }
const orderStatuses = [
  'PLACED',
  'CONFIRMED',
  'PREPARING',
  'PACKED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELED',
]
const statusNames = {
  PLACED: 'Placed',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  PACKED: 'Packed',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
  CANCELED: 'Canceled',
}
const statusTones = {
  PLACED: 'bg-orange-50 text-[#F04E00]',
  CONFIRMED: 'bg-emerald-50 text-[#1E8E3E]',
  PREPARING: 'bg-blue-50 text-[#0B4B8C]',
  PACKED: 'bg-blue-50 text-[#0B4B8C]',
  OUT_FOR_DELIVERY: 'bg-violet-50 text-violet-700',
  DELIVERED: 'bg-emerald-50 text-[#1E8E3E]',
  CANCELED: 'bg-rose-50 text-rose-700',
}
const statusColors = {
  PLACED: '#F04E00',
  CONFIRMED: '#1E8E3E',
  PREPARING: '#0B4B8C',
  PACKED: '#0B4B8C',
  OUT_FOR_DELIVERY: '#7C3AED',
  DELIVERED: '#4D9C69',
  CANCELED: '#D14343',
}
const paymentMethods = {
  COD: { label: 'Cash on Delivery', icon: Banknote, tone: 'bg-emerald-50 text-[#1E8E3E]' },
  CHAPA: { label: 'Chapa', icon: CreditCard, tone: 'bg-blue-50 text-[#0B4B8C]' },
  TELEBIRR: { label: 'Telebirr', icon: Smartphone, tone: 'bg-blue-50 text-[#0B4B8C]' },
  CBE_BIRR: { label: 'CBE Birr', icon: Landmark, tone: 'bg-emerald-50 text-[#1E8E3E]' },
}
const avatarTones = [
  'bg-emerald-100 text-[#0E532B]',
  'bg-blue-100 text-[#0B4B8C]',
  'bg-orange-100 text-[#F04E00]',
  'bg-[#F0F7F1] text-[#0E532B]',
]

function getSparklinePath(values, width = 126, height = 48) {
  const points = values.map((value, index) => {
    const min = Math.min(...values)
    const range = Math.max(...values) - min || 1
    return {
      x: (index / Math.max(1, values.length - 1)) * width,
      y: height - 4 - ((value - min) / range) * (height - 10),
    }
  })

  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`
    const previous = points[index - 1]
    const offset = (point.x - previous.x) / 3
    return `${path} C ${previous.x + offset} ${previous.y}, ${point.x - offset} ${point.y}, ${point.x} ${point.y}`
  }, '')
}

function getLinePath(points) {
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`
    const previous = points[index - 1]
    const offset = (point.x - previous.x) / 3
    return `${path} C ${previous.x + offset} ${previous.y}, ${point.x - offset} ${point.y}, ${point.x} ${point.y}`
  }, '')
}

function getAreaPath(points, baseline) {
  if (!points.length) return ''
  return `${getLinePath(points)} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`
}

function getAxis(maxValue) {
  const roughStep = (maxValue || 1) / 4
  const magnitude = 10 ** Math.floor(Math.log10(roughStep))
  const normalized = roughStep / magnitude
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
  return { max: step * 4, ticks: [4, 3, 2, 1, 0].map((tick) => tick * step) }
}

function getDayRange(date) {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

function isInPeriod(dateValue, period) {
  const date = new Date(dateValue)
  if (Number.isNaN(date.getTime())) return false
  const day = getDayRange(date)
  const today = getDayRange(new Date())
  const oneDay = 24 * 60 * 60 * 1000
  if (period === 'Last Week') return day >= today - 13 * oneDay && day < today - 6 * oneDay
  if (period === 'This Month') {
    const now = new Date()
    return day >= Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) && day <= today
  }
  if (period === 'This Year') {
    const now = new Date()
    return day >= Date.UTC(now.getUTCFullYear(), 0, 1) && day <= today
  }
  return day >= today - 6 * oneDay && day <= today
}

function initials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

function SelectPill({ ariaLabel, value, options, green = false, onChange }) {
  const { t } = useLanguage()
  const getOptionLabel = (option) => {
    const itemsPerPage = option.match(/^Items per page: (\d+)$/)
    if (itemsPerPage) return `${t('dashboard.itemsPerPage')}: ${itemsPerPage[1]}`
    if (option === 'ALL') return t('dashboard.showAll')
    if (statusNames[option]) return statusNames[option]
    const periodKeys = {
      'This Week': 'thisWeek',
      'Last Week': 'lastWeek',
      'This Month': 'thisMonth',
      'This Year': 'thisYear',
    }
    if (periodKeys[option]) return t(`dashboard.${periodKeys[option]}`)
    return t(`dashboard.${option.toLowerCase().replaceAll(' ', '')}`)
  }

  return (
    <span
      className={`relative inline-flex shrink-0 items-center rounded-full ${
        green ? 'bg-emerald-50 text-[#1E8E3E]' : 'border border-gray-200 bg-white text-gray-600'
      }`}
    >
      <select
        aria-label={t(ariaLabel)}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        className="appearance-none rounded-full bg-transparent py-2 pl-3 pr-7 text-[11px] font-semibold outline-none"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {getOptionLabel(option)}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" size={13} className="pointer-events-none absolute right-2" />
    </span>
  )
}

function SparklineCard({ item }) {
  const { t } = useLanguage()
  const TrendIcon = item.change >= 0 ? ArrowUp : ArrowDown
  const favorable = item.inverse ? item.change <= 0 : item.change >= 0
  const tone = favorable ? 'text-[#1E8E3E]' : 'text-[#F04E00]'

  return (
    <article className="flex min-h-[150px] items-stretch justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm transition hover:border-emerald-200 hover:shadow-md sm:p-5">
      <div className="flex min-w-0 flex-col justify-between">
        <div>
          <p className="text-xs font-medium text-gray-500">{t(item.titleKey)}</p>
          <p className="mt-1 text-xl font-bold tracking-tight text-[#0E532B] sm:text-2xl xl:text-lg">
            {item.value}
          </p>
        </div>
        <p className={`mt-3 flex items-center gap-1 text-[11px] font-medium ${tone}`}>
          <TrendIcon aria-hidden="true" size={14} />
          {Math.abs(item.change).toFixed(1)}% {t('dashboard.fromLastWeek')}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end justify-between">
        <svg
          viewBox="0 0 126 48"
          role="img"
          aria-label={`${t(item.titleKey)} ${t('dashboard.trend')}`}
          className="h-10 w-20 shrink-0"
        >
          <path
            d={getSparklinePath(item.values)}
            fill="none"
            stroke={item.color}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
        <Link
          to={item.to}
          className="rounded-full border border-[#0B4B8C]/30 px-3 py-1 text-[10px] font-semibold text-[#0B4B8C] transition hover:bg-[#0B4B8C] hover:text-white"
        >
          {t('details')}
        </Link>
      </div>
    </article>
  )
}

function SalesReport({ stats, period, onPeriodChange, isLoading }) {
  const { t } = useLanguage()
  const [hoveredDay, setHoveredDay] = useState(null)
  const now = new Date()
  const fallbackLength = period === 'This Year'
    ? now.getUTCMonth() + 1
    : period === 'This Month'
      ? now.getUTCDate()
      : 7
  const days = stats.length ? stats : Array.from({ length: fallbackLength }, (_, index) => {
    const date = period === 'This Year'
      ? new Date(Date.UTC(now.getUTCFullYear(), index, 1))
      : period === 'This Month'
        ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), index + 1))
        : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6 + index))
    return {
      date: date.toISOString().slice(0, 10),
      revenue: 0,
      orders: 0,
    }
  })
  const revenueAxis = getAxis(Math.max(...days.map((day) => Number(day.revenue) || 0)))
  const ordersAxis = getAxis(Math.max(...days.map((day) => Number(day.orders) || 0)))
  const pointsFor = (key, max) => days.map((day, index) => ({
    x: chart.left + (index * (chart.right - chart.left)) / Math.max(1, days.length - 1),
    y: chart.bottom - ((Number(day[key]) || 0) / max) * (chart.bottom - chart.top),
  }))
  const revenuePoints = pointsFor('revenue', revenueAxis.max)
  const orderPoints = pointsFor('orders', ordersAxis.max)
  const revenuePath = getLinePath(revenuePoints)
  const orderPath = getLinePath(orderPoints)
  const activeIndex = hoveredDay ?? Math.max(0, days.length - 1)
  const activeDay = days[activeIndex]
  const activePoint = revenuePoints[activeIndex]
  const tooltipX = Math.min(chart.right - 146, Math.max(chart.left, activePoint.x - 70))
  const tooltipY = Math.max(5, Math.min(chart.bottom - 50, Math.min(activePoint.y, orderPoints[activeIndex].y) - 53))
  const totalRevenue = days.reduce((sum, day) => sum + (Number(day.revenue) || 0), 0)
  const titleKeys = {
    'This Week': 'salesReportThisWeek',
    'This Month': 'salesReportThisMonth',
    'This Year': 'salesReportThisYear',
  }
  const formatDayLabel = (date) => {
    const parsedDate = new Date(`${date}T00:00:00Z`)
    if (period === 'This Year') {
      return parsedDate.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' })
    }
    if (period === 'This Month') return String(parsedDate.getUTCDate())
    return parsedDate.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })
  }
  const formatTooltipDate = (date) => {
    const parsedDate = new Date(`${date}T00:00:00Z`)
    return parsedDate.toLocaleDateString(
      undefined,
      period === 'This Year'
        ? { month: 'short', year: 'numeric', timeZone: 'UTC' }
        : { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' },
    )
  }

  const updateHoveredDay = (event) => {
    const bounds = event.currentTarget.ownerSVGElement.getBoundingClientRect()
    const x = ((event.clientX - bounds.left) / bounds.width) * 560
    const index = Math.round(((x - chart.left) / (chart.right - chart.left)) * (days.length - 1))
    setHoveredDay(Math.max(0, Math.min(days.length - 1, index)))
  }

  return (
    <article className="h-full rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#0E532B]">{t(titleKeys[period])}</h2>
          <div className="mt-2 flex items-center gap-4 text-[11px] text-gray-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#1E8E3E]" />
              {t('revenue')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#0B4B8C]" />
              {t('orders')}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-right text-xs font-bold text-[#0E532B]">
            {isLoading ? '—' : formatCurrency(totalRevenue)}
          </span>
          <SelectPill
            ariaLabel="dashboard.salesReportPeriod"
            value={period}
            options={['This Week', 'This Month', 'This Year']}
            onChange={(nextPeriod) => {
              setHoveredDay(null)
              onPeriodChange(nextPeriod)
            }}
          />
        </div>
      </div>
      <div className="relative mt-3 h-56 w-full overflow-hidden">
        {isLoading && (
          <p role="status" className="absolute inset-0 z-10 grid place-items-center bg-white/70 text-sm font-semibold text-slate-500">
            {t('dashboard.loadingSalesReport')}
          </p>
        )}
        <svg
          viewBox="0 0 560 220"
          preserveAspectRatio="none"
          role="img"
          aria-label={t('dashboard.salesChartDescription')}
          className={`h-full w-full ${isLoading ? 'opacity-40' : ''}`}
        >
          <defs>
            <linearGradient id="sales-green-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#1E8E3E" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#1E8E3E" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="sales-blue-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#0B4B8C" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#0B4B8C" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {revenueAxis.ticks.map((value, index) => {
            const y = chart.top + (index / 4) * (chart.bottom - chart.top)
            return (
              <g key={`revenue-axis-${index}`}>
                <line
                  x1={chart.left}
                  x2={chart.right}
                  y1={y}
                  y2={y}
                  stroke="#E9EFEB"
                  strokeDasharray={index === 4 ? undefined : '3 5'}
                />
                <text x={chart.left - 10} y={y + 4} textAnchor="end" className="fill-gray-400" fontSize="10">
                  {index === 0 && value === 0 ? '0 ETB' : `${formatCurrency(value)}`}
                </text>
              </g>
            )
          })}
          <path d={getAreaPath(orderPoints, chart.bottom)} fill="url(#sales-blue-area)" />
          <path d={getAreaPath(revenuePoints, chart.bottom)} fill="url(#sales-green-area)" />
          <path d={revenuePath} fill="none" stroke="#1E8E3E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d={orderPath} fill="none" stroke="#0B4B8C" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {days.map((day, index) => (
            <g key={day.date}>
              <circle cx={revenuePoints[index].x} cy={revenuePoints[index].y} r="3.5" fill="white" stroke="#1E8E3E" strokeWidth="2" />
              <circle cx={orderPoints[index].x} cy={orderPoints[index].y} r="3.5" fill="white" stroke="#0B4B8C" strokeWidth="2" />
              {(period !== 'This Month' || index % Math.ceil(days.length / 7) === 0 || index === days.length - 1) && (
                <text
                  x={revenuePoints[index].x}
                  y={chart.bottom + 24}
                  textAnchor="middle"
                  className="fill-gray-500"
                  fontSize="10"
                >
                  {formatDayLabel(day.date)}
                </text>
              )}
            </g>
          ))}
          <rect
            x={chart.left}
            y={chart.top}
            width={chart.right - chart.left}
            height={chart.bottom - chart.top}
            fill="transparent"
            onMouseMove={updateHoveredDay}
            onMouseLeave={() => setHoveredDay(null)}
            onFocus={() => setHoveredDay(activeIndex)}
            tabIndex="0"
            aria-label={t('dashboard.salesChartHover')}
          />
          {hoveredDay !== null && activeDay && (
            <g pointerEvents="none">
              <line
                x1={activePoint.x}
                x2={activePoint.x}
                y1={chart.top}
                y2={chart.bottom}
                stroke="#A8B5C4"
                strokeDasharray="4 5"
              />
              <g transform={`translate(${tooltipX} ${tooltipY})`}>
                <rect width="146" height="48" rx="9" fill="#072916" />
                <text x="10" y="16" fill="white" fontSize="10" fontWeight="600">
                  {formatTooltipDate(activeDay.date)}
                </text>
                <text x="10" y="33" fill="#B9DDBF" fontSize="10">
                  {formatCurrency(activeDay.revenue)} · {Number(activeDay.orders) || 0} {t('orders').toLowerCase()}
                </text>
              </g>
            </g>
          )}
        </svg>
      </div>
    </article>
  )
}

function TopSellingProducts({ products }) {
  const { t } = useLanguage()
  const [itemsPerPage, setItemsPerPage] = useState(4)
  const visibleProducts = products.slice(0, itemsPerPage)

  return (
    <article className="flex h-full flex-col rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
      <div>
        <h2 className="text-base font-bold text-[#0E532B]">{t('topSellingProducts')}</h2>
        <p className="mt-1 text-xs text-gray-500">{t('mostPurchasedThisWeek')}</p>
      </div>
      {visibleProducts.length ? (
        <ol className="mt-4 flex-1 divide-y divide-gray-100">
          {visibleProducts.map((product, index) => (
            <li key={product.id} className="flex items-center gap-2.5 py-3 first:pt-1">
              <span className="text-[11px] font-semibold text-gray-400">{`${String(index + 1).padStart(2, '0')}.`}</span>
              <ImageWithFallback
                src={product.image}
                alt={product.name}
                className="h-9 w-9 shrink-0 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-gray-800">{product.name}</p>
                <p className="mt-0.5 text-[10px] text-gray-500">
                  {Number(product.itemsSold).toLocaleString()} {t('dashboard.itemsSold')}
                </p>
              </div>
              <Link
                to="/admin/products"
                aria-label={`${t('dashboard.detailsFor')} ${product.name}`}
                className="shrink-0 rounded-full border border-[#0B4B8C]/30 px-2 py-1 text-[10px] font-semibold text-[#0B4B8C] transition hover:bg-[#0B4B8C] hover:text-white"
              >
                {t('details')}
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-4 flex-1 rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">
          {t('dashboard.noProductSales')}
        </p>
      )}
      <div className="mt-2 flex justify-end">
        <SelectPill
          ariaLabel="dashboard.topProductsPerPage"
          value={`Items per page: ${itemsPerPage}`}
          options={['Items per page: 4', 'Items per page: 8']}
          onChange={(value) => setItemsPerPage(Number(value.match(/\d+/)?.[0] || 4))}
        />
      </div>
    </article>
  )
}

function OrderSummary({ counts }) {
  const { t } = useLanguage()
  const radius = 58
  const circumference = 2 * Math.PI * radius
  const total = orderStatuses.reduce((sum, status) => sum + (Number(counts[status]) || 0), 0)
  const segments = orderStatuses.map((status) => ({
    status,
    value: Number(counts[status]) || 0,
    color: statusColors[status],
  }))
  const chartSegments = segments.reduce((result, segment) => {
    const previousSegment = result[result.length - 1]
    const length = total ? (segment.value / total) * circumference : 0
    return [
      ...result,
      {
        ...segment,
        length,
        offset: previousSegment ? previousSegment.offset + previousSegment.length : 0,
      },
    ]
  }, [])

  return (
    <article className="flex h-full flex-col rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
      <div>
        <h2 className="text-base font-bold text-[#0E532B]">{t('orderSummary')}</h2>
        <p className="mt-1 text-xs text-gray-500">{t('currentOrderStatus')}</p>
      </div>
      <div className="my-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px]">
        {segments.map((segment) => (
          <span key={segment.status} className="inline-flex items-center gap-1.5 whitespace-nowrap text-gray-600">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: segment.color }} />
            {statusNames[segment.status]} {total ? Math.round((segment.value / total) * 100) : 0}%
          </span>
        ))}
      </div>
      <div className="flex justify-center">
        <svg
          viewBox="0 0 160 160"
          role="img"
          aria-label={t('dashboard.orderSummaryChartDescription')}
          className="mx-auto h-40 w-40 shrink-0"
        >
          <circle cx="80" cy="80" r={radius} fill="none" stroke="#F1F5F2" strokeWidth="22" />
          {chartSegments.map((segment) => (
            <circle
              key={segment.status}
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={segment.color}
              strokeWidth="22"
              strokeDasharray={`${segment.length} ${circumference}`}
              strokeDashoffset={-segment.offset}
              transform="rotate(-90 80 80)"
            />
          ))}
          <text x="80" y="68" textAnchor="middle" className="fill-gray-400" fontSize="11">
            {t('dashboard.totalOrdersCenter')}
          </text>
          <text x="80" y="96" textAnchor="middle" className="fill-gray-800 text-2xl font-bold">
            {total.toLocaleString()}
          </text>
        </svg>
      </div>
    </article>
  )
}

function RecentOrders({ orders }) {
  const { t } = useLanguage()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [period, setPeriod] = useState('This Week')
  const [itemsPerPage, setItemsPerPage] = useState(7)
  const [page, setPage] = useState(1)
  const filteredOrders = orders.filter((order) => (
    (statusFilter === 'ALL' || order.orderStatus === statusFilter) &&
    isInPeriod(order.createdAt, period)
  ))
  const pageCount = Math.max(1, Math.ceil(filteredOrders.length / itemsPerPage))
  const currentPage = Math.min(page, pageCount)
  const pageOrders = filteredOrders.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  const changeFilter = (setter) => (value) => {
    setter(value)
    setPage(1)
  }

  return (
    <article id="recent-orders" className="rounded-2xl border border-gray-100 bg-white shadow-sm lg:col-span-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-4 sm:px-5">
        <div>
          <h2 className="text-base font-bold text-[#0E532B]">{t('recentOrders')}</h2>
          <p className="mt-1 text-xs text-gray-500">{t('latestGroceryPurchases')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <SelectPill
            ariaLabel="dashboard.filterOrders"
            value={statusFilter}
            options={['ALL', ...orderStatuses]}
            onChange={changeFilter(setStatusFilter)}
          />
          <SelectPill
            ariaLabel="dashboard.recentOrdersPeriod"
            value={period}
            options={['This Week', 'Last Week', 'This Month']}
            green
            onChange={changeFilter(setPeriod)}
          />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-left text-xs">
          <thead className="bg-gray-50 text-[10px] uppercase tracking-wider text-[#0E532B]/75">
            <tr>
              <th scope="col" className="px-3 py-3 font-semibold">{t('orderId')}</th>
              <th scope="col" className="px-3 py-3 font-semibold">{t('customerName')}</th>
              <th scope="col" className="px-3 py-3 font-semibold">{t('product')}</th>
              <th scope="col" className="px-3 py-3 font-semibold">{t('amount')}</th>
              <th scope="col" className="px-3 py-3 font-semibold">{t('status')}</th>
              <th scope="col" className="px-3 py-3 font-semibold">{t('action')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {pageOrders.map((order, index) => {
              const customerName = order.customer?.fullName || '—'
              return (
                <tr key={order.id} className="transition hover:bg-gray-50/70">
                  <td className="whitespace-nowrap px-3 py-3 font-semibold text-[#0B4B8C]">{order.orderCode}</td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <span className="inline-flex items-center gap-2 text-gray-700">
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[9px] font-bold ${avatarTones[index % avatarTones.length]}`}>
                        {initials(customerName)}
                      </span>
                      {customerName}
                    </span>
                  </td>
                  <td className="max-w-[170px] truncate px-3 py-3 text-gray-600">
                    {(order.items || []).map((item) => item.name).join(', ') || '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-semibold text-[#0E532B]">{formatCurrency(order.total)}</td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusTones[order.orderStatus] || 'bg-gray-100 text-gray-600'}`}>
                      {statusNames[order.orderStatus] || order.orderStatus}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <Link
                      to="/admin/orders"
                      aria-label={`${t('dashboard.viewOrder')} ${order.orderCode}`}
                      className="inline-flex rounded-md border border-[#0B4B8C]/30 p-1.5 text-[#0B4B8C] transition hover:bg-[#0B4B8C] hover:text-white"
                    >
                      <Eye aria-hidden="true" size={15} />
                    </Link>
                  </td>
                </tr>
              )
            })}
            {pageOrders.length === 0 && (
              <tr>
                <td colSpan="6" className="px-5 py-10 text-center text-sm text-gray-500">
                  {t('dashboard.noOrdersMatchFilter')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-4 py-3 sm:px-5">
        <SelectPill
          ariaLabel="dashboard.ordersPerPage"
          value={`Items per page: ${itemsPerPage}`}
          options={['Items per page: 7', 'Items per page: 14']}
          onChange={(value) => changeFilter(setItemsPerPage)(Number(value.match(/\d+/)?.[0] || 7))}
        />
        <div className="flex items-center gap-1 text-xs text-gray-500">
          <span className="mr-2">
            {filteredOrders.length ? `${(currentPage - 1) * itemsPerPage + 1} - ${Math.min(currentPage * itemsPerPage, filteredOrders.length)}` : '0'} {t('common.of')} {filteredOrders.length}
          </span>
          <button
            type="button"
            aria-label={t('dashboard.previousPage')}
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
            className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:text-gray-300"
          >
            <ChevronLeft aria-hidden="true" size={16} />
          </button>
          <button
            type="button"
            aria-label={t('dashboard.nextPage')}
            disabled={currentPage >= pageCount}
            onClick={() => setPage(currentPage + 1)}
            className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:text-gray-300"
          >
            <ChevronRight aria-hidden="true" size={16} />
          </button>
        </div>
      </div>
    </article>
  )
}

function TransactionHistory({ transactions }) {
  const { t } = useLanguage()
  const [itemsPerPage, setItemsPerPage] = useState(8)
  const visibleTransactions = transactions.slice(0, itemsPerPage)

  return (
    <article className="flex min-h-[440px] flex-col rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5 lg:col-span-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#0E532B]">{t('transactionHistory')}</h2>
        <Link
          to="/admin/payments"
          className="rounded-full border border-[#0B4B8C]/30 px-3 py-1 text-[10px] font-semibold text-[#0B4B8C] transition hover:bg-[#0B4B8C] hover:text-white"
        >
          {t('details')}
        </Link>
      </div>
      {visibleTransactions.length ? (
        <ul className="mt-3 min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto">
          {visibleTransactions.map((transaction, index) => {
            const method = paymentMethods[transaction.method] || paymentMethods.COD
            const Icon = method.icon
            return (
              <li key={transaction.id} className="flex items-center gap-3 py-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${method.tone}`}>
                  <Icon aria-hidden="true" size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-gray-800">{method.label}</p>
                  <p className="mt-1 truncate text-[10px] text-gray-500">
                    {transaction.order?.orderCode || transaction.txnCode} · {new Date(transaction.createdAt).toLocaleString()}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-[#1E8E3E]">
                  +{formatCurrency(transaction.amount)}
                </span>
                {index === 0 && <span className="sr-only">{t('dashboard.mostRecentTransaction')}</span>}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-4 flex-1 rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">
          {t('dashboard.noTransactionRecords')}
        </p>
      )}
      <div className="mt-2 flex justify-end border-t border-gray-100 pt-3">
        <SelectPill
          ariaLabel="dashboard.transactionsPerPage"
          value={`Items per page: ${itemsPerPage}`}
          options={['Items per page: 8', 'Items per page: 16']}
          onChange={(value) => setItemsPerPage(Number(value.match(/\d+/)?.[0] || 8))}
        />
      </div>
    </article>
  )
}

function Dashboard() {
  const { t } = useLanguage()
  const toast = useToast()
  const [data, setData] = useState(null)
  const [report, setReport] = useState(null)
  const [salesPeriod, setSalesPeriod] = useState('This Week')
  const [salesStats, setSalesStats] = useState([])
  const [isSalesReportLoading, setIsSalesReportLoading] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([adminApi.dashboard(), adminApi.weeklyRevenue()])
      .then(([dashboardResponse, revenueResponse]) => {
        if (!active) return
        setData(dashboardResponse.data)
        setReport(revenueResponse.data)
      })
      .catch((error) => {
        if (active) {
          toast.error(getApiErrorMessage(error, 'Could not load dashboard data.'))
        }
      })
    return () => {
      active = false
    }
  }, [toast])

  const handleSalesPeriodChange = (nextPeriod) => {
    setSalesPeriod(nextPeriod)
    if (nextPeriod === 'This Week') {
      setIsSalesReportLoading(false)
      return
    }
    setSalesStats([])
    setIsSalesReportLoading(true)
  }

  useEffect(() => {
    if (salesPeriod === 'This Week') return undefined

    let active = true
    const period = salesPeriod === 'This Month' ? 'month' : 'year'
    adminApi.weeklyRevenue(period)
      .then(({ data: salesReport }) => {
        if (active) setSalesStats(salesReport.stats || [])
      })
      .catch((error) => {
        if (active) toast.error(getApiErrorMessage(error, 'Could not load the sales report.'))
      })
      .finally(() => {
        if (active) setIsSalesReportLoading(false)
      })
    return () => {
      active = false
    }
  }, [salesPeriod, toast])

  const kpis = data?.kpis
  const stats = report?.stats || []
  const previous = report?.previousPeriod || {}
  const growth = (current, before) => (before > 0 ? ((current - before) / before) * 100 : 0)
  const currentRevenue = stats.reduce((sum, day) => sum + Number(day.revenue || 0), 0)
  const currentOrders = stats.reduce((sum, day) => sum + Number(day.orders || 0), 0)
  const currentCustomers = stats.reduce((sum, day) => sum + Number(day.newCustomers || 0), 0)
  const currentPending = stats.reduce((sum, day) => sum + Number(day.pendingOrders || 0), 0)
  const cards = [
    {
      titleKey: 'dashboard.totalRevenue',
      value: kpis ? formatCurrency(kpis.revenue) : '—',
      change: growth(currentRevenue, Number(previous.revenue || 0)),
      values: stats.map((day) => Number(day.revenue) || 0),
      color: '#1E8E3E',
      to: '/admin/payments',
    },
    {
      titleKey: 'dashboard.totalOrders',
      value: kpis ? Number(kpis.orders).toLocaleString() : '—',
      change: growth(currentOrders, Number(previous.orders || 0)),
      values: stats.map((day) => Number(day.orders) || 0),
      color: '#1E8E3E',
      to: '/admin/orders',
    },
    {
      titleKey: 'dashboard.totalNewCustomer',
      value: kpis ? Number(kpis.customers).toLocaleString() : '—',
      change: growth(currentCustomers, Number(previous.newCustomers || 0)),
      values: stats.map((day) => Number(day.newCustomers) || 0),
      color: '#F04E00',
      to: '/admin/customers',
    },
    {
      titleKey: 'dashboard.pendingOrders',
      value: kpis ? Number(kpis.pendingOrders).toLocaleString() : '—',
      change: growth(currentPending, Number(previous.pendingOrders || 0)),
      values: stats.map((day) => Number(day.pendingOrders) || 0),
      color: '#0B4B8C',
      inverse: true,
      to: '/admin/orders',
    },
  ]

  return (
    <div>
      <section
        aria-label={t('dashboard.keyPerformanceIndicators')}
        className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {cards.map((item) => (
          <SparklineCard key={item.titleKey} item={item} />
        ))}
      </section>

      <section aria-label="COD cash reconciliation" className="mb-5 grid gap-4 sm:grid-cols-2">
        <Link
          to="/admin/orders?status=all"
          className="rounded-2xl border border-amber-100 bg-amber-50 p-4 transition hover:border-amber-300"
        >
          <p className="text-sm font-semibold text-amber-900">COD Cash Pending Collection</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-950">
            {formatCurrency(data?.codReconciliation?.pendingCollection || 0)}
          </p>
        </Link>
        <Link
          to="/admin/orders?status=delivered"
          className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4 transition hover:border-emerald-300"
        >
          <p className="text-sm font-semibold text-emerald-900">COD Cash Collected</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-950">
            {formatCurrency(data?.codReconciliation?.collected || 0)}
          </p>
        </Link>
      </section>

      <section
        aria-label={t('dashboard.analytics')}
        className="mb-5 grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12"
      >
        <div className="lg:col-span-5 xl:col-span-6">
          <SalesReport
            stats={salesPeriod === 'This Week' ? stats : salesStats}
            period={salesPeriod}
            onPeriodChange={handleSalesPeriodChange}
            isLoading={isSalesReportLoading}
          />
        </div>
        <div className="lg:col-span-4 xl:col-span-3">
          <TopSellingProducts products={data?.topSellingProducts || []} />
        </div>
        <div className="lg:col-span-3">
          <OrderSummary counts={data?.orderStatusCounts || {}} />
        </div>
      </section>

      <section
        aria-label={t('dashboard.ordersAndTransactions')}
        className="grid grid-cols-1 gap-5 lg:grid-cols-12"
      >
        <RecentOrders orders={data?.recentOrders || []} />
        <TransactionHistory transactions={data?.recentTransactions || []} />
      </section>
    </div>
  )
}

export default Dashboard
