/**
 * Express App:
 * - JSON parsing
 * - CORS
 * - API routes
 * - 404 + error handler
 */
const express = require("express");
const cors = require("cors");

const apiRoutes = require("./routes");
const { notFound } = require("./middlewares/notFound");
const { errorHandler } = require("./middlewares/errorHandler");

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/health", (req, res) => res.json({ ok: true }));

app.use("/api", apiRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
