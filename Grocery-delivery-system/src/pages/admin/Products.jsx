import {
  ArrowDownUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingBasket,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { startTransition, useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AdminPageHeader, Modal } from '../../components/admin/AdminUI.jsx'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { logAuditEvent } from '../../services/auditLog.js'
import { categories as categoriesApi, getApiErrorMessage, normalizeProduct, products as productsApi } from '../../services/api.js'
import formatCurrency from '../../utils/formatCurrency.js'

const emptyProduct = {
  name: '',
  sku: '',
  categoryId: '',
  unit: '1 kg',
  regularPrice: '',
  price: '',
  compareAtPrice: '',
  stock: '',
  lowStockThreshold: '5',
  image: '',
  description: '',
  active: true,
  featured: false,
}

const statusFor = (product) =>
  product.stock <= 0
    ? 'Out of Stock'
    : product.stock <= (Number(product.lowStockThreshold) || 5)
      ? 'Low Stock'
      : 'In Stock'

const money = formatCurrency

function ProductImage({ src, name, className = '' }) {
  const [failedSrc, setFailedSrc] = useState('')

  if (!src || failedSrc === src) {
    return (
      <div className={`flex items-center justify-center bg-[#F0F7F1] text-[#1E8E3E] ${className}`}>
        <ImageIcon aria-hidden="true" size={24} />
      </div>
    )
  }
  return <img src={src} alt={name} onError={() => setFailedSrc(src)} className={className} />
}

function Products() {
  const { t } = useLanguage()
  const toast = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const [products, setProducts] = useState([])
  const [managedCategories, setManagedCategories] = useState([])
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('All categories')
  const [stockFilter, setStockFilter] = useState('All')
  const [sortBy, setSortBy] = useState('name')
  const [view, setView] = useState('table')
  const [selectedIds, setSelectedIds] = useState([])
  const [page, setPage] = useState(1)
  const [editingProduct, setEditingProduct] = useState(null)
  const [draft, setDraft] = useState(emptyProduct)
  const [productModalOpen, setProductModalOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [localPreview, setLocalPreview] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      productsApi.getAll({ includeInactive: 'true' }),
      categoriesApi.getAll({ includeInactive: 'true' }),
    ])
      .then(([nextProducts, nextCategories]) => {
        if (!active) return
        setProducts(nextProducts)
        setManagedCategories(nextCategories)
        setDraft((current) => ({
          ...current,
          categoryId: current.categoryId || nextCategories[0]?.id || '',
        }))
      })
      .catch((error) => toast.error(getApiErrorMessage(error, 'Could not load catalog data.')))
    return () => {
      active = false
    }
  }, [toast])

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview)
    }
  }, [localPreview])

  const categories = useMemo(
    () => [...new Set([...managedCategories.map((category) => category.name), ...products.map((product) => product.category)])],
    [managedCategories, products],
  )
  const counts = useMemo(() => ({
    total: products.length,
    inStock: products.filter((product) => statusFor(product) === 'In Stock').length,
    low: products.filter((product) => statusFor(product) === 'Low Stock').length,
    out: products.filter((product) => statusFor(product) === 'Out of Stock').length,
  }), [products])
  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase()
    const results = products.filter((product) => {
      const matchesSearch = `${product.name} ${product.sku || ''} ${product.category}`.toLowerCase().includes(query)
      const matchesCategory = categoryFilter === 'All categories' || product.category === categoryFilter
      const matchesStock = stockFilter === 'All' || statusFor(product) === stockFilter
      return matchesSearch && matchesCategory && matchesStock
    })
    return [...results].sort((a, b) => {
      if (sortBy === 'price') return Number(a.price) - Number(b.price)
      if (sortBy === 'stock') return Number(a.stock) - Number(b.stock)
      return a.name.localeCompare(b.name)
    })
  }, [categoryFilter, products, search, sortBy, stockFilter])
  const pageSize = 8
  const pageCount = Math.max(1, Math.ceil(filteredProducts.length / pageSize))
  const pageProducts = filteredProducts.slice((page - 1) * pageSize, page * pageSize)
  const visibleSelected = pageProducts.length > 0 && pageProducts.every((product) => selectedIds.includes(product.id))

  const updateProduct = async (id, changes) => {
    const product = products.find((item) => item.id === id)
    if (!product) return
    try {
      let updatedProduct
      if (Object.prototype.hasOwnProperty.call(changes, 'stock')) {
        const quantity = Number(changes.stock) - Number(product.stock)
        if (quantity !== 0) {
          const type = quantity > 0 ? 'RESTOCK' : 'DAMAGED'
          const { data } = await productsApi.updateStock(id, { quantity, type })
          updatedProduct = data.product
        } else {
          updatedProduct = product
        }
      }
      const details = { ...changes }
      delete details.stock
      if (Object.keys(details).length) {
        if ('active' in details) {
          details.isActive = details.active
          delete details.active
        }
        if ('featured' in details) {
          details.isFeatured = details.featured
          delete details.featured
        }
        const { data } = await productsApi.update(id, details)
        updatedProduct = data.product
      }
      setProducts((current) => current.map((item) =>
        item.id === id ? { ...item, ...normalizeProduct(updatedProduct) } : item,
      ))
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not update this product.'))
      return
    }
    if (product) {
      logAuditEvent({
        action: 'Updated product',
        category: 'Administration',
        resource: product.name,
        details: Object.keys(changes).join(', '),
      })
    }
    if (product && 'active' in changes) {
      toast.success(`${product.name} ${changes.active ? 'activated' : 'deactivated'}.`)
    } else if (product && 'featured' in changes) {
      toast.success(`${product.name} ${changes.featured ? 'featured' : 'removed from featured products'}.`)
    } else if (product && 'stock' in changes) {
      toast.success(`${product.name} stock updated.`)
    }
  }
  const openAddModal = useCallback(() => {
    setEditingProduct(null)
    setDraft({
      ...emptyProduct,
      sku: `GDS-${Date.now().toString().slice(-6)}`,
      categoryId: managedCategories[0]?.id || '',
    })
    setLocalPreview('')
    setProductModalOpen(true)
  }, [managedCategories])

  useEffect(() => {
    if (location.state?.quickCreateAction !== 'add-product') return
    if (!productModalOpen) startTransition(openAddModal)
    navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: null },
    )
  }, [location.hash, location.pathname, location.search, location.state, navigate, openAddModal, productModalOpen])

  const openEditModal = (product) => {
    setEditingProduct(product)
    setDraft({
      ...emptyProduct,
      ...product,
      categoryId: product.categoryId || managedCategories.find((category) => category.name === product.category)?.id || '',
      regularPrice: String(product.compareAtPrice || product.price || ''),
      price: product.compareAtPrice ? String(product.price ?? '') : '',
      compareAtPrice: '',
      stock: String(product.stock ?? ''),
      lowStockThreshold: String(product.lowStockThreshold ?? 5),
    })
    setLocalPreview('')
    setProductModalOpen(true)
  }
  const closeProductModal = () => {
    setProductModalOpen(false)
    setLocalPreview('')
  }
  const handleSaveProduct = async (event) => {
    event.preventDefault()
    const regularPrice = Number(draft.regularPrice || draft.price)
    const salePrice = Number(draft.price)
    const stock = Number(draft.stock)
    if (
      !draft.name.trim() ||
      !draft.sku.trim() ||
      !Number.isFinite(regularPrice) ||
      regularPrice <= 0 ||
      !Number.isFinite(stock) ||
      stock < 0
    ) {
      toast.error('Enter a product name, SKU, valid price, and non-negative stock amount.')
      return
    }
    const hasSale = Boolean(draft.price) && salePrice < regularPrice
    const categoryId = draft.categoryId
    if (!categoryId) {
      toast.error('Choose an existing category before saving this product.')
      return
    }
    const payload = {
      name: draft.name.trim(),
      sku: draft.sku.trim(),
      categoryId,
      unit: draft.unit.trim(),
      price: hasSale ? salePrice : regularPrice,
      compareAtPrice: hasSale ? regularPrice : null,
      stock: Math.max(0, stock),
      lowStockThreshold: Math.max(0, Number(draft.lowStockThreshold) || 0),
      image: draft.image || null,
      description: draft.description,
      isActive: Boolean(draft.active),
      isFeatured: Boolean(draft.featured),
    }
    try {
      let savedProduct
      if (editingProduct) {
        const { stock: newStock, ...productDetails } = payload
        const { data } = await productsApi.update(editingProduct.id, productDetails)
        savedProduct = normalizeProduct(data.product)
        const stockAdjustment = Number(newStock) - Number(editingProduct.stock)
        if (stockAdjustment !== 0) {
          const { data: stockData } = await productsApi.updateStock(editingProduct.id, {
            quantity: stockAdjustment,
            type: stockAdjustment > 0 ? 'RESTOCK' : 'DAMAGED',
          })
          savedProduct = normalizeProduct(stockData.product)
        }
      } else {
        const { data } = await productsApi.create(payload)
        savedProduct = normalizeProduct(data.product)
      }
      setProducts((current) => editingProduct
        ? current.map((item) => (item.id === editingProduct.id ? savedProduct : item))
        : [savedProduct, ...current])
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not save this product.'))
      return
    }
    const product = { ...payload, name: payload.name }
    logAuditEvent({
      action: editingProduct ? 'Updated product' : 'Created product',
      category: 'Administration',
      resource: product.name,
    })
    closeProductModal()
    toast.success(editingProduct ? 'Product updated successfully.' : 'Product created successfully.')
  }
  const toggleSelection = (id) => setSelectedIds((current) => (
    current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]
  ))
  const selectVisible = () => setSelectedIds((current) => (
    visibleSelected
      ? current.filter((id) => !pageProducts.some((product) => product.id === id))
      : [...new Set([...current, ...pageProducts.map((product) => product.id)])]
  ))
  const deleteSelected = async () => {
    if (selectedIds.length === 0) {
      toast.warning('Select at least one product to delete.')
      return
    }
    try {
      await Promise.all(selectedIds.map((id) => productsApi.remove(id)))
      setProducts((current) => current.filter((product) => !selectedIds.includes(product.id)))
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not delete the selected products.'))
      return
    }
    logAuditEvent({
      action: 'Deleted products',
      category: 'Administration',
      resource: 'Product catalog',
      details: `Count: ${selectedIds.length}`,
    })
    setSelectedIds([])
    setPage(1)
    toast.success(`${selectedIds.length} product${selectedIds.length === 1 ? '' : 's'} deleted successfully.`)
  }
  const exportCsv = () => {
    const columns = ['SKU', 'Name', 'Category', 'Unit', 'Price ETB', 'Sale Price ETB', 'Stock', 'Status', 'Active']
    const rows = filteredProducts.map((product) => [
      product.sku, product.name, product.category, product.unit, product.price,
      product.compareAtPrice || '', product.stock, statusFor(product), product.active ? 'Yes' : 'No',
    ])
    const csv = [columns, ...rows].map((row) => row.map((field) => `"${String(field ?? '').replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'grocery-products.csv'
    link.click()
    URL.revokeObjectURL(url)
    toast.success('Product list exported successfully.')
  }
  const duplicateProduct = async (product) => {
    try {
      const { data } = await productsApi.create({
        name: `${product.name} (copy)`,
        sku: `${product.sku}-COPY`,
        categoryId: product.categoryId,
        unit: product.unit,
        price: product.price,
        compareAtPrice: product.compareAtPrice,
        stock: product.stock,
        lowStockThreshold: product.lowStockThreshold,
        image: product.image,
        description: product.description,
        isActive: product.active,
        isFeatured: product.featured,
      })
      setProducts((current) => [normalizeProduct(data.product), ...current])
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not duplicate this product.'))
      return
    }
    logAuditEvent({
      action: 'Duplicated product',
      category: 'Administration',
      resource: product.name,
    })
    toast.success(`${product.name} duplicated successfully.`)
  }
  const adjustStock = (product, amount) => updateProduct(product.id, { stock: Math.max(0, Number(product.stock) + amount) })
  const markSelectedOutOfStock = async () => {
    if (!selectedIds.length) {
      toast.warning('Select at least one product.')
      return
    }
    try {
      await Promise.all(selectedIds.map(async (id) => {
        const product = products.find((item) => item.id === id)
        if (!product) return
        const requests = [productsApi.update(id, { isActive: false })]
        if (Number(product.stock) > 0) {
          requests.push(productsApi.updateStock(id, { quantity: -Number(product.stock), type: 'DAMAGED' }))
        }
        await Promise.all(requests)
      }))
      setProducts(await productsApi.getAll({ includeInactive: 'true' }))
      toast.success(`${selectedIds.length} product${selectedIds.length === 1 ? '' : 's'} marked out of stock.`)
      setSelectedIds([])
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not update selected products.'))
    }
  }
  const confirmDelete = async () => {
    if (!deleteTarget) return
    const deletedName = deleteTarget.name
    try {
      await productsApi.remove(deleteTarget.id)
      setProducts((current) => current.filter((product) => product.id !== deleteTarget.id))
      setSelectedIds((current) => current.filter((id) => id !== deleteTarget.id))
      setPage(1)
      setDeleteTarget(null)
      logAuditEvent({ action: 'Deleted product', category: 'Administration', resource: deletedName })
      toast.success(`${deletedName} deleted successfully.`)
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not delete this product.'))
    }
  }
  const setStatusFilter = (status) => {
    setStockFilter(status)
    setPage(1)
  }

  const renderStock = (product, compact = false) => {
    const status = statusFor(product)
    const color = status === 'In Stock' ? 'bg-[#1E8E3E]' : 'bg-[#F04E00]'
    const width = product.stock <= 0 ? 0 : Math.min(100, Math.max(8, (Number(product.stock) / Math.max(12, Number(product.lowStockThreshold) * 3)) * 100))
    return (
      <div className={compact ? '' : 'min-w-[136px]'}>
        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-800">{product.stock} <span className="font-normal text-slate-500">{t('common.units')}</span></span>
          {!compact && (
            <div className="flex items-center gap-1">
              <button type="button" aria-label={`Decrease ${product.name} stock`} onClick={() => adjustStock(product, -1)} className="rounded-md border border-slate-200 p-1 text-slate-500 hover:bg-slate-50"><Minus size={12} /></button>
              <button type="button" aria-label={`Increase ${product.name} stock`} onClick={() => adjustStock(product, 1)} className="rounded-md border border-slate-200 p-1 text-slate-500 hover:bg-slate-50"><Plus size={12} /></button>
            </div>
          )}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full ${color}`} style={{ width: `${width}%` }} />
        </div>
      </div>
    )
  }

  const renderActions = (product, compact = false) => (
    <div className={`flex items-center ${compact ? 'gap-1' : 'justify-end gap-0.5'}`}>
      <button type="button" aria-label={`Edit ${product.name}`} onClick={() => openEditModal(product)} className="rounded-lg p-2 text-slate-500 transition hover:bg-emerald-50 hover:text-[#0E532B]"><Pencil size={16} /></button>
      {!compact && <button type="button" aria-label={`Duplicate ${product.name}`} onClick={() => duplicateProduct(product)} className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"><Copy size={16} /></button>}
      <button type="button" aria-label={`Delete ${product.name}`} onClick={() => setDeleteTarget(product)} className="rounded-lg p-2 text-slate-500 transition hover:bg-orange-50 hover:text-[#F04E00]"><Trash2 size={16} /></button>
    </div>
  )

  return (
    <div className="mx-auto max-w-[1600px]">
      <AdminPageHeader
        title={t('products')}
        description={t('products.catalogDescription')}
        action={
          <div className="flex items-center gap-2">
            <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 rounded-xl border border-[#0B4B8C]/30 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0B4B8C] shadow-sm transition hover:bg-[#0B4B8C] hover:text-white">
              <Download size={16} /> <span className="hidden sm:inline">{t('common.exportCsv')}</span>
            </button>
            <button type="button" onClick={openAddModal} className="inline-flex items-center gap-2 rounded-xl bg-[#1E8E3E] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0E532B]">
              <Plus size={17} /> {t('products.addProduct')}
            </button>
          </div>
        }
      />

      <section aria-label={t('common.productStatistics')} className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Products', value: counts.total, icon: ShoppingBasket, tone: 'bg-[#F0F7F1] text-[#0E532B]' },
          { label: 'In Stock', value: counts.inStock, icon: Package, tone: 'bg-emerald-50 text-[#1E8E3E]' },
          { label: 'Low Stock Alert', value: counts.low, icon: ArrowDownUp, tone: 'bg-orange-50 text-[#F04E00]', filter: 'Low Stock' },
          { label: 'Out of Stock', value: counts.out, icon: X, tone: 'bg-orange-50 text-[#F04E00]', filter: 'Out of Stock' },
        ].map(({ label, value, icon: Icon, tone, filter }) => {
          const Card = filter ? 'button' : 'article'
          return (
            <Card key={label} type={filter ? 'button' : undefined} onClick={filter ? () => setStatusFilter(stockFilter === filter ? 'All' : filter) : undefined} className={`flex w-full items-center justify-between rounded-2xl border bg-white p-4 text-left shadow-sm transition sm:p-5 ${filter ? 'border-gray-100 hover:border-slate-300 hover:shadow' : 'border-gray-100'}`}>
              <div><p className="text-sm font-medium text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold tracking-tight text-[#0E532B]">{value}</p></div>
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone}`}><Icon size={20} /></span>
            </Card>
          )
        })}
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="space-y-4 border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
            <label className="relative min-w-0 flex-1">
              <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder={t('products.searchProductsPlaceholder')} aria-label={t('products.searchProductsPlaceholder')} className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-[#1E8E3E] focus:bg-white" />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label={t('products.filterByCategory')} value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(1) }} className="min-w-[155px] rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-[#1E8E3E]">
                <option>{t('common.allCategories')}</option>{categories.map((category) => <option key={category}>{category}</option>)}
              </select>
              <select aria-label={t('products.sortProducts')} value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="min-w-[150px] rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-[#1E8E3E]">
                <option value="name">{t('products.nameAToZ')}</option><option value="price">{t('products.priceLowToHigh')}</option><option value="stock">{t('products.stockLowToHigh')}</option>
              </select>
              <div role="group" aria-label={t('products.productView')} className="flex rounded-xl border border-slate-200 p-1">
                <button type="button" aria-label={t('products.tableView')} aria-pressed={view === 'table'} onClick={() => setView('table')} className={`rounded-lg p-2 ${view === 'table' ? 'bg-[#F0F7F1] text-[#0E532B]' : 'text-slate-500 hover:bg-slate-50'}`}><List size={17} /></button>
                <button type="button" aria-label={t('products.gridView')} aria-pressed={view === 'grid'} onClick={() => setView('grid')} className={`rounded-lg p-2 ${view === 'grid' ? 'bg-[#F0F7F1] text-[#0E532B]' : 'text-slate-500 hover:bg-slate-50'}`}><LayoutGrid size={17} /></button>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div role="group" aria-label={t('products.filterByStockStatus')} className="flex flex-wrap gap-1.5">
              {['All', 'In Stock', 'Low Stock', 'Out of Stock'].map((status) => (
                <button key={status} type="button" onClick={() => setStatusFilter(status)} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${stockFilter === status ? 'bg-[#1E8E3E] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{t(status)}</button>
              ))}
            </div>
            <span className="text-xs font-medium text-slate-500">{filteredProducts.length} {t(filteredProducts.length === 1 ? 'products.productFound' : 'products.productsFound')}</span>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-col gap-3 border-b border-emerald-100 bg-[#F0F7F1] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="text-sm font-semibold text-[#0E532B]">{selectedIds.length} {t('common.selected')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={deleteSelected} className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-white px-3 py-2 text-xs font-semibold text-[#F04E00] hover:bg-orange-50"><Trash2 size={14} /> {t('products.deleteSelected')}</button>
              <button type="button" onClick={markSelectedOutOfStock} className="rounded-lg border border-[#0B4B8C]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0B4B8C] hover:bg-[#0B4B8C] hover:text-white">{t('products.markOutOfStock')}</button>
              <button type="button" aria-label={t('products.clearSelection')} onClick={() => setSelectedIds([])} className="rounded-lg p-2 text-slate-500 hover:bg-white"><X size={15} /></button>
            </div>
          </div>
        )}

        {view === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-[0.08em] text-[#0E532B]/75">
                <tr>
                  <th className="w-12 px-4 py-3.5"><input type="checkbox" aria-label={t('products.selectAllVisibleProducts')} checked={visibleSelected} onChange={selectVisible} className="h-4 w-4 rounded border-slate-300 accent-[#1E8E3E]" /></th>
                  <th className="px-3 py-3.5 font-semibold">{t('products')}</th><th className="px-4 py-3.5 font-semibold">{t('shop.category')}</th><th className="px-4 py-3.5 font-semibold">{t('common.price')}</th><th className="px-4 py-3.5 font-semibold">{t('common.stock')}</th><th className="px-4 py-3.5 font-semibold">{t('status')}</th><th className="px-4 py-3.5 font-semibold">{t('common.active')}</th><th className="px-4 py-3.5 text-right font-semibold">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageProducts.map((product) => {
                  const status = statusFor(product)
                  const statusTone = status === 'In Stock' ? 'bg-emerald-50 text-[#1E8E3E]' : 'bg-orange-50 text-[#F04E00]'
                  return (
                    <tr key={product.id} className="transition hover:bg-slate-50/70">
                      <td className="px-4 py-3.5"><input type="checkbox" aria-label={`Select ${product.name}`} checked={selectedIds.includes(product.id)} onChange={() => toggleSelection(product.id)} className="h-4 w-4 rounded border-slate-300 accent-[#1E8E3E]" /></td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-3">
                          <ProductImage src={product.image} name={product.name} className="h-12 w-12 shrink-0 rounded-xl object-cover shadow-sm" />
                          <div className="min-w-0"><p className="truncate font-semibold text-[#0E532B]">{product.name}</p><p className="mt-0.5 text-xs text-slate-500"><span className="text-[#0B4B8C]">{product.sku}</span> <span className="mx-1 text-slate-300">·</span>{product.unit}</p></div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5"><span className="inline-flex max-w-[170px] rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{product.category}</span></td>
                      <td className="px-4 py-3.5"><div className="whitespace-nowrap font-semibold text-[#0E532B]">{money(product.price)}</div>{product.compareAtPrice > product.price && <div className="mt-1 flex items-center gap-1.5 whitespace-nowrap"><span className="text-xs text-slate-400 line-through">{money(product.compareAtPrice)}</span><span className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-[#F04E00]">{t('common.sale')}</span></div>}</td>
                      <td className="px-4 py-3.5">{renderStock(product)}</td>
                      <td className="px-4 py-3.5"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone}`}>{t(status)}</span></td>
                      <td className="px-4 py-3.5"><button type="button" role="switch" aria-checked={Boolean(product.active)} aria-label={`${product.active ? 'Deactivate' : 'Activate'} ${product.name}`} onClick={() => updateProduct(product.id, { active: !product.active })} className={`relative h-6 w-11 rounded-full transition ${product.active ? 'bg-[#1E8E3E]' : 'bg-slate-300'}`}><span className={`absolute top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white shadow transition-all ${product.active ? 'left-[22px]' : 'left-0.5'}`}>{product.active && <Check size={11} className="text-[#1E8E3E]" />}</span></button></td>
                      <td className="px-4 py-3.5">{renderActions(product)}</td>
                    </tr>
                  )
                })}
                {pageProducts.length === 0 && <tr><td colSpan="8" className="px-5 py-14 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><ShoppingBasket size={22} /></div><p className="mt-3 font-semibold text-slate-800">{t('products.noProductsFound')}</p><p className="mt-1 text-sm text-slate-500">{t('products.tryChangingSearchFilters')}</p></td></tr>}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
            {pageProducts.map((product) => {
              const status = statusFor(product)
              const tone = status === 'In Stock' ? 'text-[#1E8E3E]' : 'text-[#F04E00]'
              return (
                <article key={product.id} className="group overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
                  <div className="relative h-48 bg-slate-50">
                    <ProductImage src={product.image} name={product.name} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                    {product.compareAtPrice > product.price && <span className="absolute left-3 top-3 rounded-full bg-[#F04E00] px-2.5 py-1 text-xs font-bold text-white">{t('common.sale')}</span>}
                    <button type="button" aria-label={`${product.featured ? 'Remove' : 'Mark'} ${product.name} ${product.featured ? 'from' : 'as'} featured`} onClick={() => updateProduct(product.id, { featured: !product.featured })} className={`absolute right-3 top-3 rounded-full bg-white/95 p-2 shadow-sm ${product.featured ? 'text-[#F04E00]' : 'text-slate-400 hover:text-[#F04E00]'}`}><Star size={16} fill={product.featured ? 'currentColor' : 'none'} /></button>
                  </div>
                  <div className="p-4">
                    <span className="rounded-full bg-[#F0F7F1] px-2.5 py-1 text-[11px] font-semibold text-[#0E532B]">{product.category}</span>
                    <div className="mt-3 flex items-start justify-between gap-2">
                      <div><h3 className="font-semibold text-[#0E532B]">{product.name}</h3><p className="mt-1 text-xs text-slate-500"><span className="text-[#0B4B8C]">{product.sku}</span> · {product.unit}</p></div>
                      <button type="button" aria-label={`${product.featured ? 'Unfeature' : 'Feature'} ${product.name}`} onClick={() => updateProduct(product.id, { featured: !product.featured })} className="hidden"><Star size={14} /></button>
                    </div>
                    <div className="mt-3 flex items-baseline gap-2"><span className="font-bold text-[#0E532B]">{money(product.price)}</span>{product.compareAtPrice > product.price && <span className="text-xs text-slate-400 line-through">{money(product.compareAtPrice)}</span>}</div>
                    <div className="mt-4">{renderStock(product, true)}<p className={`mt-1.5 text-xs font-semibold ${tone}`}>{t(status)}</p></div>
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2">{renderActions(product, true)}<button type="button" role="switch" aria-checked={Boolean(product.active)} aria-label={`${product.active ? 'Deactivate' : 'Activate'} ${product.name}`} onClick={() => updateProduct(product.id, { active: !product.active })} className={`relative h-5 w-9 rounded-full transition ${product.active ? 'bg-[#1E8E3E]' : 'bg-slate-300'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${product.active ? 'left-[18px]' : 'left-0.5'}`} /></button></div>
                  </div>
                </article>
              )
            })}
            {pageProducts.length === 0 && <div className="col-span-full py-14 text-center text-sm text-slate-500">{t('products.noProductsFound')} · {t('products.tryChangingSearchFilters')}</div>}
          </div>
        )}

        <footer className="flex flex-col gap-3 border-t border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs text-slate-500">{t('common.showing')} {filteredProducts.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredProducts.length)} {t('common.of')} {filteredProducts.length} {t('products')}</p>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="inline-flex items-center gap-1 rounded-lg border border-[#0B4B8C]/30 px-3 py-2 text-xs font-semibold text-[#0B4B8C] hover:bg-[#0B4B8C] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={15} /> {t('common.previous')}</button>
            <span className="px-1 text-xs text-slate-500">{t('common.page')} {page} {t('common.of')} {pageCount}</span>
            <button type="button" disabled={page >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))} className="inline-flex items-center gap-1 rounded-lg border border-[#0B4B8C]/30 px-3 py-2 text-xs font-semibold text-[#0B4B8C] hover:bg-[#0B4B8C] hover:text-white disabled:cursor-not-allowed disabled:opacity-40">{t('common.next')} <ChevronRight size={15} /></button>
          </div>
        </footer>
      </section>

      {productModalOpen && (
        <Modal title={editingProduct ? `${t('common.edit')} ${t('products.product')}` : t('addProduct')} onClose={closeProductModal} size="max-w-3xl">
          <form noValidate onSubmit={handleSaveProduct} className="space-y-5">
            <div className="grid gap-5 md:grid-cols-[200px_1fr]">
              <div>
                <p className="mb-2 text-sm font-semibold text-slate-700">{t('products.productImage')}</p>
                <ProductImage src={localPreview || draft.image} name={draft.name || 'Product preview'} className="h-40 w-full rounded-xl object-cover" />
                <label className="mt-2 block cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-center text-xs font-semibold text-slate-600 hover:bg-slate-50">
                  {t('common.uploadImage')}
                  <input type="file" accept="image/*" className="sr-only" onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (!file) return
                    if (localPreview) URL.revokeObjectURL(localPreview)
                    setLocalPreview(URL.createObjectURL(file))
                    const reader = new FileReader()
                    reader.onload = () => setDraft((current) => ({ ...current, image: String(reader.result || '') }))
                    reader.onerror = () => console.error('Unable to preview the selected product image.')
                    reader.readAsDataURL(file)
                  }} />
                </label>
              </div>
              <div className="space-y-4">
                <label className="block text-sm font-medium text-slate-700">{t('common.imageUrl')}
                  <input type="url" value={draft.image.startsWith('data:') ? '' : draft.image} onChange={(event) => { setLocalPreview(''); setDraft((current) => ({ ...current, image: event.target.value })) }} placeholder="https://..." className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
                </label>
                <label className="block text-sm font-medium text-slate-700">{t('common.productName')}
                  <input required value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
                </label>
                <label className="block text-sm font-medium text-slate-700">{t('common.sku')}
                  <input required value={draft.sku} onChange={(event) => setDraft((current) => ({ ...current, sku: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
                </label>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-sm font-medium text-slate-700">{t('shop.category')}
                <select
                  required
                  value={draft.categoryId}
                  onChange={(event) => setDraft((current) => ({ ...current, categoryId: event.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]"
                >
                  <option value="" disabled>Choose a category</option>
                  {managedCategories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">{t('common.unit')}
                <select value={draft.unit} onChange={(event) => setDraft((current) => ({ ...current, unit: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]">{['1 kg', '500 g', '1 Liter', 'Pack', 'Dozen', '12 pcs', '1 Loaf'].map((unit) => <option key={unit}>{unit}</option>)}</select>
              </label>
              <label className="text-sm font-medium text-slate-700">{t('common.regularPrice')} <span className="text-slate-400">(ETB)</span>
                <input required min="0" step="0.01" type="number" value={draft.regularPrice} onChange={(event) => setDraft((current) => ({ ...current, regularPrice: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
              </label>
              <label className="text-sm font-medium text-slate-700">{t('common.salePrice')} <span className="text-slate-400">(ETB, {t('optional')})</span>
                <input min="0" step="0.01" type="number" value={draft.price} onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
              </label>
              <label className="text-sm font-medium text-slate-700">{t('common.stockQuantity')}
                <input required min="0" step="1" type="number" value={draft.stock} onChange={(event) => setDraft((current) => ({ ...current, stock: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
              </label>
              <label className="text-sm font-medium text-slate-700">{t('lowStockAlert')}
                <input required min="0" step="1" type="number" value={draft.lowStockThreshold} onChange={(event) => setDraft((current) => ({ ...current, lowStockThreshold: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
              </label>
            </div>
            <label className="block text-sm font-medium text-slate-700">{t('common.description')}
              <textarea rows="3" value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#1E8E3E]" />
            </label>
            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={draft.featured} onChange={(event) => setDraft((current) => ({ ...current, featured: event.target.checked }))} className="h-4 w-4 accent-[#1E8E3E]" /> {t('featuredProduct')}</label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={closeProductModal} className="rounded-lg border border-[#0B4B8C]/30 px-4 py-2.5 text-sm font-semibold text-[#0B4B8C] hover:bg-[#0B4B8C] hover:text-white">{t('common.cancel')}</button>
                <button type="submit" className="rounded-lg bg-[#1E8E3E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E532B]">{editingProduct ? 'Save changes' : 'Add product'}</button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title={`${t('common.delete')} ${t('products.product')}?`} onClose={() => setDeleteTarget(null)} size="max-w-md">
          <p className="text-sm text-slate-600">{t('products.deleteProductConfirmation')}</p>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-lg border border-[#0B4B8C]/30 px-4 py-2 text-sm font-semibold text-[#0B4B8C] hover:bg-[#0B4B8C] hover:text-white">{t('common.cancel')}</button>
            <button type="button" onClick={confirmDelete} className="rounded-lg bg-[#F04E00] px-4 py-2 text-sm font-semibold text-white hover:bg-[#C54100]">{t('products.deleteProduct')}</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default Products
