import { Mail, MapPin, Phone } from 'lucide-react'
import { Link } from 'react-router-dom'
import logo from '../assets/logo.png'
import { useStoreSettings } from '../context/StoreSettingsContext.jsx'

const quickLinks = [
  { label: 'Home', to: '/' },
  { label: 'Shop groceries', to: '/shop' },
  { label: 'Categories', to: '/categories' },
  { label: 'Special offers', to: '/offers' },
]

const serviceLinks = [
  { label: 'My orders', to: '/my-orders' },
  { label: 'My profile', to: '/profile' },
  { label: 'Contact us', to: '/contact' },
  { label: 'Customer support', to: '/contact' },
]

function Footer() {
  const storeSettings = useStoreSettings()

  return (
    <footer className="bg-brand-green text-white">
      <div className="w-full px-4 py-12 sm:px-6 lg:px-10">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_0.8fr_0.9fr_1.2fr]">
          <section>
            <Link to="/" className="inline-flex items-center gap-3">
              <span className="flex h-[76px] w-[116px] items-center justify-center overflow-hidden rounded-xl bg-white px-2 shadow-sm">
                <img
                  src={logo}
                  alt="Grocery Delivery System"
                  className="h-14 w-auto object-contain"
                />
              </span>
            </Link>
            <p className="mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-200">
              Speed • Fresh • Direct
            </p>
            <p className="mt-4 max-w-sm text-sm leading-6 text-gray-200">
              Fast, fresh grocery delivery. Get quality everyday essentials
              brought straight to your door.
            </p>
          </section>

          <nav aria-label="Quick links">
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Quick Links
            </h2>
            <ul className="mt-4 space-y-3">
              {quickLinks.map(({ label, to }) => (
                <li key={label}>
                  <Link
                    to={to}
                    className="text-sm text-gray-200 transition hover:text-brand-orange"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Customer service">
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Customer Service
            </h2>
            <ul className="mt-4 space-y-3">
              {serviceLinks.map(({ label, to }) => (
                <li key={label}>
                  <Link
                    to={to}
                    className="text-sm text-gray-200 transition hover:text-brand-orange"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <section>
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Contact Info
            </h2>
            <address className="mt-4 space-y-3 not-italic">
              {storeSettings?.supportPhone && (
                <a
                  href={`tel:${storeSettings.supportPhone.replace(/\s/g, '')}`}
                  className="flex items-center gap-3 text-sm text-gray-200 transition hover:text-white"
                >
                  <Phone aria-hidden="true" size={16} className="shrink-0 text-brand-orange" />
                  {storeSettings.supportPhone}
                </a>
              )}
              {storeSettings?.supportEmail && (
                <a
                  href={`mailto:${storeSettings.supportEmail}`}
                  className="flex items-center gap-3 break-all text-sm text-gray-200 transition hover:text-white"
                >
                  <Mail aria-hidden="true" size={16} className="shrink-0 text-brand-orange" />
                  {storeSettings.supportEmail}
                </a>
              )}
              {storeSettings?.warehouseAddress && (
                <p className="flex items-start gap-3 text-sm text-gray-200">
                  <MapPin aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-brand-orange" />
                  {storeSettings.warehouseAddress}
                </p>
              )}
            </address>
          </section>
        </div>

        <div className="mt-8 border-t border-white/15 pt-5 text-center text-xs text-gray-300 sm:flex sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Grocery Delivery System. All rights reserved.</p>
          <p className="mt-2 text-emerald-200 sm:mt-0">Speed • Fresh • Direct</p>
        </div>
      </div>
    </footer>
  )
}

export default Footer
