const express = require('express')
const { asyncHandler } = require('../utils/http')
const controller = require('../controllers/deliveryZoneController')

const router = express.Router()
router.get('/', asyncHandler(controller.listActive))

module.exports = router
