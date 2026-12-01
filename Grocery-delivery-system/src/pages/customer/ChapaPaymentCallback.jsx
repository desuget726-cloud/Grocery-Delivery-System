import { useEffect, useState } from 'react'
import { CheckCircle2, CircleAlert, LoaderCircle } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useCart } from '../../context/CartContext.jsx'
import { getApiErrorMessage, orders as ordersApi, payments as paymentsApi } from '../../services/api.js'

function ChapaPaymentCallback() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const txRef = searchParams.get('tx_ref') || ''
  const orderId = searchParams.get('orderId') || ''
  const { clearCart } = useCart()
  const [status, setStatus] = useState(txRef ? 'verifying' : 'failed')
  const [order, setOrder] = useState(null)
  const [message, setMessage] = useState(txRef ? '' : 'The payment reference is missing.')
  const [isRetrying, setIsRetrying] = useState(false)

  useEffect(() => {
    if (!txRef) return undefined
    let active = true
    paymentsApi.verifyChapa(txRef)
      .then(({ data }) => {
        if (!active) return
        if (data.verified && data.order && (!orderId || data.order.id === orderId)) {
          clearCart()
          setOrder(data.order)
          setStatus('success')
          return
        }
        setOrder(data.order || null)
        if (data.verified) {
          setStatus('error')
          setMessage('The payment reference does not match the requested order.')
          return
        }
        setStatus(data.status === 'PENDING' ? 'pending' : 'failed')
        setMessage(data.status === 'PENDING'
          ? 'Chapa has not confirmed this payment yet. You can try again below.'
          : 'Your payment was not completed or was cancelled.')
      })
      .catch((error) => {
        if (!active) return
        setStatus('error')
        setMessage(getApiErrorMessage(error, 'We could not verify this payment.'))
      })
    return () => {
      active = false
    }
  }, [clearCart, orderId, txRef])

  useEffect(() => {
    if (status !== 'success') return undefined
    const timeoutId = window.setTimeout(() => navigate('/my-orders', { replace: true }), 2000)
    return () => window.clearTimeout(timeoutId)
  }, [navigate, status])

  const retryPayment = async () => {
    if (!orderId) return
    setIsRetrying(true)
    setMessage('')
    try {
      const { data } = await ordersApi.retryChapa(orderId)
      if (!data.checkoutUrl) throw new Error('Chapa did not provide a checkout URL.')
      window.location.assign(data.checkoutUrl)
    } catch (error) {
      setMessage(getApiErrorMessage(error, 'Could not retry the Chapa payment.'))
      setIsRetrying(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm sm:p-10">
        {status === 'verifying' ? (
          <>
            <LoaderCircle aria-hidden="true" size={48} className="mx-auto animate-spin text-[#1E8E3E]" />
            <h1 className="mt-5 text-2xl font-extrabold text-[#0E532B]">Verifying your payment</h1>
            <p className="mt-2 text-slate-600">Please wait while we confirm your Chapa transaction.</p>
          </>
        ) : status === 'success' ? (
          <>
            <CheckCircle2 aria-hidden="true" size={52} className="mx-auto text-[#1E8E3E]" />
            <h1 className="mt-5 text-3xl font-extrabold text-[#0E532B]">Payment Successful</h1>
            <p className="mt-2 text-slate-600">Your Chapa payment has been verified.</p>
            <dl className="mt-6 grid gap-4 rounded-2xl bg-[#F0F7F1] p-5 text-left sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Order ID</dt>
                <dd className="mt-1 break-all font-bold text-[#0E532B]">{order?.orderCode || order?.id}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Delivery OTP</dt>
                <dd className="mt-1 text-xl font-extrabold tracking-[0.2em] text-[#0B4B8C]">{order?.deliveryOtp}</dd>
              </div>
            </dl>
            <Link
              to="/my-orders"
              className="mt-7 inline-flex rounded-xl bg-[#1E8E3E] px-6 py-3 font-bold text-white transition hover:bg-[#0E532B]"
            >
              Go to Dashboard / My Orders
            </Link>
          </>
        ) : (
          <>
            <CircleAlert aria-hidden="true" size={48} className="mx-auto text-rose-600" />
            <h1 className="mt-5 text-2xl font-extrabold text-slate-900">
              {status === 'pending'
                ? 'Payment Not Yet Confirmed'
                : status === 'error'
                  ? 'Could Not Verify Payment'
                  : 'Payment Failed / Cancelled'}
            </h1>
            <p role="status" className="mt-2 text-slate-600">{message}</p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              {orderId && (
                <button
                  type="button"
                  disabled={isRetrying}
                  onClick={retryPayment}
                  className="rounded-xl bg-[#1E8E3E] px-6 py-3 font-bold text-white transition hover:bg-[#0E532B] disabled:opacity-60"
                >
                  {isRetrying ? 'Connecting to Chapa…' : 'Retry Payment'}
                </button>
              )}
              <Link
                to="/my-orders"
                className="rounded-xl border border-slate-200 px-6 py-3 font-bold text-slate-700 transition hover:border-[#1E8E3E]"
              >
                My Orders
              </Link>
            </div>
          </>
        )}
      </section>
    </main>
  )
}

export default ChapaPaymentCallback
