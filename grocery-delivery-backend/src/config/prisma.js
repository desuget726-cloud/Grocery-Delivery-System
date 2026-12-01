const { PrismaClient } = require('@prisma/client')

const retryableReadOperations = new Set([
  'aggregate',
  'count',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'findUnique',
  'findUniqueOrThrow',
  'groupBy',
])
const retryDelays = [400, 600]
const transientConnectionErrors = new Set(['P1001', 'P1017'])

function isTransientConnectionError(error) {
  return transientConnectionErrors.has(error?.code) || transientConnectionErrors.has(error?.cause?.code)
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

const prisma =
  globalThis.prismaClient ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (!retryableReadOperations.has(operation)) return query(args)

          for (let attempt = 0; ; attempt += 1) {
            try {
              return await query(args)
            } catch (error) {
              if (!isTransientConnectionError(error) || attempt >= retryDelays.length) throw error
              await wait(retryDelays[attempt])
            }
          }
        },
      },
    },
  })

if (process.env.NODE_ENV !== 'production') {
  globalThis.prismaClient = prisma
}

module.exports = prisma
