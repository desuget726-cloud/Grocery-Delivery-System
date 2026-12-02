import {
  Check,
  Bike,
  Banknote,
  CalendarDays,
  CreditCard,
  Eye,
  MapPin,
  PackageCheck,
  Phone,
  Search,
  ShoppingBasket,
  Truck,
  UserRound,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AdminPageHeader, Modal } from '../../components/admin/AdminUI.jsx'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { logAuditEvent } from '../../services/auditLog.js'
import { deliveryStaff as deliveryStaffApi, getApiErrorMessage, orders as ordersApi } from '../../services/api.js'
import formatCurrency from '../../utils/formatCurrency.js'

const statusTabs = [
  { label: 'All', value: 'all' },
  { label: 'Placed', value: 'placed' },
  { label: 'Processing', value: 'processing' },
  { label: 'On The Way', value: 'on_the_way' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Canceled', value: 'canceled' },
]

const statusColors = {
  Placed: 'bg-orange-50 text-[#F04E00]',
  Confirm: 'bg-blue-50 text-[#0B4B8C]',
  Preparing: 'bg-blue-50 text-[#0B4B8C]',
  Packed: 'bg-blue-50 text-[#0B4B8C]',
  'On The Way': 'bg-blue-50 text-[#0B4B8C]',
  Delivered: 'bg-blue-50 text-[#0B4B8C]',
  Canceled: 'bg-orange-50 text-[#F04E00]',
}

const orderStatusLabels = {
  PLACED: 'Placed',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  PACKED: 'Packed',
  OUT_FOR_DELIVERY: 'On The Way',
  DELIVERED: 'Delivered',
  CANCELED: 'Canceled',
}
const orderStatusFilterKeys = {
  PLACED: 'placed',
  CONFIRMED: 'processing',
  PREPARING: 'processing',
  PACKED: 'processing',
  OUT_FOR_DELIVERY: 'on_the_way',
  DELIVERED: 'delivered',
  CANCELED: 'canceled',
}
const assignableOrderStatuses = new Set(['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED'])
const orderStatusOptions = [
  { value: 'PLACED', label: 'Placed' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'PREPARING', label: 'Preparing' },
  { value: 'PACKED', label: 'Packed' },
  { value: 'OUT_FOR_DELIVERY', label: 'On The Way' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELED', label: 'Canceled' },
]

function normalizeAdminOrder(order) {
  return {
    ...order,
    deliveryStaff: order.rider?.id || '',
    deliveryStaffName: order.rider?.fullName || '',
    customerPhone: order.customerPhone || order.address?.phone || '',
    deliveryAddress: [order.deliveryZone, order.deliveryStreet].filter(Boolean).join(', '),
    status: orderStatusLabels[order.orderStatus] || order.status,
  }
}

function isCodOrder(order) {
  return order.paymentMethod === 'COD' || String(order.paymentMethod || '').toLowerCase().includes('cash')
}

function RiderAssignmentModal({ order, riders, isSaving, onClose, onAssign, onUnassign, onAddRider }) {
  const { t } = useLanguage()

  return (
    <Modal
      title={`Rider assignment · ${order.id}`}
      onClose={onClose}
      size="max-w-lg"
    >
      <div className="space-y-4">
        <div>
          <p className="text-sm font-semibold text-slate-800">
            {order.deliveryStaffName ? 'Currently assigned' : 'No rider assigned'}
          </p>
          {order.deliveryStaffName && (
            <p className="mt-1 text-sm text-slate-500">{order.deliveryStaffName}</p>
          )}
          {order.orderStatus === 'DELIVERED' && (
            <p className="mt-1 text-xs text-slate-500">
              Delivered order · rider assignment can be overridden
            </p>
          )}
        </div>

        <div className="max-h-72 space-y-2 overflow-y-auto">
          {riders.length ? riders.map((rider) => {
            const isCurrent = rider.id === order.deliveryStaff
            return (
              <button
                key={rider.id}
                type="button"
                disabled={isSaving || isCurrent}
                aria-pressed={isCurrent}
                onClick={() => onAssign(rider.id)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-gray-200 px-3.5 py-3 text-left transition hover:border-[#1E8E3E] hover:bg-emerald-50/50 disabled:cursor-default disabled:bg-emerald-50/60"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-800">{rider.name}</span>
                  <span className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Phone aria-hidden="true" size={12} />
                    {rider.phone || 'Phone not listed'}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                    {t('common.active')}
                  </span>
                  {isCurrent && <Check aria-label="Currently assigned" size={16} className="text-[#1E8E3E]" />}
                </span>
              </button>
            )
          }) : (
            <p className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-sm text-slate-500">
              No active delivery riders are available.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
          {order.deliveryStaff ? (
            <button
              type="button"
              disabled={isSaving}
              onClick={onUnassign}
              className="rounded-lg px-3 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Unassign Rider
            </button>
          ) : <span />}
          <button
            type="button"
            onClick={onAddRider}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E532B] px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-[#1E8E3E]"
          >
            + Add New Rider
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Orders() {
  const { t } = useLanguage()
  const toast = useToast()
  const navigate = useNavigate()
  const [orders, setOrders] = useState([])
  const [riders, setRiders] = useState([])
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [unassignedOnly, setUnassignedOnly] = useState(false)
  const [selectedOrderId, setSelectedOrderId] = useState(null)
  const [riderAssignmentOrderId, setRiderAssignmentOrderId] = useState(null)
  const [isSavingRiderAssignment, setIsSavingRiderAssignment] = useState(false)
  const [isCollectingOrderId, setIsCollectingOrderId] = useState(null)
  const [codFilter, setCodFilter] = useState('')
  const requestedStatus = searchParams.get('status') ?? 'all'
  const selectedStatus = statusTabs.some(({ value }) => value === requestedStatus)
    ? requestedStatus
    : 'all'

  useEffect(() => {
    let active = true
    Promise.all([ordersApi.getAll(), deliveryStaffApi.getAll({ status: 'ACTIVE' })])
      .then(([nextOrders, staffResponse]) => {
        if (!active) return
        setOrders(nextOrders.map(normalizeAdminOrder))
        setRiders((staffResponse.data.users || []).map((rider) => ({
          id: rider.id,
          name: rider.fullName,
          phone: rider.phone || '',
          status: rider.status,
          available: true,
        })))
      })
      .catch((error) => toast.error(getApiErrorMessage(error, 'Could not load orders and delivery staff.')))
    return () => {
      active = false
    }
  }, [toast])

  const todayCount = orders.filter(
    (order) => new Date(order.date).toDateString() === new Date().toDateString(),
  ).length
  const unassignedCount = orders.filter((order) => !order.deliveryStaff).length
  const searchText = search.trim().toLowerCase()
  const searchDigits = search.replace(/\D/g, '')

  const filteredOrders = useMemo(
    () =>
      [...orders]
        .filter((order) => {
          if (selectedStatus === 'all') return true
          return orderStatusFilterKeys[order.orderStatus] === selectedStatus
        })
        .filter((order) => {
          if (!codFilter) return true
          if (!isCodOrder(order)) return false
          return codFilter === 'pending'
            ? order.paymentStatus !== 'PAID' && !['DELIVERED', 'CANCELED'].includes(order.orderStatus)
            : order.paymentStatus === 'PAID' && order.orderStatus === 'DELIVERED'
        })
        .filter((order) => !unassignedOnly || !order.deliveryStaff)
        .filter((order) => {
          if (!searchText) return true

          const phoneDigits = order.customerPhone.replace(/\D/g, '')
          const localPhoneDigits = phoneDigits.startsWith('251')
            ? `0${phoneDigits.slice(3)}`
            : phoneDigits
          return (
            order.id.toLowerCase().includes(searchText) ||
            order.customerName.toLowerCase().includes(searchText) ||
            (searchDigits.length > 0 &&
              (phoneDigits.includes(searchDigits) ||
                localPhoneDigits.includes(searchDigits)))
          )
        })
        .sort((first, second) => new Date(second.date) - new Date(first.date)),
    [codFilter, orders, searchDigits, searchText, selectedStatus, unassignedOnly],
  )

  const selectedOrder = orders.find((order) => order.id === selectedOrderId)
  const codCashPending = orders
    .filter((order) => isCodOrder(order) && order.paymentStatus !== 'PAID' && !['DELIVERED', 'CANCELED'].includes(order.orderStatus))
    .reduce((sum, order) => sum + Number(order.total || 0), 0)
  const codCashCollected = orders
    .filter((order) => isCodOrder(order) && order.paymentStatus === 'PAID' && order.orderStatus === 'DELIVERED')
    .reduce((sum, order) => sum + Number(order.total || 0), 0)

  const updateOrder = async (orderId, update) => {
    const order = orders.find((item) => item.id === orderId)
    if (!order) {
      toast.error('The selected order could not be found.')
      return false
    }
    try {
      let updatedOrder
      if ('deliveryStaff' in update) {
        const { data } = await ordersApi.assignRider(orderId, update.deliveryStaff)
        updatedOrder = data.order
      } else if (update.collectCash) {
        setIsCollectingOrderId(orderId)
        const { data } = await ordersApi.collectCodCash(orderId)
        updatedOrder = data.order
      } else if ('status' in update) {
        const { data } = await ordersApi.updateStatus(orderId, update.status)
        updatedOrder = data.order
      }
      if (updatedOrder) {
        const normalized = normalizeAdminOrder({ ...order, ...updatedOrder })
        setOrders((current) => current.map((item) => item.id === orderId ? { ...item, ...normalized } : item))
      }
    } catch (error) {
      if (update.collectCash) setIsCollectingOrderId(null)
      toast.error(getApiErrorMessage(error, 'Could not update this order.'))
      return false
    }
    if ('deliveryStaff' in update) {
      const rider = riders.find((item) => item.id === update.deliveryStaff)
      logAuditEvent({
        action: 'Assigned delivery staff',
        category: 'Administration',
        resource: order.id,
        details: rider
          ? `${order.deliveryStaffName || 'Unassigned'} -> ${rider.name}`
          : 'Rider unassigned',
      })
      toast.success(rider ? `${rider.name} assigned to ${order.id}.` : `${order.id} is now unassigned.`)
    } else if ('status' in update) {
      logAuditEvent({
        action: 'Updated order status',
        category: 'Administration',
        resource: order.id,
        details: `${order.status} to ${update.status}`,
      })
      toast.success(`${order.id} status updated to ${update.status}.`)
    } else if (update.collectCash) {
      logAuditEvent({
        action: 'Collected COD cash',
        category: 'Administration',
        resource: order.id,
        details: `Collected ${formatCurrency(order.total)} and marked the order delivered.`,
      })
      toast.success(`Cash collected and ${order.id} marked delivered.`)
    }
    if (update.collectCash) setIsCollectingOrderId(null)
    return true
  }

  const saveRiderAssignment = async (riderId) => {
    if (!riderAssignmentOrderId) return
    setIsSavingRiderAssignment(true)
    let saved
    try {
      saved = await updateOrder(riderAssignmentOrderId, { deliveryStaff: riderId })
    } finally {
      setIsSavingRiderAssignment(false)
    }
    if (saved) setRiderAssignmentOrderId(null)
  }

  const openAddRider = () => {
    setRiderAssignmentOrderId(null)
    navigate('/admin/delivery-staff', { state: { quickCreateAction: 'add-rider' } })
  }

  const selectStatus = (status) => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('status', status)
    setSearchParams(nextParams)
  }

  const toggleUnassigned = () => setUnassignedOnly((current) => !current)

  return (
    <div>
      <AdminPageHeader
        title={t('orders')}
        description={t('orders.ordersDescription')}
      />

      <section className="mb-6 rounded-2xl bg-gradient-to-r from-[#0E532B] to-[#1E8E3E] p-5 text-white">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard
            label={t('totalOrders')}
            value={orders.length}
            icon={ShoppingBasket}
            iconClass="bg-[#1E8E3E] text-white"
          />
          <button
            type="button"
            aria-pressed={unassignedOnly}
            onClick={toggleUnassigned}
            className={`rounded-xl bg-white p-4 text-left text-slate-900 transition hover:-translate-y-0.5 hover:shadow-md ${
              unassignedOnly ? 'ring-2 ring-[#F04E00]' : ''
            }`}
          >
            <SummaryCardContent
              label={t('orders.unassignedOrders')}
              value={unassignedCount}
              icon={UserRound}
              iconClass="bg-[#F04E00] text-white"
            />
          </button>
          <SummaryCard
            label={t('orders.todaysOrders')}
            value={todayCount}
            icon={CalendarDays}
            iconClass="bg-blue-600 text-white"
          />
          <SummaryCard
            label={t('orders.activeRiders')}
            value={riders.filter((rider) => rider.available).length}
            icon={Bike}
            iconClass="bg-[#F04E00] text-white"
            detail={t('orders.availableDeliveryStaff')}
          />
        </div>
      </section>

      <section aria-label="COD cash reconciliation" className="mb-6 grid gap-4 sm:grid-cols-2">
        <button
          type="button"
          aria-pressed={codFilter === 'pending'}
          onClick={() => setCodFilter((current) => current === 'pending' ? '' : 'pending')}
          className={`rounded-xl border bg-white p-4 text-left transition hover:shadow-md ${codFilter === 'pending' ? 'border-amber-400 ring-2 ring-amber-200' : 'border-amber-100'}`}
        >
          <SummaryCardContent
            label="COD Cash Pending Collection"
            value={formatCurrency(codCashPending)}
            icon={CreditCard}
            iconClass="bg-amber-100 text-amber-800"
          />
        </button>
        <button
          type="button"
          aria-pressed={codFilter === 'collected'}
          onClick={() => setCodFilter((current) => current === 'collected' ? '' : 'collected')}
          className={`rounded-xl border bg-white p-4 text-left transition hover:shadow-md ${codFilter === 'collected' ? 'border-emerald-400 ring-2 ring-emerald-200' : 'border-emerald-100'}`}
        >
          <SummaryCardContent
            label="COD Cash Collected"
            value={formatCurrency(codCashCollected)}
            icon={Banknote}
            iconClass="bg-emerald-100 text-emerald-800"
          />
        </button>
      </section>

      <section className="mb-4 space-y-3">
        <div className="flex flex-wrap gap-2" aria-label={t('orders.filterOrdersByStatus')}>
          {statusTabs.map(({ label, value }) => {
            const count =
              value === 'all'
                ? orders.length
                : orders.filter(
                    (order) => orderStatusFilterKeys[order.orderStatus] === value,
                  ).length
            const active = selectedStatus === value

            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => selectStatus(value)}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? 'bg-[#1E8E3E] text-white shadow-sm'
                    : 'bg-white text-slate-600 ring-1 ring-gray-200 hover:text-[#0E532B]'
                }`}
              >
                {t(label)}
                <span className="ml-1.5 opacity-75">{count}</span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block flex-1">
            <Search
              aria-hidden="true"
              size={17}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('orders.searchOrdersPlaceholder')}
              aria-label={t('orders.searchOrdersLabel')}
              className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-[#1E8E3E] focus:ring-2 focus:ring-[#1E8E3E]/15"
            />
          </label>
          <button
            type="button"
            aria-pressed={unassignedOnly}
            onClick={toggleUnassigned}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition ${
              unassignedOnly
                ? 'border-[#F04E00] bg-orange-50 text-[#C54100]'
                : 'border-gray-200 bg-white text-slate-600 hover:border-[#1E8E3E] hover:text-[#0E532B]'
            }`}
          >
            <Users aria-hidden="true" size={16} />
            {t('orders.unassignedOnly')}
            {unassignedOnly && <span className="text-xs">{t('orders.on')}</span>}
          </button>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] text-left text-sm">
            <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-[#0E532B]/75">
              <tr>
                <th scope="col" className="px-4 py-3.5 font-semibold">{t('orderId')}</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">{t('common.customer')}</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">{t('common.dateTime')}</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">{t('common.items')}</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">{t('common.totalEtb')}</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">{t('common.deliveryRider')}</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">{t('status')}</th>
                <th scope="col" className="px-4 py-3.5 text-right font-semibold">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredOrders.map((order) => (
                <tr key={order.id} className="transition-colors hover:bg-emerald-50/30">
                  <td className="whitespace-nowrap px-4 py-4 font-bold text-[#0E532B]">
                    {order.id}
                  </td>
                  <td className="px-4 py-4">
                    <p className="whitespace-nowrap font-semibold text-slate-800">
                      {order.customerName}
                    </p>
                    <p className="mt-1 whitespace-nowrap text-xs text-slate-500">
                      {order.customerPhone}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                    <p>{new Date(order.date).toLocaleDateString('en-ET', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {new Date(order.date).toLocaleTimeString('en-ET', { hour: 'numeric', minute: '2-digit' })}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                    {order.items.reduce((total, item) => total + item.quantity, 0)} {t('common.items')}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 font-semibold text-[#0E532B]">
                    {formatCurrency(order.total)}
                    {isCodOrder(order) && (
                      <span className={`mt-1 block w-fit rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        order.paymentStatus === 'PAID'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {order.paymentStatus === 'PAID' ? 'COD - Paid' : 'COD - Unpaid'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    {assignableOrderStatuses.has(order.orderStatus) ? (
                      <button
                        type="button"
                        aria-label={`${order.orderStatus === 'DELIVERED' ? 'View or override rider for' : 'Assign rider for'} ${order.id}`}
                        onClick={() => setRiderAssignmentOrderId(order.id)}
                        className={`flex min-w-40 items-center gap-2 rounded-lg border px-3 py-2 text-left transition hover:border-[#1E8E3E] hover:bg-emerald-50/60 focus:outline-none focus:ring-2 focus:ring-[#1E8E3E]/20 ${
                          order.deliveryStaff
                            ? 'border-gray-200 bg-white text-slate-700'
                            : 'border-orange-200 bg-orange-50 text-[#C54100]'
                        }`}
                      >
                        <Truck aria-hidden="true" size={15} className="shrink-0 text-[#1E8E3E]" />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold">
                            {order.deliveryStaffName || t('orders.assignRider')}
                          </span>
                          {order.orderStatus === 'DELIVERED' && (
                            <span className="block text-[10px] text-slate-500">View / override</span>
                          )}
                        </span>
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500">
                        {order.deliveryStaffName || 'Unassigned'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <span
                      className={`mb-1.5 inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        statusColors[order.status] ?? 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {t(order.status)}
                    </span>
                    <label className="sr-only" htmlFor={`status-${order.id}`}>
                      {t('orders.updateOrderStatus')} {order.id}
                    </label>
                    <select
                      id={`status-${order.id}`}
                      value={order.orderStatus}
                      onChange={(event) =>
                        updateOrder(order.id, { status: event.target.value })
                      }
                      className="block max-w-36 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-slate-600 outline-none focus:border-[#1E8E3E]"
                    >
                      {orderStatusOptions.filter(({ value }) => value !== 'PACKED' || order.orderStatus === 'PACKED').map(({ value, label }) => (
                        <option key={value} value={value}>
                          {t(label)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-4 text-right">
                    {isCodOrder(order) && order.paymentStatus !== 'PAID' && order.orderStatus === 'OUT_FOR_DELIVERY' && (
                      <button
                        type="button"
                        disabled={isCollectingOrderId === order.id}
                        onClick={() => updateOrder(order.id, { collectCash: true })}
                        className="mb-2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
                      >
                        <Banknote aria-hidden="true" size={14} />
                        {isCollectingOrderId === order.id ? 'Saving…' : 'Collect Cash & Mark Delivered'}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`${t('orders.viewOrderDetails')} ${order.id}`}
                      onClick={() => setSelectedOrderId(order.id)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-emerald-50 hover:text-[#1E8E3E] focus:outline-none focus:ring-2 focus:ring-[#1E8E3E]/30"
                    >
                      <Eye aria-hidden="true" size={18} />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan="8" className="px-5 py-14 text-center">
                    <ShoppingBasket aria-hidden="true" size={30} className="mx-auto text-slate-300" />
                    <p className="mt-3 font-semibold text-slate-700">{t('orders.noOrdersFound')}</p>
                    <p className="mt-1 text-sm text-slate-500">
                      {t('orders.tryDifferentStatusSearchFilter')}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedOrder && (
        <Modal
          title={`${t('common.order')} ${selectedOrder.id}`}
          onClose={() => setSelectedOrderId(null)}
          size="max-w-2xl"
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-emerald-50 p-4">
              <div>
                <p className="font-semibold text-[#0E532B]">{selectedOrder.customerName}</p>
                <a
                  href={`tel:${selectedOrder.customerPhone}`}
                  className="mt-1 inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-[#1E8E3E]"
                >
                  <Phone aria-hidden="true" size={14} />
                  {selectedOrder.customerPhone}
                </a>
              </div>
              <div className="flex flex-col items-end gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    statusColors[selectedOrder.status] ?? 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {t(selectedOrder.status)}
                </span>
                <label className="sr-only" htmlFor={`detail-status-${selectedOrder.id}`}>
                  {t('orders.updateOrderStatus')} {selectedOrder.id}
                </label>
                <select
                  id={`detail-status-${selectedOrder.id}`}
                  value={selectedOrder.orderStatus}
                  onChange={(event) => updateOrder(selectedOrder.id, { status: event.target.value })}
                  className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-slate-600 outline-none focus:border-[#1E8E3E]"
                >
                  {orderStatusOptions.filter(({ value }) => value !== 'PACKED' || selectedOrder.orderStatus === 'PACKED').map(({ value, label }) => (
                    <option key={value} value={value}>{t(label)}</option>
                  ))}
                </select>
              </div>
            </div>

            <section>
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#0E532B]">
                <PackageCheck aria-hidden="true" size={17} className="text-[#1E8E3E]" />
                {t('orders.groceryItems')}
              </h3>
              <ul className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-100">
                {selectedOrder.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-4 px-3 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-slate-800">{item.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {item.unit} · {t('common.quantity')} {item.quantity}
                      </p>
                    </div>
                    <span className="whitespace-nowrap text-sm font-semibold text-slate-700">
                      {formatCurrency(item.price * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex justify-between border-t border-gray-100 pt-3 text-sm">
                <span className="font-semibold text-slate-600">{t('orders.orderTotal')}</span>
                <span className="font-bold text-[#0E532B]">
                  {formatCurrency(selectedOrder.total)}
                </span>
              </div>
            </section>

            <div className="grid gap-4 sm:grid-cols-2">
              <section className="rounded-xl border border-gray-100 p-3">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#0E532B]">
                  <MapPin aria-hidden="true" size={16} className="text-[#1E8E3E]" />
                  {t('orders.deliveryAddress')}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {selectedOrder.deliveryAddress}
                </p>
              </section>
              <section className="rounded-xl border border-gray-100 p-3">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#0E532B]">
                  <CreditCard aria-hidden="true" size={16} className="text-[#1E8E3E]" />
                  {t('orders.paymentMethod')}
                </h3>
                <p className="mt-2 text-sm text-slate-600">
                  {selectedOrder.paymentMethod}
                </p>
                <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                  <CalendarDays aria-hidden="true" size={14} />
                  {new Date(selectedOrder.date).toLocaleString('en-ET')}
                </p>
              </section>
            </div>
          </div>
        </Modal>
      )}
      {orders.find((order) => order.id === riderAssignmentOrderId) && (
        <RiderAssignmentModal
          order={orders.find((order) => order.id === riderAssignmentOrderId)}
          riders={riders.filter((rider) => rider.status === 'ACTIVE')}
          isSaving={isSavingRiderAssignment}
          onClose={() => setRiderAssignmentOrderId(null)}
          onAssign={saveRiderAssignment}
          onUnassign={() => saveRiderAssignment(null)}
          onAddRider={openAddRider}
        />
      )}
    </div>
  )
}

function SummaryCard({ label, value, icon: Icon, iconClass, detail }) {
  return (
    <article className="rounded-xl bg-white p-4 text-slate-900">
      <SummaryCardContent
        label={label}
        value={value}
        icon={Icon}
        iconClass={iconClass}
        detail={detail}
      />
    </article>
  )
}

function SummaryCardContent({ label, value, icon: Icon, iconClass, detail }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <p className="mt-1 text-2xl font-bold tracking-tight text-[#0E532B]">{value}</p>
        {detail && <p className="mt-0.5 text-xs text-slate-500">{detail}</p>}
      </div>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
        <Icon aria-hidden="true" size={20} />
      </span>
    </div>
  )
}

export default Orders
