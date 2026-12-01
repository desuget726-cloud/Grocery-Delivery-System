import { Mail, MapPin, Navigation, Phone, Send, Star } from 'lucide-react'
import { useState } from 'react'
import { useStoreSettings } from '../../context/StoreSettingsContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { getApiErrorMessage, support as supportApi } from '../../services/api.js'

const initialForm = {
  fullName: '',
  email: '',
  phone: '',
  orderId: '',
  topic: '',
  message: '',
}

const faqs = [
  {
    question: 'Where do you deliver?',
    answer: 'Choose a delivery zone at checkout to confirm service in your area.',
  },
  {
    question: 'How can I check my order status?',
    answer:
      'Sign in and open My Orders to follow your order from confirmation through delivery.',
  },
  {
    question: 'Can I change an order after placing it?',
    answer:
      'Contact our support team as soon as possible with your order ID. We will help if the order has not yet been prepared.',
  },
]

function ContactUs() {
  const toast = useToast()
  const storeSettings = useStoreSettings()
  const [form, setForm] = useState(initialForm)
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const contactDetails = [
    storeSettings?.warehouseAddress && {
      icon: MapPin,
      title: 'Visit us',
      value: storeSettings.warehouseAddress,
    },
    storeSettings?.supportPhone && {
      icon: Phone,
      title: 'Call our team',
      value: storeSettings.supportPhone,
      href: `tel:${storeSettings.supportPhone.replace(/\s/g, '')}`,
    },
    storeSettings?.supportEmail && {
      icon: Mail,
      title: 'Email support',
      value: storeSettings.supportEmail,
      href: `mailto:${storeSettings.supportEmail}`,
    },
  ].filter(Boolean)

  const handleChange = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
    setErrorMessage('')
    setSuccessMessage('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const rejectSubmission = (message) => {
      setErrorMessage(message)
      toast.error(message)
    }

    const normalizedPhone = form.phone.replace(/[\s-]/g, '')
    const normalizedOrderId = form.orderId.trim()
    if (form.fullName.trim().length < 2) {
      rejectSubmission('Please enter your full name.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      rejectSubmission('Please enter a valid email address.')
      return
    }
    if (!/^\+251\d{9}$/.test(normalizedPhone)) {
      rejectSubmission('Enter a valid Ethiopian phone number.')
      return
    }
    if (normalizedOrderId && !/^GDS-[A-Z0-9-]+$/i.test(normalizedOrderId)) {
      rejectSubmission('Order IDs should use the format GDS-12345.')
      return
    }
    if (!form.topic) {
      rejectSubmission('Please choose a support topic.')
      return
    }
    if (form.message.trim().length < 10) {
      rejectSubmission('Please include a little more detail in your message.')
      return
    }

    try {
      const { data } = await supportApi.create({
        name: form.fullName.trim(),
        email: form.email.trim(),
        phone: normalizedPhone,
        orderCode: normalizedOrderId || undefined,
        topic: form.topic,
        message: form.message.trim(),
      })
      const ticketCode = data.ticket?.ticketCode || data.ticket?.id
      setForm(initialForm)
      setSuccessMessage(
        `Thanks, ${form.fullName.trim()}. Your support request ${ticketCode} has been submitted.`,
      )
      toast.success('Your support request has been submitted.')
    } catch (error) {
      const message = getApiErrorMessage(error, 'We could not submit your support request. Please try again.')
      setErrorMessage(
        message,
      )
      toast.error(message)
    }
  }

  return (
    <div className="space-y-8">
      <header>
        <p className="text-sm font-bold uppercase tracking-wider text-[#F04E00]">
          We are here to help
        </p>
        <h1 className="mt-1 text-3xl font-extrabold text-[#0E532B] sm:text-4xl">
          Contact &amp; Support
        </h1>
        <p className="mt-3 max-w-2xl text-gray-600">
          Talk to our Addis Ababa team about deliveries, orders, or anything
          else we can help with.
        </p>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[0.9fr_1.1fr]">
        <aside className="space-y-7">
          <section>
            <h2 className="mb-4 text-xl font-bold text-[#0E532B]">
              Get in touch
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {contactDetails.length === 0 && (
                <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
                  Contact information is unavailable.
                </p>
              )}
              {contactDetails.map(({ icon: Icon, title, value, href }) => {
                const content = (
                  <>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1E8E3E]/10 text-[#1E8E3E]">
                      <Icon aria-hidden="true" size={20} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-gray-500">
                        {title}
                      </span>
                      <span className="mt-1 block break-words text-sm font-semibold text-[#0E532B]">
                        {value}
                      </span>
                    </span>
                  </>
                )

                return href ? (
                  <a
                    key={title}
                    href={href}
                    className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-emerald-200 hover:shadow-sm"
                  >
                    {content}
                  </a>
                ) : (
                  <div
                    key={title}
                    className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4"
                  >
                    {content}
                  </div>
                )
              })}
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-bold text-[#0E532B]">
              Quick answers
            </h2>
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4">
              {faqs.map(({ question, answer }) => (
                <details key={question} className="group py-4">
                  <summary className="cursor-pointer list-none pr-6 font-semibold text-[#0E532B] marker:hidden">
                    {question}
                    <span
                      aria-hidden="true"
                      className="float-right text-[#F04E00] transition group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-3 text-sm leading-6 text-gray-600">{answer}</p>
                </details>
              ))}
            </div>
          </section>
        </aside>

        <section className="rounded-3xl border border-emerald-100 bg-white p-5 shadow-sm sm:p-8">
          <div className="mb-6">
            <p className="text-sm font-semibold text-[#0B4B8C]">Customer care</p>
            <h2 className="mt-1 text-2xl font-bold text-[#0E532B]">
              Send us a message
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Our team will follow up using the contact details you provide.
            </p>
          </div>

          {successMessage && (
            <p
              role="status"
              className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800"
            >
              {successMessage}
            </p>
          )}
          {errorMessage && (
            <p
              role="alert"
              className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800"
            >
              {errorMessage}
            </p>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-gray-700">
                Full Name
                <input
                  name="fullName"
                  type="text"
                  autoComplete="name"
                  required
                  value={form.fullName}
                  onChange={handleChange}
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none transition focus:border-[#1E8E3E] focus:ring-2 focus:ring-[#1E8E3E]/15"
                />
              </label>
              <label className="block text-sm font-semibold text-gray-700">
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={form.email}
                  onChange={handleChange}
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none transition focus:border-[#1E8E3E] focus:ring-2 focus:ring-[#1E8E3E]/15"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-gray-700">
                +251 Phone
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  value={form.phone}
                  onChange={handleChange}
                  placeholder="+251 962714305"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none transition focus:border-[#1E8E3E] focus:ring-2 focus:ring-[#1E8E3E]/15"
                />
              </label>
              <label className="block text-sm font-semibold text-gray-700">
                Order ID <span className="font-normal text-gray-400">(optional)</span>
                <input
                  name="orderId"
                  type="text"
                  value={form.orderId}
                  onChange={handleChange}
                  placeholder="GDS-12345"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none transition focus:border-[#1E8E3E] focus:ring-2 focus:ring-[#1E8E3E]/15"
                />
              </label>
            </div>

            <label className="block text-sm font-semibold text-gray-700">
              Topic
              <select
                name="topic"
                required
                value={form.topic}
                onChange={handleChange}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 outline-none transition focus:border-[#1E8E3E] focus:ring-2 focus:ring-[#1E8E3E]/15"
              >
                <option value="">Select a topic</option>
                <option value="Order status">Order status</option>
                <option value="Delivery">Delivery</option>
                <option value="Product quality">Product quality</option>
                <option value="Payment">Payment</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <label className="block text-sm font-semibold text-gray-700">
              Message
              <textarea
                name="message"
                required
                rows="5"
                value={form.message}
                onChange={handleChange}
                placeholder="How can we help?"
                className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 px-3 py-2 outline-none transition focus:border-[#1E8E3E] focus:ring-2 focus:ring-[#1E8E3E]/15"
              />
            </label>

            <button
              type="submit"
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1E8E3E] px-5 py-3 font-bold text-white transition hover:bg-[#0E532B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E8E3E]"
            >
              <Send aria-hidden="true" size={17} />
              Send Support Request
            </button>
          </form>
        </section>
      </div>

      <section className="mt-10 overflow-hidden rounded-3xl border border-gray-200/80 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-6 py-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E8E3E]/10 text-[#1E8E3E]">
              <MapPin aria-hidden="true" size={20} />
            </span>
            <div>
              <h2 className="text-lg font-bold text-[#0E532B]">Find Us on the Map</h2>
              <p className="mt-1 text-sm text-gray-500">
                Main Grocery Delivery Hub &amp; Dispatch Center — Bole Road, Addis Ababa
              </p>
            </div>
          </div>
          <a
            href="https://www.google.com/maps/search/?api=1&query=Bole+Road,+Addis+Ababa,+Ethiopia"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-[#0B4B8C] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#083c70]"
          >
            Open in Google Maps ↗
          </a>
        </div>

        <div className="relative h-[380px] w-full bg-gray-100 sm:h-[420px]">
          <iframe
            title="Grocery Delivery System hub on Google Maps"
            className="h-full w-full border-0"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            src="https://maps.google.com/maps?q=Bole%20Road,%20Addis%20Ababa,%20Ethiopia&t=&z=14&ie=UTF8&iwloc=&output=embed"
          />

          <div className="absolute left-4 top-4 z-10 hidden max-w-xs rounded-2xl border border-gray-100 bg-white/95 p-4 shadow-lg backdrop-blur-sm sm:block">
            <h3 className="text-base leading-tight">
              <span className="font-extrabold text-[#0E532B]">GROCERY</span>{' '}
              <span className="font-extrabold text-[#F04E00]">DELIVERY</span>{' '}
              <span className="font-semibold text-gray-800">Hub</span>
            </h3>
            <p className="mt-2 text-sm text-gray-600">
              Bole Road, Addis Ababa, Ethiopia
            </p>
            <div className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-gray-700">
              <span>4.8</span>
              <Star aria-hidden="true" size={15} className="fill-[#F04E00] text-[#F04E00]" />
              <span className="font-normal text-gray-500">(37 reviews)</span>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <a
                href="https://www.google.com/maps/search/?api=1&query=Bole+Road,+Addis+Ababa,+Ethiopia"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#0B4B8C] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#1E8E3E]"
              >
                Open in Maps
                <span aria-hidden="true" className="text-[#A7E0B4]">↗</span>
              </a>
              <a
                href="https://www.google.com/maps/dir/?api=1&destination=Bole+Road,+Addis+Ababa,+Ethiopia"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Get directions to the Grocery Delivery System hub"
                title="Directions"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#1E8E3E] text-white transition hover:bg-[#0E532B]"
              >
                <Navigation aria-hidden="true" size={16} />
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

export default ContactUs
