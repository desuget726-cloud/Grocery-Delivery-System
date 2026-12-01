require('dotenv').config()

const prisma = require('../src/config/prisma')

async function main() {
  console.log('Demo data seeding is disabled. Populate the database with verified store data.')
}

main()
  .catch((error) => {
    console.error('Database seed failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
