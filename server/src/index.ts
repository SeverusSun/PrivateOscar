import { buildApp } from './app.js'
import { config } from './config.js'
import { prisma } from './db.js'
import { runMaintenance } from './maintenance.js'

const app = await buildApp()

try {
  await app.listen({ port: config.port, host: config.host })
} catch (error) {
  app.log.error(error)
  await prisma.$disconnect()
  process.exit(1)
}

async function maintain() {
  try {
    const result = await runMaintenance()
    if (result.sessionsPruned > 0 || result.pruned > 0 || result.aggregated > 0) {
      app.log.info(result, 'maintenance finished')
    }
  } catch (error) {
    app.log.error(error, 'maintenance failed')
  }
}

void maintain()
const maintenanceTimer = setInterval(() => { void maintain() }, 6 * 60 * 60 * 1000)
maintenanceTimer.unref()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    clearInterval(maintenanceTimer)
    await app.close()
    await prisma.$disconnect()
    process.exit(0)
  })
}
