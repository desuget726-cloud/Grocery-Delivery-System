export function getDeliveryFee(settings, subtotal, freeDelivery = false) {
  if (!settings) return null

  const threshold = Number(settings.freeDeliveryThreshold)
  const standardFee = Number(settings.standardFee)
  if (!Number.isFinite(threshold) || !Number.isFinite(standardFee)) return null

  if (subtotal === 0 || subtotal >= threshold || freeDelivery) {
    return 0
  }

  return standardFee
}
