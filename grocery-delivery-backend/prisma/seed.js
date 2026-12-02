require('dotenv').config()

const prisma = require('../src/config/prisma')

async function main() {
  const existingZones = await prisma.deliveryZone.count()
  if (existingZones === 0) {
    await prisma.deliveryZone.createMany({
      data: [
        { name: 'Bole', deliveryFee: 40 },
        { name: 'Kazanchis', deliveryFee: 50 },
        { name: 'CMC', deliveryFee: 75 },
        { name: 'Piassa', deliveryFee: 50 },
        { name: 'Sarbet', deliveryFee: 45 },
      ],
      skipDuplicates: true,
    })
  }
  console.log('Delivery zones are seeded.')
}

main()
  .catch((error) => {
    console.error('Database seed failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
