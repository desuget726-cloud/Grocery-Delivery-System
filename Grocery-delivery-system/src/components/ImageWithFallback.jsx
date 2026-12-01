import { Image } from 'lucide-react'
import { useState } from 'react'

function ImageWithFallback({ src, alt, className = '' }) {
  const [failedSrc, setFailedSrc] = useState(null)

  if (!src || failedSrc === src) {
    return (
      <div
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        className={`flex items-center justify-center bg-emerald-50 text-emerald-300 ${className}`}
      >
        <Image aria-hidden="true" size={36} strokeWidth={1.5} />
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailedSrc(src)}
      className={className}
    />
  )
}

export default ImageWithFallback
