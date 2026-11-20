#!/usr/bin/env node
"use strict";

/**
 * Local-only demo data for the Dashboard "Daily Orders — Last 14 Days" chart.
 *
 * Usage:
 *   node scripts-qa/seed-dashboard-chart-demo.cjs          # seed demo orders
 *   node scripts-qa/seed-dashboard-chart-demo.cjs --cleanup # delete only demo orders
 *
 * Safety:
 * - Refuses to run unless NODE_ENV=development.
 * - Refuses to run unless DB_HOST is localhost/127.0.0.1/::1.
 * - Refuses to run unless DB_NAME is exactly dakrory_backend.
 * - Only inserts/deletes rows whose note starts with DEMO_NOTE_MARKER.
 * - Never modifies or deletes real existing orders.
 * - Idempotent: if demo rows already exist, seeding does nothing.
 * - Uses a MySQL advisory lock to prevent concurrent duplicate seeding.
 * - Cleanup checks dependent review rows and aborts instead of deleting them.
 */

const path = require("path");

const DEMO_NOTE_MARKER = "KHEDMAHUB_DASHBOARD_CHART_DEMO";
const EXPECTED_DATABASE_NAME = "dakrory_backend";
const ADVISORY_LOCK_NAME = "khedmahub_dashboard_chart_demo_seed";
const ADVISORY_LOCK_TIMEOUT_SECONDS = 10;

const DEMO_STATUSES = [
  "accepted",
  "completed",
  "cancelled",
  "rejected",
  "awaiting_client_confirmation",
];

// Illustrative distribution for the actual last 14 calendar days.
// Zeros are intentional. Counts are not a required contract.
const DEMO_DAILY_COUNTS = [10, 5, 3, 15, 0, 1, 7, 0, 4, 12, 2, 0, 6, 8];

function fail(message) {
  throw new Error(message);
}

function isLocalHost(host) {
  const value = String(host || "").trim().toLowerCase();
  return value === "127.0.0.1" || value === "localhost" || value === "::1";
}

async function main() {
  require(path.join(__dirname, "..", "node_modules/dotenv")).config({
    path: path.join(__dirname, "..", ".env"),
  });

  if (String(process.env.NODE_ENV || "").toLowerCase() !== "development") {
    fail("NODE_ENV must be 'development'. Refusing to run.");
  }
  if (!isLocalHost(process.env.DB_HOST)) {
    fail(`DB_HOST must be local (127.0.0.1/localhost). Got: ${process.env.DB_HOST}`);
  }
  if (String(process.env.DB_NAME || "") !== EXPECTED_DATABASE_NAME) {
    fail(`DB_NAME must be '${EXPECTED_DATABASE_NAME}'. Got: ${process.env.DB_NAME}`);
  }
  if (DEMO_DAILY_COUNTS.length !== 14) {
    fail(`DEMO_DAILY_COUNTS must contain exactly 14 entries. Got: ${DEMO_DAILY_COUNTS.length}`);
  }
  if (!DEMO_DAILY_COUNTS.every((count) => Number.isInteger(count) && count >= 0)) {
    fail("DEMO_DAILY_COUNTS must contain only non-negative integers.");
  }

  const expectedTotal = DEMO_DAILY_COUNTS.reduce((sum, count) => sum + count, 0);

  const mysql = require(path.join(__dirname, "..", "node_modules/mysql2/promise"));

  let conn;
  let lockAcquired = false;

  try {
    conn = await mysql.createConnection({
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "dakrory_backend",
    });

    const [lockRows] = await conn.query("SELECT GET_LOCK(?, ?) AS acquired", [
      ADVISORY_LOCK_NAME,
      ADVISORY_LOCK_TIMEOUT_SECONDS,
    ]);
    lockAcquired = Number(lockRows[0].acquired) === 1;
    if (!lockAcquired) {
      fail("Could not acquire the demo seed advisory lock. Another instance may be running.");
    }

    const cleanup = process.argv.includes("--cleanup");

    const [markerRows] = await conn.query(
      "SELECT COUNT(*) AS c FROM service_requests WHERE note LIKE ?",
      [`${DEMO_NOTE_MARKER}%`]
    );
    const existingDemoCount = Number(markerRows[0].c || 0);

    if (cleanup) {
      await conn.beginTransaction();

      const [dependentClientReviews] = await conn.query(
        `SELECT COUNT(*) AS c
           FROM client_reviews cr
           JOIN service_requests sr ON sr.id = cr.requestId
          WHERE sr.note LIKE ?`,
        [`${DEMO_NOTE_MARKER}%`]
      );
      const [dependentProviderReviews] = await conn.query(
        `SELECT COUNT(*) AS c
           FROM provider_reviews pr
           JOIN service_requests sr ON sr.id = pr.requestId
          WHERE sr.note LIKE ?`,
        [`${DEMO_NOTE_MARKER}%`]
      );

      const dependentReviewCount =
        Number(dependentClientReviews[0].c || 0) +
        Number(dependentProviderReviews[0].c || 0);

      if (dependentReviewCount > 0) {
        await conn.rollback();
        fail(
          `Cleanup aborted: ${dependentReviewCount} review record(s) reference demo orders. ` +
            "Reviews are not deleted automatically. Remove or reassign them manually first."
        );
      }

      const [result] = await conn.query(
        "DELETE FROM service_requests WHERE note LIKE ?",
        [`${DEMO_NOTE_MARKER}%`]
      );

      if (result.affectedRows !== existingDemoCount) {
        await conn.rollback();
        fail(
          `Cleanup verification failed: expected to delete ${existingDemoCount} row(s), ` +
            `but deleted ${result.affectedRows}.`
        );
      }

      await conn.commit();
      console.log(`Deleted ${result.affectedRows} demo order(s).`);
      return;
    }

    if (existingDemoCount > 0) {
      console.log(`Demo orders already exist (${existingDemoCount}). No changes made.`);
      console.log("Run with --cleanup first if you want to regenerate them.");
      return;
    }

    const [clientRows] = await conn.query("SELECT id FROM clients ORDER BY id");
    const [providerRows] = await conn.query("SELECT id FROM providers ORDER BY id");
    if (!clientRows.length || !providerRows.length) {
      fail("Need at least one client and one provider in the local database.");
    }

    const clientIds = clientRows.map((row) => row.id);
    const providerIds = providerRows.map((row) => row.id);

    await conn.beginTransaction();
    let totalInserted = 0;

    for (let dayIndex = 0; dayIndex < DEMO_DAILY_COUNTS.length; dayIndex++) {
      const count = DEMO_DAILY_COUNTS[dayIndex];
      const offsetDays = DEMO_DAILY_COUNTS.length - 1 - dayIndex;

      for (let i = 0; i < count; i++) {
        const clientId = clientIds[(totalInserted + i) % clientIds.length];
        const providerId = providerIds[(totalInserted + i) % providerIds.length];
        const status = DEMO_STATUSES[(totalInserted + i) % DEMO_STATUSES.length];
        const note = `${DEMO_NOTE_MARKER} dayOffset=${offsetDays} seq=${i + 1}`;

        await conn.query(
          `INSERT INTO service_requests
            (clientId, providerId, note, status, price, priceOfferStatus, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, 0, 'none',
             DATE_SUB(CURDATE(), INTERVAL ? DAY) + INTERVAL 10 HOUR + INTERVAL 15 MINUTE,
             NOW())`,
          [clientId, providerId, note, status, offsetDays]
        );
        totalInserted += 1;
      }
    }

    const [verifyRows] = await conn.query(
      "SELECT COUNT(*) AS c FROM service_requests WHERE note LIKE ?",
      [`${DEMO_NOTE_MARKER}%`]
    );
    const insertedMarkerCount = Number(verifyRows[0].c || 0);
    if (insertedMarkerCount !== totalInserted) {
      await conn.rollback();
      fail(
        `Seed verification failed: expected ${totalInserted} demo row(s), ` +
          `but found ${insertedMarkerCount}.`
      );
    }
    if (totalInserted !== expectedTotal) {
      await conn.rollback();
      fail(
        `Seed verification failed: expected ${expectedTotal} demo row(s), ` +
          `but inserted ${totalInserted}.`
      );
    }

    await conn.commit();
    console.log(`Inserted ${totalInserted} local demo order(s).`);
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } catch (rollbackError) {
        console.warn("Rollback failed:", rollbackError.message || rollbackError);
      }
    }
    console.error("FAILED:", error.message || error);
    process.exitCode = 1;
  } finally {
    if (lockAcquired && conn) {
      try {
        await conn.query("SELECT RELEASE_LOCK(?)", [ADVISORY_LOCK_NAME]);
      } catch (releaseError) {
        console.warn("Failed to release demo seed lock:", releaseError.message || releaseError);
      }
    }
    if (conn) {
      try {
        await conn.end();
      } catch (closeError) {
        console.warn("Failed to close database connection:", closeError.message || closeError);
      }
    }
  }
}

main();
