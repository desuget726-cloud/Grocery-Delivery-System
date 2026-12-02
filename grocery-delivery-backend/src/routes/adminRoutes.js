const express = require('express')
const authMiddleware = require('../middleware/authMiddleware')
const roleMiddleware = require('../middleware/roleMiddleware')
const { asyncHandler } = require('../utils/http')
const admin = require('../controllers/adminController')
const commerce = require('../controllers/commerceController')
const deliveryZones = require('../controllers/deliveryZoneController')
const settlements = require('../controllers/dailySettlementController')

const router = express.Router()
router.use(authMiddleware, roleMiddleware('ADMIN'))
router.get('/dashboard', asyncHandler(admin.dashboard))
router.get('/revenue/weekly', asyncHandler(admin.weeklyRevenue))
router.get('/inventory/low-stock', asyncHandler(admin.listProductsInventory))
router.get('/inventory/movements', asyncHandler(admin.listStockMovements))
router.get('/audit-logs', asyncHandler(admin.auditLogs))
router.get('/orders/:id', asyncHandler(admin.adminOrderDetail))
router.get('/delivery-staff/:id/daily-report', asyncHandler(settlements.adminRiderReport))
router.post('/daily-settlements/:id/confirm', asyncHandler(settlements.confirmSettlement))
router.get('/delivery-zones', asyncHandler(deliveryZones.listAll))
router.post('/delivery-zones', asyncHandler(deliveryZones.create))
router.patch('/delivery-zones/:id', asyncHandler(deliveryZones.update))
router.delete('/delivery-zones/:id', asyncHandler(deliveryZones.remove))

for (const group of ['customers', 'delivery-staff']) {
  router.get(`/${group}`, asyncHandler(commerce.listStaff))
  router.post(`/${group}`, asyncHandler(commerce.createStaff))
  router.put(`/${group}/:id`, asyncHandler(commerce.updateStaff))
  router.delete(`/${group}/:id`, asyncHandler(commerce.deleteStaff))
}

module.exports = router
