const bearerSecurity = [{ bearerAuth: [] }]
const objectResponse = {
  type: 'object',
  additionalProperties: true,
}
const errorSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
  },
}

function jsonResponse(description, schema = objectResponse) {
  return {
    description,
    content: { 'application/json': { schema } },
  }
}

function jsonBody(schemaName, description = 'Request payload') {
  return {
    required: true,
    description,
    content: {
      'application/json': {
        schema: { $ref: `#/components/schemas/${schemaName}` },
      },
    },
  }
}

function operation(tag, summary, options = {}) {
  const successCode = options.successCode || 200
  const responses = {
    [successCode]: jsonResponse(
      options.successDescription || 'Successful response',
      options.responseSchema,
    ),
    400: jsonResponse('Invalid request', errorSchema),
    500: jsonResponse('Unexpected server error', errorSchema),
    ...options.responses,
  }
  if (options.protected) responses[401] = jsonResponse('Authentication is required', errorSchema)

  return {
    tags: [tag],
    summary,
    ...(options.description ? { description: options.description } : {}),
    ...(options.protected ? { security: bearerSecurity } : {}),
    ...(options.security ? { security: options.security } : {}),
    ...(options.parameters ? { parameters: options.parameters } : {}),
    ...(options.body ? { requestBody: jsonBody(options.body, options.bodyDescription) } : {}),
    responses,
  }
}

const idParameter = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string' },
}
const queryParameter = (name, description, schema = { type: 'string' }) => ({
  name,
  in: 'query',
  required: false,
  description,
  schema,
})
const adminOnly = 'Requires a JWT for a user with the ADMIN role.'
const customerOnly = 'Requires a JWT for a user with the CUSTOMER role.'
const deliveryOnly = 'Requires a JWT for a user with the DELIVERY role.'

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'Grocery Delivery API',
    version: '1.0.0',
    description: 'Interactive API documentation for the Grocery Delivery backend.',
  },
  servers: [
    { url: 'http://localhost:5000', description: 'Local development server' },
  ],
  tags: [
    { name: 'Auth', description: 'Registration, sign-in, and password recovery.' },
    { name: 'Catalog', description: 'Product and category browsing and administration.' },
    { name: 'Orders & Checkout', description: 'Orders, order assignment, and Chapa checkout.' },
    { name: 'Reviews', description: 'Verified customer product reviews, moderation, and review statistics.' },
    { name: 'Delivery Zones', description: 'Public active zones and admin zone management.' },
    { name: 'Delivery / Rider', description: 'Delivery staff dashboard and delivery completion.' },
    { name: 'Admin', description: 'Administrative dashboards, users, audit logs, and store settings.' },
  ],
  paths: {
    '/api/delivery-zones': {
      get: operation('Delivery Zones', 'List active delivery zones', {
        successDescription: 'Active delivery zones sorted by name.',
      }),
    },
    '/api/admin/delivery-zones': {
      get: operation('Delivery Zones', 'List all delivery zones', {
        protected: true,
        description: adminOnly,
      }),
      post: operation('Delivery Zones', 'Create a delivery zone', {
        protected: true,
        description: adminOnly,
        body: 'DeliveryZoneCreateRequest',
        successCode: 201,
      }),
    },
    '/api/admin/delivery-zones/{id}': {
      parameters: [idParameter],
      patch: operation('Delivery Zones', 'Update a delivery zone', {
        protected: true,
        description: adminOnly,
        body: 'DeliveryZoneUpdateRequest',
      }),
      delete: operation('Delivery Zones', 'Delete a delivery zone', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/auth/login': {
      post: operation('Auth', 'Sign in with email and password', {
        body: 'LoginRequest',
        responseSchema: { $ref: '#/components/schemas/AuthResponse' },
        responses: { 401: jsonResponse('Invalid credentials', errorSchema) },
      }),
    },
    '/api/auth/register': {
      post: operation('Auth', 'Register a customer account', {
        body: 'RegisterRequest',
        successCode: 201,
        responseSchema: { $ref: '#/components/schemas/AuthResponse' },
        responses: { 409: jsonResponse('An account already uses this email', errorSchema) },
      }),
    },
    '/api/auth/google': {
      post: operation('Auth', 'Sign in with Google', {
        body: 'GoogleSignInRequest',
        responseSchema: { $ref: '#/components/schemas/AuthResponse' },
      }),
    },
    '/api/auth/forgot-password': {
      post: operation('Auth', 'Request a password-reset code', { body: 'ForgotPasswordRequest' }),
    },
    '/api/auth/verify-reset-code': {
      post: operation('Auth', 'Verify a password-reset code', { body: 'VerifyResetCodeRequest' }),
    },
    '/api/auth/reset-password': {
      post: operation('Auth', 'Set a new password using a reset token', { body: 'ResetPasswordRequest' }),
    },
    '/api/auth/me': {
      get: operation('Auth', 'Get the authenticated user profile', {
        protected: true,
        responses: { 404: jsonResponse('User not found', errorSchema) },
      }),
    },
    '/api/products': {
      get: operation('Catalog', 'List and filter products', {
        security: [{}, ...bearerSecurity],
        parameters: [
          queryParameter('search', 'Search product name, description, or SKU.'),
          queryParameter('category', 'Category ID or slug.'),
          queryParameter('onSale', 'Return discounted products only.', { type: 'boolean' }),
          queryParameter('maxPrice', 'Maximum product price.', { type: 'number', minimum: 0 }),
          queryParameter('sort', 'Sort order: price-asc, price-desc, newest, name, popular, or featured.'),
          queryParameter('includeInactive', 'Admins may set true to include inactive products.', { type: 'boolean' }),
        ],
      }),
      post: operation('Catalog', 'Create a product', {
        protected: true,
        description: adminOnly,
        body: 'ProductCreateRequest',
        successCode: 201,
      }),
    },
    '/api/products/{id}': {
      parameters: [idParameter],
      get: operation('Catalog', 'Get a product and related products', {
        responses: { 404: jsonResponse('Product not found', errorSchema) },
      }),
      put: operation('Catalog', 'Update a product', {
        protected: true,
        description: adminOnly,
        body: 'ProductUpdateRequest',
      }),
      delete: operation('Catalog', 'Archive a product', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/products/{id}/stock': {
      parameters: [idParameter],
      patch: operation('Catalog', 'Adjust product stock', {
        protected: true,
        description: adminOnly,
        body: 'StockAdjustmentRequest',
      }),
    },
    '/api/categories': {
      get: operation('Catalog', 'List categories', {
        security: [{}, ...bearerSecurity],
        parameters: [
          queryParameter('includeInactive', 'Admins may set true to include inactive categories.', { type: 'boolean' }),
        ],
      }),
      post: operation('Catalog', 'Create a category', {
        protected: true,
        description: adminOnly,
        body: 'CategoryCreateRequest',
        successCode: 201,
      }),
    },
    '/api/categories/{id}': {
      parameters: [idParameter],
      get: operation('Catalog', 'Get a category and its products', {
        responses: { 404: jsonResponse('Category not found', errorSchema) },
      }),
      put: operation('Catalog', 'Update a category', {
        protected: true,
        description: adminOnly,
        body: 'CategoryUpdateRequest',
      }),
      delete: operation('Catalog', 'Delete a category', {
        protected: true,
        description: adminOnly,
        responses: { 409: jsonResponse('Category still contains products', errorSchema) },
      }),
    },
    '/api/orders': {
      get: operation('Orders & Checkout', 'List orders (admin)', {
        protected: true,
        description: adminOnly,
        parameters: [
          queryParameter('status', 'Filter by order status.'),
          queryParameter('search', 'Search by order code, customer name, or email.'),
        ],
      }),
      post: operation('Orders & Checkout', 'Place an order', {
        protected: true,
        description: customerOnly,
        body: 'CreateOrderRequest',
        successCode: 201,
      }),
    },
    '/api/orders/my-orders': {
      get: operation('Orders & Checkout', "List the authenticated customer's orders", {
        protected: true,
        description: customerOnly + ' Includes the delivery PIN and assigned rider name/phone for the customer.',
      }),
    },
    '/api/orders/{id}/reviews': {
      parameters: [idParameter],
      post: operation('Reviews', 'Submit product reviews and a delivery rating for a delivered order', {
        protected: true,
        description: customerOnly,
        body: 'SubmitOrderReviewsRequest',
      }),
    },
    '/api/orders/{id}/status': {
      parameters: [idParameter],
      patch: operation('Orders & Checkout', 'Update an order status', {
        protected: true,
        description: adminOnly,
        body: 'OrderStatusRequest',
      }),
    },
    '/api/orders/{id}/collect-cod': {
      parameters: [idParameter],
      post: operation('Orders & Checkout', 'Collect COD cash and mark the order delivered', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/orders/{id}/assign-rider': {
      parameters: [idParameter],
      patch: operation('Orders & Checkout', 'Assign or unassign a delivery rider', {
        protected: true,
        description: adminOnly,
        body: 'AssignRiderRequest',
      }),
    },
    '/api/orders/{id}/pay-chapa': {
      parameters: [idParameter],
      post: operation('Orders & Checkout', 'Retry a Chapa payment for an order', {
        protected: true,
        description: customerOnly,
      }),
    },
    '/api/reviews': {
      get: operation('Reviews', 'List published reviews', {
        parameters: [queryParameter('productId', 'Filter published reviews by product ID.')],
      }),
      post: operation('Reviews', 'Submit a verified product review', {
        protected: true,
        description: customerOnly,
        body: 'CreateReviewRequest',
        successCode: 201,
      }),
    },
    '/api/reviews/manage': {
      get: operation('Reviews', 'List reviews for moderation', {
        protected: true,
        description: adminOnly,
        parameters: [queryParameter('status', 'Filter by PENDING, PUBLISHED, or HIDDEN status.')],
      }),
    },
    '/api/reviews/manage/summary': {
      get: operation('Reviews', 'Get database-backed review and delivery-rating statistics', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/reviews/{id}': {
      parameters: [idParameter],
      patch: operation('Reviews', 'Publish, hide, or reply to a customer review', {
        protected: true,
        description: adminOnly,
        body: 'ModerateReviewRequest',
      }),
      delete: operation('Reviews', 'Delete a customer review', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/payments/chapa/initialize': {
      post: operation('Orders & Checkout', 'Initialize Chapa checkout for an order', {
        protected: true,
        description: customerOnly,
        body: 'ChapaInitializeRequest',
      }),
    },
    '/api/payments/chapa/verify/{txRef}': {
      parameters: [{
        name: 'txRef',
        in: 'path',
        required: true,
        schema: { type: 'string' },
      }],
      get: operation('Orders & Checkout', 'Verify a Chapa transaction', {
        protected: true,
        description: "Requires the owning customer's JWT or an ADMIN JWT.",
        responses: { 404: jsonResponse('Payment transaction not found', errorSchema) },
      }),
    },
    '/api/payments/chapa/verify': {
      post: operation('Orders & Checkout', 'Verify a Chapa transaction by reference', {
        protected: true,
        description: "Requires the owning customer's JWT or an ADMIN JWT.",
        body: 'ChapaVerifyRequest',
      }),
    },
    '/api/delivery/dashboard': {
      get: operation('Delivery / Rider', 'Get rider availability, assigned zone, and assigned orders', {
        protected: true,
        description: deliveryOnly + ' Active and completed assigned orders are included; delivery PINs are never returned to riders.',
      }),
    },
    '/api/delivery/daily-report': {
      get: operation('Delivery / Rider', 'Get the rider daily order and COD report', {
        protected: true,
        description: deliveryOnly + ' Dates are local calendar dates in DAILY_REPORT_TIME_ZONE (defaults to Africa/Addis_Ababa). The report separates unlinked active deliveries from submitted/settled batches.',
        parameters: [queryParameter('date', 'Report date in YYYY-MM-DD format.')],
      }),
    },
    '/api/delivery/daily-settlements': {
      post: operation('Delivery / Rider', 'Submit an end-of-day COD cash handover request', {
        protected: true,
        description: deliveryOnly + ' Creates the next settlement batch from unsettled deliveries on the selected date, links those orders to it, and computes its COD amount. Multiple batches may be submitted per date.',
        body: 'DailySettlementRequest',
        successCode: 201,
      }),
    },
    '/api/delivery/orders/{id}/complete': {
      parameters: [idParameter],
      post: operation('Delivery / Rider', 'Complete an assigned delivery', {
        protected: true,
        description: deliveryOnly + ' Requires the customer-provided four-digit PIN and does not return the PIN.',
        body: 'CompleteDeliveryRequest',
      }),
    },
    '/api/admin/dashboard': {
      get: operation('Admin', 'Get administrative dashboard metrics and recent transactions', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/admin/audit-logs': {
      get: operation('Admin', 'List audit log entries', {
        protected: true,
        description: adminOnly,
        parameters: [
          queryParameter('page', 'Page number.', { type: 'integer', minimum: 1 }),
          queryParameter('limit', 'Page size.', { type: 'integer', minimum: 1, maximum: 100 }),
          queryParameter('from', 'Filter entries from this date-time.'),
          queryParameter('role', 'Filter by actor role.'),
        ],
      }),
    },
    '/api/admin/customers': {
      get: operation('Admin', 'List customer accounts', {
        protected: true,
        description: adminOnly,
        parameters: [queryParameter('status', 'Filter by ACTIVE or SUSPENDED status.')],
      }),
      post: operation('Admin', 'Create a customer account', {
        protected: true,
        description: adminOnly,
        body: 'CreateStaffRequest',
        successCode: 201,
      }),
    },
    '/api/admin/customers/{id}': {
      parameters: [idParameter],
      put: operation('Admin', 'Update a customer account', {
        protected: true,
        description: adminOnly,
        body: 'UpdateStaffRequest',
      }),
      delete: operation('Admin', 'Delete a customer account', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/admin/delivery-staff': {
      get: operation('Admin', 'List delivery staff accounts', {
        protected: true,
        description: adminOnly,
        parameters: [queryParameter('status', 'Filter by ACTIVE or SUSPENDED status.')],
      }),
      post: operation('Admin', 'Create a delivery staff account', {
        protected: true,
        description: adminOnly,
        body: 'CreateStaffRequest',
        successCode: 201,
      }),
    },
    '/api/admin/delivery-staff/{id}': {
      parameters: [idParameter],
      put: operation('Admin', 'Update a delivery staff account', {
        protected: true,
        description: adminOnly,
        body: 'UpdateStaffRequest',
      }),
      delete: operation('Admin', 'Delete a delivery staff account', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/admin/delivery-staff/{id}/daily-report': {
      parameters: [idParameter],
      get: operation('Admin', 'View a rider daily report and settlement batches', {
        protected: true,
        description: adminOnly + ' Active/unsettled deliveries and submitted/settled batches are returned separately.',
        parameters: [queryParameter('date', 'Report date in YYYY-MM-DD format.')],
      }),
    },
    '/api/admin/daily-settlements/{id}/confirm': {
      parameters: [idParameter],
      post: operation('Admin', 'Confirm cash receipt and settle a rider handover', {
        protected: true,
        description: adminOnly + ' Confirms the specific batch, atomically decrements the rider COD balance by that batch amount, and audit logs the action.',
      }),
    },
    '/api/admin/orders/{id}': {
      parameters: [idParameter],
      get: operation('Admin', 'Get an order with administrative details', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/admin/revenue/weekly': {
      get: operation('Admin', 'Get weekly revenue data', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/admin/inventory/low-stock': {
      get: operation('Admin', 'List products with low stock', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/admin/inventory/movements': {
      get: operation('Admin', 'List stock movements', {
        protected: true,
        description: adminOnly,
      }),
    },
    '/api/settings/public': {
      get: operation('Admin', 'Get public store settings'),
    },
    '/api/settings': {
      put: operation('Admin', 'Update store settings', {
        protected: true,
        description: adminOnly,
        body: 'SettingsUpdateRequest',
      }),
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Paste the token returned by /api/auth/login. Do not add the Bearer prefix.',
      },
    },
    schemas: {
      AuthResponse: {
        type: 'object',
        required: ['token', 'user'],
        properties: {
          token: { type: 'string', description: 'JWT bearer token for protected routes.' },
          user: { type: 'object', additionalProperties: true },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', format: 'password' },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['fullName', 'email', 'password'],
        properties: {
          fullName: { type: 'string' },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8, format: 'password' },
          phone: { type: 'string', nullable: true },
        },
      },
      GoogleSignInRequest: {
        type: 'object',
        properties: {
          credential: { type: 'string', description: 'Google ID token.' },
          accessToken: { type: 'string', description: 'Google access token.' },
        },
        anyOf: [{ required: ['credential'] }, { required: ['accessToken'] }],
      },
      ForgotPasswordRequest: {
        type: 'object',
        required: ['email'],
        properties: { email: { type: 'string', format: 'email' } },
      },
      VerifyResetCodeRequest: {
        type: 'object',
        required: ['email', 'otp'],
        properties: {
          email: { type: 'string', format: 'email' },
          otp: { type: 'string', pattern: '^\\d{6}$' },
        },
      },
      ResetPasswordRequest: {
        type: 'object',
        required: ['resetToken', 'newPassword'],
        properties: {
          resetToken: { type: 'string' },
          newPassword: { type: 'string', minLength: 8, format: 'password' },
        },
        DailySettlementRequest: {
          type: 'object',
          required: ['date'],
          properties: {
            date: { type: 'string', format: 'date' },
            note: { type: 'string', maxLength: 1000 },
          },
        },
      },
      ProductFields: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          sku: { type: 'string' },
          categoryId: { type: 'string' },
          categorySlug: { type: 'string' },
          categoryName: { type: 'string' },
          description: { type: 'string' },
          price: { type: 'number', minimum: 0 },
          compareAtPrice: { type: 'number', minimum: 0, nullable: true },
          unit: { type: 'string' },
          stock: { type: 'integer', minimum: 0 },
          lowStockThreshold: { type: 'integer', minimum: 0 },
          expiryDate: { type: 'string', format: 'date-time', nullable: true },
          supplier: { type: 'string' },
          image: { type: 'string' },
          isFeatured: { type: 'boolean' },
          isActive: { type: 'boolean' },
        },
        additionalProperties: true,
      },
      ProductCreateRequest: {
        allOf: [{ $ref: '#/components/schemas/ProductFields' }],
        required: ['name', 'sku', 'price', 'unit'],
        description: 'A category selector is also required: categoryId, categorySlug, or categoryName.',
      },
      ProductUpdateRequest: {
        $ref: '#/components/schemas/ProductFields',
      },
      StockAdjustmentRequest: {
        type: 'object',
        required: ['quantity'],
        properties: {
          quantity: { type: 'integer', not: { enum: [0] } },
          type: { type: 'string', enum: ['RESTOCK', 'SALE', 'DAMAGED', 'EXPIRED'] },
          note: { type: 'string' },
        },
      },
      CategoryCreateRequest: {
        type: 'object',
        required: ['name', 'slug'],
        properties: {
          name: { type: 'string' },
          slug: { type: 'string' },
          description: { type: 'string' },
          image: { type: 'string' },
          displayOrder: { type: 'integer', minimum: 0 },
          isActive: { type: 'boolean' },
          isFeatured: { type: 'boolean' },
        },
      },
      CategoryUpdateRequest: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          slug: { type: 'string' },
          description: { type: 'string' },
          image: { type: 'string' },
          displayOrder: { type: 'integer', minimum: 0 },
          isActive: { type: 'boolean' },
          isFeatured: { type: 'boolean' },
        },
      },
      CreateOrderRequest: {
        type: 'object',
        required: ['items', 'deliveryZone', 'deliveryStreet', 'timeSlot', 'paymentMethod'],
        properties: {
          items: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              required: ['productId', 'qty'],
              properties: {
                productId: { type: 'string' },
                qty: { type: 'integer', minimum: 1 },
              },
              DeliveryZoneCreateRequest: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', minLength: 1, maxLength: 100 },
                  deliveryFee: { type: 'number', minimum: 0, default: 0 },
                  isActive: { type: 'boolean', default: true },
                },
              },
              DeliveryZoneUpdateRequest: {
                type: 'object',
                properties: {
                  name: { type: 'string', minLength: 1, maxLength: 100 },
                  deliveryFee: { type: 'number', minimum: 0 },
                  isActive: { type: 'boolean' },
                },
                minProperties: 1,
              },
            },
          },
          deliveryZone: { type: 'string' },
          deliveryStreet: { type: 'string' },
          customerPhone: { type: 'string' },
          timeSlot: { type: 'string' },
          paymentMethod: { type: 'string', enum: ['COD', 'CHAPA', 'CBE_BIRR', 'TELEBIRR'] },
          couponCode: { type: 'string' },
        },
      },
      SubmitOrderReviewsRequest: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              required: ['orderItemId', 'rating', 'comment'],
              properties: {
                orderItemId: { type: 'string' },
                rating: { type: 'integer', minimum: 1, maximum: 5 },
                comment: { type: 'string', minLength: 1, maxLength: 2000 },
              },
            },
          },
          deliveryRating: { type: 'integer', minimum: 1, maximum: 5, nullable: true },
        },
        anyOf: [{ required: ['items'] }, { required: ['deliveryRating'] }],
      },
      CreateReviewRequest: {
        type: 'object',
        required: ['orderItemId', 'rating', 'comment'],
        properties: {
          orderItemId: { type: 'string' },
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          comment: { type: 'string', minLength: 1, maxLength: 2000 },
        },
      },
      ModerateReviewRequest: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['PENDING', 'PUBLISHED', 'HIDDEN'] },
          adminReply: { type: 'string', nullable: true, maxLength: 2000 },
        },
        minProperties: 1,
      },
      OrderStatusRequest: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELED'],
          },
          orderStatus: {
            type: 'string',
            enum: ['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELED'],
          },
        },
        anyOf: [{ required: ['status'] }, { required: ['orderStatus'] }],
      },
      AssignRiderRequest: {
        type: 'object',
        properties: {
          riderId: { type: 'string', nullable: true, description: 'Set null to unassign the rider.' },
        },
        required: ['riderId'],
      },
      ChapaInitializeRequest: {
        type: 'object',
        required: ['orderId'],
        properties: { orderId: { type: 'string' } },
      },
      ChapaVerifyRequest: {
        type: 'object',
        required: ['txRef'],
        properties: { txRef: { type: 'string' } },
      },
      CompleteDeliveryRequest: {
        type: 'object',
        required: ['deliveryOtp', 'verifiedItemIds'],
        properties: {
          deliveryOtp: { type: 'string', pattern: '^\\d{4}$' },
          verifiedItemIds: { type: 'array', items: { type: 'string' } },
          cashCollected: { type: 'boolean' },
          note: { type: 'string' },
        },
      },
      CreateStaffRequest: {
        type: 'object',
        required: ['fullName', 'email', 'password'],
        properties: {
          fullName: { type: 'string' },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8, format: 'password' },
          phone: { type: 'string' },
          vehicleType: { type: 'string' },
          plateNumber: { type: 'string' },
          assignedZone: { type: 'string' },
        },
      },
      UpdateStaffRequest: {
        type: 'object',
        properties: {
          fullName: { type: 'string' },
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
          status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] },
          isOnline: { type: 'boolean' },
          vehicleType: { type: 'string' },
          plateNumber: { type: 'string' },
          assignedZone: { type: 'string' },
        },
      },
      SettingsUpdateRequest: {
        type: 'object',
        properties: {
          storeName: { type: 'string' },
          tagline: { type: 'string' },
          supportEmail: { type: 'string', format: 'email' },
          supportPhone: { type: 'string' },
          warehouseAddress: { type: 'string' },
          logoUrl: { type: 'string' },
          isStoreOpen: { type: 'boolean' },
          maintenanceMessage: { type: 'string' },
          freeDeliveryThreshold: { type: 'number', minimum: 0 },
          standardFee: { type: 'number', minimum: 0 },
          expressFee: { type: 'number', minimum: 0 },
          minOrderAmount: { type: 'number', minimum: 0 },
          vatRate: { type: 'number', minimum: 0 },
          requireDeliveryOtp: { type: 'boolean' },
          paymentGateways: { type: 'object', additionalProperties: { type: 'boolean' } },
          timeSlots: { type: 'array', items: { type: 'string' } },
        },
        minProperties: 1,
      },
    },
  },
}
