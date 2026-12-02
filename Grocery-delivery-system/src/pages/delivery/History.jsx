import {
  CheckCircle2,
  CircleDollarSign,
  Download,
  MapPin,
  Printer,
  Wallet,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useDelivery } from '../../context/DeliveryContext.jsx'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { delivery as deliveryApi, getApiErrorMessage } from '../../services/api.js'
import { useToast } from '../../context/ToastContext.jsx'

const filters = ['All', 'Delivered']

function localDateValue(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function csvCell(value) {
  const text = String(value ?? '')
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safeText.replaceAll('"', '""')}"`
}

function History() {
  const toast = useToast()
  const { t } = useLanguage()
  const { user } = useAuth()
  const { completedHistory, loading } = useDelivery()
  const [filter, setFilter] = useState('All')
  const [reportDate, setReportDate] = useState(() => localDateValue())
  const [report, setReport] = useState(null)
  const [reportError, setReportError] = useState(null)
  const [settlementNote, setSettlementNote] = useState('')
  const [submittingSettlement, setSubmittingSettlement] = useState(false)
  const selectedReport = report?.date === reportDate ? report : null
  const reportLoading = !selectedReport && reportError?.date !== reportDate
  const visible = useMemo(
    () => completedHistory.filter((order) => filter === 'All' || order.status === filter),
    [completedHistory, filter],
  )

  useEffect(() => {
    let active = true
    deliveryApi.dailyReport(reportDate)
      .then(({ data }) => {
        if (active) {
          setReport(data)
          setReportError(null)
        }
      })
      .catch((error) => {
        if (active) {
          const message = getApiErrorMessage(error, 'Could not load your daily report.')
          setReportError({ date: reportDate, message })
          toast.error(message)
        }
      })
    return () => {
      active = false
    }
  }, [reportDate, toast])

  const submitSettlement = async () => {
    setSubmittingSettlement(true)
    try {
      await deliveryApi.submitDailySettlement({ date: reportDate, note: settlementNote })
      const { data } = await deliveryApi.dailyReport(reportDate)
      setReport(data)
      setSettlementNote('')
      toast.success('Cash handover submitted.')
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Unable to submit the cash handover request.'))
    } finally {
      setSubmittingSettlement(false)
    }
  }

  const exportReport = () => {
    if (!selectedReport) return
    const rows = [
      ['Order ID', 'Customer', 'Zone', 'Payment Method', 'Amount', 'Status', 'Event Time'],
      ...selectedReport.orders.map((order) => [
        order.orderCode,
        order.customerName,
        order.zone,
        order.paymentMethod,
        Number(order.amount).toFixed(2),
        order.status,
        order.eventAt ? new Date(order.eventAt).toLocaleString() : '',
      ]),
    ]
    const content = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `rider-daily-report-${reportDate}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const earned = completedHistory.reduce(
    (sum, order) => sum + (Number(order.earnings) || Number(order.deliveryFee) || 0),
    0,
  )
  const codCollected = completedHistory
    .filter((order) => order.paymentMethod === 'COD')
    .reduce(
      (sum, order) => sum + (Number(order.cashCollected) || Number(order.total) || 0),
      0,
    )

  return (
    <div className="w-full px-4 py-6 pb-24 sm:px-6 lg:px-10">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .daily-report-print, .daily-report-print * { visibility: visible !important; }
          .daily-report-print { position: absolute; inset: 0; width: 100%; padding: 0 !important; }
          .no-print { display: none !important; }
        }
      `}</style>
      <header>
        <p className="text-sm font-semibold text-[#1E8E3E]">{t('yourCompletedWork')}</p>
        <h1 className="mt-1 text-2xl font-extrabold text-slate-900">{t('deliveryHistory')}</h1>
      </header>

      <section className="daily-report-print mt-6 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-[#1E8E3E]">Daily work & cash handover</p>
            <h2 className="mt-1 text-xl font-extrabold text-slate-900">Rider Daily Report</h2>
            <p className="mt-1 text-sm text-slate-500">
              {user?.fullName || 'Rider'} · Order activity and COD cash collected for the selected date.
            </p>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-600">
              <span>Date</span>
              <input
                type="date"
                value={reportDate}
                max={localDateValue()}
                onChange={(event) => setReportDate(event.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
              <Printer aria-hidden="true" size={16} /> Print
            </button>
            <button type="button" onClick={exportReport} disabled={!selectedReport} className="inline-flex items-center gap-2 rounded-lg border border-[#0B4B8C]/30 px-3 py-2 text-sm font-bold text-[#0B4B8C] hover:bg-sky-50 disabled:opacity-50">
              <Download aria-hidden="true" size={16} /> Export CSV
            </button>
          </div>
        </div>

        {reportLoading ? (
          <p role="status" className="mt-5 text-sm text-slate-500">Loading daily report…</p>
        ) : reportError?.date === reportDate ? (
          <p role="alert" className="mt-5 text-sm text-red-600">{reportError.message}</p>
        ) : selectedReport ? (
          <>
            <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {[
                ['Total Assigned', selectedReport.totals.assigned],
                ['Delivered Today', selectedReport.totals.delivered],
                ['Failed / Issue', selectedReport.totals.failedOrIssueReported],
                ['Canceled', selectedReport.totals.canceled],
                ['COD Collected Today', `${Number(selectedReport.totals.codCollected).toFixed(2)} ETB`],
                ['Online Delivered', selectedReport.totals.onlineDelivered],
              ].map(([label, value]) => (
                <article key={label} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">{label}</p>
                  <p className="mt-1 text-lg font-extrabold text-slate-900">{value}</p>
                </article>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-100 bg-orange-50 p-4">
              <div>
                <p className="text-sm font-bold text-slate-800">Cash-in-hand owed to store</p>
                <p className="mt-0.5 text-xs text-slate-500">Current outstanding COD balance across all delivery days</p>
              </div>
              <p className="text-lg font-extrabold text-[#F04E00]">{Number(selectedReport.codCashHeld).toFixed(2)} ETB</p>
            </div>

            <div className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
              <p className="text-sm font-bold text-slate-800">Active / Unsettled Work</p>
              <div className="mt-3 flex flex-wrap gap-6">
                <p className="text-sm text-slate-600">
                  Unsettled deliveries <strong className="text-slate-900">{selectedReport.unsettled.deliveries}</strong>
                </p>
                <p className="text-sm text-slate-600">
                  Unsettled COD to hand over{' '}
                  <strong className="text-[#F04E00]">{Number(selectedReport.unsettled.codCollected).toFixed(2)} ETB</strong>
                </p>
              </div>
            </div>

            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="border-b border-slate-100 text-xs uppercase text-slate-500">
                  <tr>
                    {['Order ID', 'Customer', 'Zone', 'Payment Method', 'Amount', 'Status', 'Delivered / Attempted Time'].map((heading) => (
                      <th key={heading} scope="col" className="px-3 py-3 font-semibold">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedReport.orders.map((order) => (
                    <tr key={order.id}>
                      <td className="px-3 py-3 font-bold text-[#0B4B8C]">{order.orderCode}</td>
                      <td className="px-3 py-3 text-slate-700">{order.customerName}</td>
                      <td className="px-3 py-3 text-slate-700">{order.zone}</td>
                      <td className="px-3 py-3 text-slate-700">{order.paymentMethod}</td>
                      <td className="px-3 py-3 font-semibold text-slate-800">{Number(order.amount).toFixed(2)} ETB</td>
                      <td className="px-3 py-3 font-semibold text-slate-700">
                        {order.status === 'ISSUE_REPORTED' ? 'Issue reported' : order.status}
                        {order.issueReport && <span className="block max-w-[220px] truncate text-xs font-normal text-slate-500">{order.issueReport}</span>}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {order.eventAt ? new Date(order.eventAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                  {selectedReport.orders.length === 0 && (
                    <tr><td colSpan="7" className="px-3 py-8 text-center text-slate-500">No unsettled orders or unsubmitted attempts recorded for this date.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="no-print mt-5 border-t border-slate-100 pt-5">
              <h3 className="text-sm font-bold text-slate-800">Settled / Submitted Handovers Today</h3>
              {selectedReport.settlements.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No handovers have been submitted for this date.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {selectedReport.settlements.map((settlement) => (
                    <details key={settlement.id} className="rounded-xl border border-slate-200 p-3">
                      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-bold text-slate-800">
                          Batch {settlement.batchNumber} · {settlement.status}
                        </span>
                        <span className="font-bold text-[#F04E00]">{Number(settlement.codAmount).toFixed(2)} ETB</span>
                        <span className="text-xs text-slate-500">
                          Submitted {new Date(settlement.submittedAt).toLocaleString()}
                          {settlement.settledAt ? ` · Settled ${new Date(settlement.settledAt).toLocaleString()}` : ''}
                        </span>
                      </summary>
                      <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-sm">
                        {settlement.orders.map((order) => (
                          <li key={order.id} className="flex flex-wrap justify-between gap-2 py-2">
                            <span className="font-semibold text-[#0B4B8C]">{order.orderCode}</span>
                            <span className="text-slate-600">{order.customerName} · {order.paymentMethod}</span>
                            <span className="font-semibold text-slate-800">{Number(order.amount).toFixed(2)} ETB</span>
                          </li>
                        ))}
                        {settlement.orders.length === 0 && (
                          <li className="py-2 text-slate-500">No delivery details are available for this batch.</li>
                        )}
                      </ul>
                    </details>
                  ))}
                </div>
              )}
            </div>

            <div className="no-print mt-5 border-t border-slate-100 pt-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <label className="min-w-[240px] flex-1 text-sm font-semibold text-slate-700">
                  Rider handover note <span className="font-normal text-slate-400">(optional)</span>
                  <textarea
                    value={settlementNote}
                    onChange={(event) => setSettlementNote(event.target.value)}
                    maxLength={1000}
                    rows={2}
                    placeholder="Add a note for the store admin"
                    className="mt-1 block w-full rounded-lg border border-slate-200 p-3 text-sm font-normal outline-none focus:border-[#1E8E3E] disabled:bg-slate-50"
                  />
                </label>
                <div className="text-right">
                  <button
                    type="button"
                    disabled={submittingSettlement || reportLoading || (
                      Number(selectedReport.unsettled.deliveries) <= 0
                      && Number(selectedReport.unsettled.codCollected) <= 0
                    )}
                    onClick={submitSettlement}
                    className="rounded-xl bg-[#1E8E3E] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#0E532B] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submittingSettlement ? 'Submitting…' : 'Submit Cash Handover'}
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </section>

      <section className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            labelKey: 'totalCompletedTrips',
            value: String(completedHistory.length),
            icon: CheckCircle2,
            tone: 'bg-[#1E8E3E]/10 text-[#1E8E3E]',
          },
          {
            labelKey: 'totalEarned',
            value: `${earned.toFixed(2)} ETB`,
            icon: CircleDollarSign,
            tone: 'bg-[#0E532B]/10 text-[#0E532B]',
          },
          {
            labelKey: 'codCashSettled',
            value: `${codCollected.toFixed(2)} ETB`,
            icon: Wallet,
            tone: 'bg-[#F04E00]/10 text-[#F04E00]',
          },
        ].map(({ labelKey, value, icon: Icon, tone }) => (
          <article key={labelKey} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}>
              <Icon aria-hidden="true" size={20} />
            </span>
            <p className="mt-4 text-sm text-slate-500">{t(labelKey)}</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{value}</p>
          </article>
        ))}
      </section>

      <div className="mt-6 flex gap-2">
        {filters.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={filter === item}
            onClick={() => setFilter(item)}
            className={`rounded-full px-4 py-2 text-sm font-bold ${
              filter === item
                ? 'bg-[#0E532B] text-white'
                : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {t(item)}
          </button>
        ))}
      </div>

      {loading && visible.length === 0 ? (
        <p role="status" className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          Loading delivery history…
        </p>
      ) : visible.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          Completed deliveries will appear here.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {visible.map((order) => {
            const neighborhood = order.address.split(',')[0]
            const timestamp = order.completedAt || order.date
            return (
              <Link
                key={order.id}
                to={`/delivery/details/${order.id}`}
                className="block rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:border-[#1E8E3E]/30"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-extrabold text-[#0B4B8C]">{order.id}</p>
                    <h2 className="mt-1 font-bold text-slate-900">{order.customerName}</h2>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#1E8E3E]/10 px-3 py-1.5 text-xs font-bold text-[#1E8E3E]">
                    <CheckCircle2 aria-hidden="true" size={14} />
                    {t('Delivered')}
                  </span>
                </div>
                <p className="mt-3 flex items-start gap-2 text-sm text-slate-600">
                  <MapPin aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-[#0B4B8C]" />
                  {neighborhood} • {order.address}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div>
                    <p className="text-xs text-slate-500">
                      {timestamp
                        ? new Date(timestamp).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                        : 'Completed'}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-slate-500">
                      {order.paymentMethod === 'COD' ? 'Cash on Delivery' : 'Telebirr'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-[#0E532B]">
                      +{(Number(order.earnings) || Number(order.deliveryFee) || 0).toFixed(2)} ETB
                    </p>
                    {order.paymentMethod === 'COD' && (
                      <p className="mt-1 text-xs font-bold text-[#F04E00]">
                        Cash +{(Number(order.cashCollected) || Number(order.total) || 0).toFixed(2)} ETB
                      </p>
                    )}
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default History
