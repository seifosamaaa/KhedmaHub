const { Op, QueryTypes, Sequelize } = require("sequelize");
const {
  sequelize,
  ServiceRequest,
  Client,
  Provider,
  PublicService,
  Admin,
} = require("../../../models");
const {
  emptyRequestStatusCounts,
  emptyProviderStatusCounts,
} = require("../../../constants/dashboardStatuses");

/**
 * GET /api/dashboard/overview
 *
 * Read-only aggregate feed for the Dashboard Home page.
 *
 * AUTHORIZATION: every authenticated Dashboard account (role "admin" OR
 * "user") may read it. This endpoint deliberately returns only counts for
 * Dashboard accounts — never individual `admins` records (id/email/role) — so
 * it stays consistent with the rule that only role "admin" may manage Users.
 *
 * PII: recent lists expose ids, names, statuses, and timestamps only. Phone,
 * address, coordinates, passwords, and documents are never selected.
 */

const RECENT_LIMIT = 5;
const STALE_PENDING_DAYS = 7;
const TREND_DAYS = 14;

/**
 * Build a zero-filled, ascending list of calendar days ending at `today`
 * (a `YYYY-MM-DD` string produced by the database, so the window always
 * matches the DB's own calendar definition).
 */
function buildCalendarDays(today, days) {
  const [year, month, day] = String(today).split("-").map(Number);
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(year, month - 1, day - i));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

function countsByStatus(rows, emptyCounts) {
  const counts = emptyCounts();

  for (const row of rows) {
    if (row.status in counts) counts[row.status] = Number(row.count);
  }
  return counts;
}

function sumCounts(counts) {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

exports.getOverview = async (req, res) => {
  const { fn, col, literal } = Sequelize;

  const [
    orderStatusRows,
    trendRows,
    [todayRow],
    clientsTotal,
    clientsRecent,
    providerStatusRows,
    providersBlocked,
    providersPendingApprovals,
    servicesTotal,
    usersTotal,
    ordersRecent,
    providersRecent,
    stalePendingOrders,
  ] = await Promise.all([
    // Orders: one GROUP BY gives total + every per-status count.
    ServiceRequest.findAll({
      attributes: ["status", [fn("COUNT", col("id")), "count"]],
      group: ["status"],
      raw: true,
    }),

    // Orders created in the last 14 DB calendar days, bucketed by DB date.
    ServiceRequest.findAll({
      attributes: [
        [fn("DATE_FORMAT", col("createdAt"), "%Y-%m-%d"), "date"],
        [fn("COUNT", col("id")), "count"],
      ],
      where: {
        [Op.and]: [
          literal("createdAt >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)"),
          literal("createdAt < DATE_ADD(CURDATE(), INTERVAL 1 DAY)"),
        ],
      },
      group: [literal("DATE_FORMAT(createdAt, '%Y-%m-%d')")],
      order: [[literal("DATE_FORMAT(createdAt, '%Y-%m-%d')"), "ASC"]],
      raw: true,
    }),

    // DB-side "today" keeps trend boundaries independent of Node's timezone.
    sequelize.query(
      "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today",
      { type: QueryTypes.SELECT }
    ),

    Client.count(),
    Client.findAll({
      attributes: ["id", "name", "createdAt"],
      order: [["createdAt", "DESC"], ["id", "DESC"]],
      limit: RECENT_LIMIT,
    }),

    Provider.findAll({
      attributes: ["status", [fn("COUNT", col("id")), "count"]],
      group: ["status"],
      raw: true,
    }),
    Provider.count({ where: { isBlocked: true } }),
    Provider.count({ where: { status: "pending", isBlocked: false } }),

    PublicService.count(),
    Admin.count(),

    ServiceRequest.findAll({
      attributes: ["id", "status", "createdAt", "clientId", "providerId"],
      order: [["createdAt", "DESC"], ["id", "DESC"]],
      limit: RECENT_LIMIT,
      subQuery: false,
      include: [
        { model: Client, attributes: ["id", "name"] },
        { model: Provider, attributes: ["id", "name"] },
      ],
    }),

    Provider.findAll({
      attributes: ["id", "name", "status", "createdAt"],
      order: [["createdAt", "DESC"], ["id", "DESC"]],
      limit: RECENT_LIMIT,
    }),

    ServiceRequest.count({
      where: {
        status: "pending",
        createdAt: { [Op.lt]: literal("DATE_SUB(NOW(), INTERVAL 7 DAY)") },
      },
    }),
  ]);

  const ordersPerStatus = countsByStatus(orderStatusRows, emptyRequestStatusCounts);
  const providersPerStatus = countsByStatus(providerStatusRows, emptyProviderStatusCounts);

  const trendByDate = new Map(
    trendRows.map((row) => [String(row.date), Number(row.count)])
  );
  const createdLast14Days = buildCalendarDays(todayRow.today, TREND_DAYS).map(
    (date) => ({ date, count: trendByDate.get(date) || 0 })
  );

  const ordersTotal = sumCounts(ordersPerStatus);
  const providersTotal = sumCounts(providersPerStatus);

  res.json({
    generatedAt: new Date().toISOString(),

    orders: {
      total: ordersTotal,
      perStatus: ordersPerStatus,
      createdLast14Days,
      recent: ordersRecent.map((row) => ({
        id: row.id,
        status: row.status,
        createdAt: row.createdAt,
        client: row.Client
          ? { id: row.Client.id, name: row.Client.name }
          : null,
        provider: row.Provider
          ? { id: row.Provider.id, name: row.Provider.name }
          : null,
      })),
    },

    clients: {
      total: clientsTotal,
      recent: clientsRecent.map((row) => ({
        id: row.id,
        name: row.name,
        createdAt: row.createdAt,
      })),
    },

    providers: {
      total: providersTotal,
      perStatus: providersPerStatus,
      blocked: providersBlocked,
      pendingApprovals: providersPendingApprovals,
      recent: providersRecent.map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        createdAt: row.createdAt,
      })),
    },

    services: {
      total: servicesTotal,
    },

    // Aggregate only: individual Dashboard account records stay admin-only.
    users: {
      total: usersTotal,
    },

    attention: {
      pendingProviderApprovals: providersPendingApprovals,
      pendingOrdersOlderThanDays: STALE_PENDING_DAYS,
      pendingOrdersOldCount: stalePendingOrders,
      awaitingClientConfirmation: ordersPerStatus.awaiting_client_confirmation,
    },
  });
};
