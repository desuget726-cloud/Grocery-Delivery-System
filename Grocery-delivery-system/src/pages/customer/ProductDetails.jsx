import { ArrowLeft, Heart, Minus, Plus, ShoppingCart, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import ProductCard from '../../components/ProductCard.jsx'
import ImageWithFallback from '../../components/ImageWithFallback.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useCart } from '../../context/CartContext.jsx'
import { useStoreSettings } from '../../context/StoreSettingsContext.jsx'
import { useWishlist } from '../../context/WishlistContext.jsx'
import { getApiErrorMessage, orders as ordersApi, products as productsApi, REVIEW_DATA_CHANGED_EVENT } from '../../services/api.js'
import { useToast } from '../../context/ToastContext.jsx'
import categorySlug from '../../utils/categorySlug.js'
import formatCurrency from '../../utils/formatCurrency.js'

function ProductDetails() {
  const { id, productId } = useParams()
  const toast = useToast()
  const { user, loading: authLoading } = useAuth()
  const storeSettings = useStoreSettings()
  const [product, setProduct] = useState(null)
  const [relatedProducts, setRelatedProducts] = useState([])
  const [loadedProductId, setLoadedProductId] = useState(null)
  const { addToCart } = useCart()
  const { isInWishlist, toggleWishlist } = useWishlist()
  const [quantity, setQuantity] = useState(1)
  const [wishlistError, setWishlistError] = useState('')
  const [eligibleOrderItems, setEligibleOrderItems] = useState([])
  const [eligibleOrdersProductId, setEligibleOrdersProductId] = useState('')
  const [eligibleOrdersError, setEligibleOrdersError] = useState('')
  const [selectedOrderItemId, setSelectedOrderItemId] = useState('')
  const [reviewRating, setReviewRating] = useState(0)
  const [reviewComment, setReviewComment] = useState('')
  const [submittingReview, setSubmittingReview] = useState(false)

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    let active = true
    productsApi.getById(id || productId)
      .then((result) => {
        if (!active) return
        setProduct(result.product)
        setRelatedProducts(result.relatedProducts)
      })
      .catch((error) => {
        if (!active) return
        setProduct(null)
        toast.error(getApiErrorMessage(error, 'Could not load this product.'))
      })
      .finally(() => {
        if (active) setLoadedProductId(id || productId)
      })
    return () => {
      active = false
    }
  }, [id, productId, toast])

  useEffect(() => {
    if (authLoading || !product?.id || user?.role !== 'customer') return

    let active = true
    ordersApi.getMyOrders()
      .then((orders) => {
        if (!active) return
        const eligible = orders
          .filter((order) => String(order.orderStatus).toUpperCase() === 'DELIVERED')
          .flatMap((order) => order.items
            .filter((item) => item.productId === product.id && !item.reviews?.length)
            .map((item) => ({
              orderId: order.id,
              orderCode: order.code || order.orderCode,
              orderItemId: item.orderItemId || item.id,
            })))
        setEligibleOrderItems(eligible)
        setSelectedOrderItemId((current) =>
          eligible.some((item) => item.orderItemId === current)
            ? current
            : eligible[0]?.orderItemId || '',
        )
        setEligibleOrdersError('')
        setEligibleOrdersProductId(product.id)
      })
      .catch((error) => {
        if (active) {
          setEligibleOrderItems([])
          setEligibleOrdersError(getApiErrorMessage(error, 'Could not check your delivered orders.'))
          setEligibleOrdersProductId(product.id)
        }
      })

    return () => {
      active = false
    }
  }, [authLoading, product?.id, user?.id, user?.role, toast])

  if (loadedProductId !== (id || productId)) {
    return <p className="rounded-2xl bg-white p-8 text-center text-slate-500">Loading product…</p>
  }

  if (!product) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-slate-900">Product not found</h1>
        <Link to="/shop" className="mt-4 inline-block font-semibold text-emerald-700">
          Return to shop
        </Link>
      </section>
    )
  }

  const inStock = product.stock > 0
  const image = product.image || product.imageUrl
  const isWishlisted = isInWishlist(product.id)
  const isDiscounted = Number(product.originalPrice) > Number(product.price)
  const eligibleOrdersLoading = user?.role === 'customer' && eligibleOrdersProductId !== product.id
  const publishedReviews = Array.isArray(product.reviews) ? product.reviews : []
  const averageRating = publishedReviews.length
    ? publishedReviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / publishedReviews.length
    : 0
  const handleWishlistToggle = async (event) => {
    event.preventDefault()
    event.stopPropagation()
    try {
      await toggleWishlist(product)
      setWishlistError('')
      } catch (error) {
        setWishlistError(error.message || 'Wishlist could not be saved. Please try again.')
    }
  }

  const handleAddToCart = () => {
    addToCart(product, quantity)
  }

  const submitReview = async (event) => {
    event.preventDefault()
    const selected = eligibleOrderItems.find((item) => item.orderItemId === selectedOrderItemId)
    if (!selected || !reviewRating || !reviewComment.trim()) {
      toast.error('Choose a delivered order, a star rating, and write a review.')
      return
    }
    setSubmittingReview(true)
    try {
      await ordersApi.submitReviews(selected.orderId, {
        items: [{
          orderItemId: selected.orderItemId,
          rating: reviewRating,
          comment: reviewComment.trim(),
        }],
      })
      setEligibleOrderItems((current) => current.filter((item) => item.orderItemId !== selected.orderItemId))
      setSelectedOrderItemId('')
      setReviewRating(0)
      setReviewComment('')
      window.dispatchEvent(new Event(REVIEW_DATA_CHANGED_EVENT))
      toast.success('Review submitted for approval. Thank you!')
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not submit your review.'))
    } finally {
      setSubmittingReview(false)
    }
  }

  return (
    <div className="space-y-6">
      <Link
        to="/shop"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:text-emerald-800"
      >
        <ArrowLeft aria-hidden="true" size={17} /> Back to shop
      </Link>

      <section className="grid gap-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 lg:grid-cols-2">
        <div className="relative overflow-hidden rounded-2xl bg-emerald-50">
          <ImageWithFallback
            src={image}
            alt={product.name}
            className="h-[360px] w-full rounded-2xl object-cover sm:h-[440px]"
          />
          {isDiscounted && (
            <span className="absolute left-4 top-4 rounded-full bg-[#F04E00] px-3 py-1.5 text-sm font-bold text-white shadow-sm">
              {Math.round((1 - Number(product.price) / Number(product.originalPrice)) * 100)}% OFF
            </span>
          )}
        </div>

        <div className="flex flex-col">
          <p className="text-sm font-semibold text-emerald-700">{product.category}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
            {product.name}
          </h1>
          <p className="mt-2 text-slate-500">{product.unit}</p>
          <p className="mt-3 text-sm font-semibold text-slate-700">
            <span className="text-[#F04E00]">{averageRating.toFixed(1)} ★</span> • {publishedReviews.length} Reviews
          </p>
          <button
            type="button"
            aria-label={`${isWishlisted ? 'Remove' : 'Add'} ${product.name} ${isWishlisted ? 'from' : 'to'} wishlist`}
            aria-pressed={isWishlisted}
            onClick={handleWishlistToggle}
            className="mt-4 inline-flex w-fit items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 transition hover:border-orange-200 hover:bg-orange-50 hover:text-[#F04E00]"
          >
            <Heart
              aria-hidden="true"
              size={17}
              className={isWishlisted ? 'fill-[#F04E00] text-[#F04E00]' : ''}
            />
            {isWishlisted ? 'Saved to Wishlist' : 'Add to Wishlist'}
          </button>
          {wishlistError && (
            <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
              {wishlistError}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-baseline gap-3">
            <p className="text-2xl font-bold text-slate-900">{formatCurrency(product.price)}</p>
            {isDiscounted && (
              <p className="text-base text-slate-400 line-through">
                {formatCurrency(product.originalPrice)}
              </p>
            )}
          </div>
          <p className={`mt-3 text-sm font-semibold ${inStock ? 'text-emerald-700' : 'text-rose-600'}`}>
            {inStock ? `${product.stock} in stock` : 'Currently out of stock'}
          </p>
          <p className="mt-4 w-fit rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
            {storeSettings
              ? `Delivery options: ${(storeSettings.timeSlots || []).map((slot) => typeof slot === 'string' ? slot : slot.name).filter(Boolean).join(', ') || 'Not configured'} • Free over ${formatCurrency(storeSettings.freeDeliveryThreshold)}`
              : 'Delivery information unavailable'}
          </p>
          <p className="mt-5 leading-7 text-slate-600">{product.description}</p>

          <div className="mt-6 rounded-xl bg-slate-50 p-4">
            <h2 className="font-semibold text-slate-900">Nutrition information</h2>
            <dl className="mt-3 grid grid-cols-3 gap-3">
              {Object.entries(product.nutrition || {}).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-800">{value}</dd>
                </div>
              ))}
              <div>
                <dt className="text-xs text-slate-500">Package size</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-800">{product.unit}</dd>
              </div>
            </dl>
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-3 pt-7">
            <div className="flex items-center rounded-xl border border-slate-200 p-1">
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={quantity <= 1}
                onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
              >
                <Minus aria-hidden="true" size={17} />
              </button>
              <span className="min-w-9 text-center font-semibold">{quantity}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={!inStock || quantity >= product.stock}
                onClick={() => setQuantity((value) => Math.min(product.stock, value + 1))}
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
              >
                <Plus aria-hidden="true" size={17} />
              </button>
            </div>
            <button
              type="button"
              disabled={!inStock}
              onClick={handleAddToCart}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <ShoppingCart aria-hidden="true" size={18} />
              {inStock ? 'Add to Cart' : 'Out of stock'}
            </button>
          </div>
        </div>
      </section>

      <section aria-labelledby="product-reviews-heading" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 id="product-reviews-heading" className="text-xl font-extrabold text-[#0E532B]">Customer reviews</h2>
            <p className="mt-1 text-sm text-slate-500">
              {averageRating.toFixed(1)} out of 5 · {publishedReviews.length} published {publishedReviews.length === 1 ? 'review' : 'reviews'}
            </p>
          </div>
          {publishedReviews.length > 0 && (
            <div className="flex items-center gap-1" aria-label={`${averageRating.toFixed(1)} out of 5 stars`}>
              {[1, 2, 3, 4, 5].map((value) => (
                <Star key={value} aria-hidden="true" size={17} className={value <= Math.round(averageRating) ? 'fill-amber-400 text-amber-500' : 'text-slate-300'} />
              ))}
            </div>
          )}
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.75fr)]">
          <div className="space-y-4">
            {publishedReviews.length ? publishedReviews.map((review) => (
              <article key={review.id} className="rounded-xl border border-slate-100 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-slate-800">{review.user?.fullName || 'Verified customer'}</p>
                  <time className="text-xs text-slate-400" dateTime={review.createdAt}>
                    {new Date(review.createdAt).toLocaleDateString()}
                  </time>
                </div>
                <div className="mt-2 flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <Star key={value} aria-hidden="true" size={15} className={value <= review.rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'} />
                  ))}
                  <span className="ml-1 text-xs text-slate-500">{review.rating}/5</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{review.comment}</p>
                {review.adminReply && (
                  <div className="mt-3 rounded-lg bg-emerald-50 p-3">
                    <p className="text-xs font-bold text-emerald-800">Response from the store</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-emerald-900">{review.adminReply}</p>
                  </div>
                )}
              </article>
            )) : (
              <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">No published reviews yet. Be the first verified buyer to share your experience.</p>
            )}
          </div>

          <aside className="rounded-2xl bg-slate-50 p-4 sm:p-5">
            <h3 className="font-bold text-slate-900">Write a review</h3>
            {user?.role === 'customer' ? eligibleOrdersLoading ? (
              <p className="mt-3 text-sm text-slate-500">Checking delivered purchases…</p>
            ) : eligibleOrdersError ? (
              <p role="alert" className="mt-3 text-sm text-rose-700">{eligibleOrdersError}</p>
            ) : eligibleOrderItems.length ? (
              <form onSubmit={submitReview} className="mt-3 space-y-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Delivered order
                  <select
                    value={selectedOrderItemId}
                    onChange={(event) => setSelectedOrderItemId(event.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal"
                  >
                    {eligibleOrderItems.map((item) => (
                      <option key={item.orderItemId} value={item.orderItemId}>{item.orderCode}</option>
                    ))}
                  </select>
                </label>
                <div>
                  <p className="text-xs font-semibold text-slate-700">Your rating</p>
                  <div className="mt-1 flex items-center gap-1" role="group" aria-label="Rate product">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button key={value} type="button" aria-label={`${value} star${value === 1 ? '' : 's'}`} aria-pressed={reviewRating === value} onClick={() => setReviewRating(value)} className="rounded p-1">
                        <Star aria-hidden="true" size={22} className={value <= reviewRating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'} />
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block text-xs font-semibold text-slate-700">
                  Comment
                  <textarea
                    required
                    maxLength="2000"
                    rows="4"
                    value={reviewComment}
                    onChange={(event) => setReviewComment(event.target.value)}
                    className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal"
                    placeholder="Share your experience with this product"
                  />
                </label>
                <button type="submit" disabled={submittingReview} className="w-full rounded-xl bg-[#1E8E3E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0E532B] disabled:opacity-50">
                  {submittingReview ? 'Submitting…' : 'Submit review'}
                </button>
                <p className="text-xs leading-5 text-slate-500">Reviews from delivered purchases are verified and published after moderation.</p>
              </form>
            ) : (
              <p className="mt-3 text-sm leading-6 text-slate-500">You can review this product after an order containing it has been delivered. Each order item can be reviewed once.</p>
            ) : user ? (
              <p className="mt-3 text-sm leading-6 text-slate-500">Sign in with a customer account to review a delivered purchase.</p>
            ) : (
              <p className="mt-3 text-sm leading-6 text-slate-500">
                <Link to="/login" className="font-semibold text-emerald-700 hover:underline">Sign in</Link> with a customer account to review a delivered purchase.
              </p>
            )}
          </aside>
        </div>
      </section>

      <section aria-labelledby="similar-products-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2
            id="similar-products-heading"
            className="text-xl font-extrabold text-[#0E532B]"
          >
            Similar in {product.category}
          </h2>
          <Link
            to={`/shop?category=${encodeURIComponent(categorySlug(product.category))}`}
            className="text-sm font-semibold text-[#1E8E3E] transition hover:text-[#0E532B]"
          >
            View all in {product.category} →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          {relatedProducts.map((relatedProduct) => (
            <ProductCard key={relatedProduct.id} product={relatedProduct} />
          ))}
        </div>
      </section>
    </div>
  )
}

export default ProductDetails
