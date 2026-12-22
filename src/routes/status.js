import { Router } from 'express';

/**
 * Sistem Durumu (Observability) uç noktası.
 * Güvenlik gereği DATABASE_URL veya hiçbir gizli değer ASLA döndürülmez.
 *
 * @param {{ isDatabaseConfigured: Function, checkDatabaseHealth: Function }} db
 * @param {string} appVersion
 */
export function createStatusRouter(db, appVersion) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const databaseConfigured = Boolean(db.isDatabaseConfigured());
    const databaseConnected = databaseConfigured ? Boolean(await db.checkDatabaseHealth()) : false;

    res.json({
      app: 'BarkoSağlık',
      version: appVersion,
      uptimeSeconds: Math.floor(process.uptime()),
      databaseConfigured,
      databaseConnected,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
