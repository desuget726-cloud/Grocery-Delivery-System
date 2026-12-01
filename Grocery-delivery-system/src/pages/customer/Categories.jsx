import { ArrowRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ImageWithFallback from '../../components/ImageWithFallback.jsx'
import { categories as categoriesApi, getApiErrorMessage } from '../../services/api.js'
import { useToast } from '../../context/ToastContext.jsx'

function Categories() {
  const toast = useToast()
  const [categories, setCategories] = useState([])

  useEffect(() => {
    let active = true
    categoriesApi.getAll()
      .then((items) => {
        if (active) setCategories(items)
      })
      .catch((error) => toast.error(getApiErrorMessage(error, 'Could not load categories.')))
    return () => {
      active = false
    }
  }, [toast])

  return (
    <div className="space-y-8">
      <header className="rounded-3xl bg-gradient-to-br from-[#F3FAF6] via-white to-[#FFF4EC] p-6 sm:p-9">
        <p className="text-sm font-bold uppercase tracking-wider text-[#0B4B8C]">
          Find your favorites
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#0E532B] sm:text-4xl">
          Shop by category
        </h1>
        <p className="mt-3 max-w-2xl text-gray-600">
          Browse eight fresh aisles, then choose a category to see its available
          products.
        </p>
      </header>

      <section
        aria-label="Grocery aisles"
        className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4"
      >
        {categories.map((category) => {
          const itemCount = category._count?.products || 0

          return (
            <Link
              key={category.id}
              to={`/shop?category=${encodeURIComponent(category.slug)}`}
              className="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E8E3E]"
            >
              <div className="relative aspect-[16/10] overflow-hidden bg-emerald-50">
                <ImageWithFallback
                  src={category.image}
                  alt={category.name}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <span className="absolute right-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-[#0E532B] shadow-sm">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'}
                </span>
              </div>
              <div className="flex flex-1 flex-col p-5">
                <h2 className="text-lg font-bold text-[#0E532B]">{category.name}</h2>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                  {category.description || 'Explore products in this category.'}
                </p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-[#1E8E3E]">
                  Browse aisle <ArrowRight aria-hidden="true" size={16} />
                </span>
              </div>
            </Link>
          )
        })}
      </section>
    </div>
  )
}

export default Categories
