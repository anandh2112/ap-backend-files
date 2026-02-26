const express = require("express");
const pool = require("./dbpg.js");
const router = express.Router();

function formatLocalTS(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return null;
  const pad = (n) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:00:00`;
}

router.get("/", async (req, res) => {
  try {
    console.time("QueryTime");
    const result = await pool.query(`
      SELECT scno, ts, wh_imp
      FROM ht_blp_combined
      WHERE wh_imp IS NOT NULL
      ORDER BY scno, ts ASC;
    `);
    console.timeEnd("QueryTime");

    const rows = result.rows;
    if (!rows.length) {
      return res.status(404).json({ message: "No consumers found" });
    }

    const pad = (n) => n.toString().padStart(2, "0");
    const consumerMap = new Map();

    for (const row of rows) {
      if (!row.ts || !row.wh_imp) continue;
      if (!consumerMap.has(row.scno)) consumerMap.set(row.scno, []);
      consumerMap.get(row.scno).push(row);
    }

    const percentIncreaseArr = [];
    const percentDecreaseArr = [];

    for (const [scno, readings] of consumerMap.entries()) {
      try {
        const hourlySum = new Map();
        const daySet = new Set();

        for (const r of readings) {
          const d = new Date(r.ts);
          if (isNaN(d.getTime())) continue;

          const dayKey = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
            d.getDate()
          )}`;
          const hour = d.getHours();

          daySet.add(dayKey);
          hourlySum.set(hour, (hourlySum.get(hour) || 0) + r.wh_imp);
        }

        const totalDays = daySet.size;
        if (!totalDays) continue;

        const hourlyAverages = [];
        for (let h = 0; h < 24; h++) {
          hourlyAverages.push((hourlySum.get(h) || 0) / totalDays);
        }

        const overallHourlyAvg =
          hourlyAverages.reduce((a, b) => a + b, 0) / 24;

        if (!overallHourlyAvg || isNaN(overallHourlyAvg)) continue;

        const highVal = Math.max(...hourlyAverages);
        const lowVal = Math.min(...hourlyAverages);

        const percentIncrease =
          ((highVal - overallHourlyAvg) / overallHourlyAvg) * 100;
        const percentDecrease =
          ((overallHourlyAvg - lowVal) / overallHourlyAvg) * 100;

        if (isFinite(percentIncrease) && percentIncrease <= 1000) {
          percentIncreaseArr.push(+percentIncrease.toFixed(2));
          if (isFinite(percentDecrease)) {
            percentDecreaseArr.push(+percentDecrease.toFixed(2));
          }
        }
      } catch (innerErr) {
        console.warn(`⚠️ Error processing SCNO ${scno}:`, innerErr.message);
      }
    }

    function getStats(arr) {
      if (!arr.length) return { highest: null, lowest: null, average: null };
      const highest = Math.max(...arr);
      const lowest = Math.min(...arr);
      const average = arr.reduce((a, b) => a + b, 0) / arr.length;
      return {
        highest: +highest.toFixed(2),
        lowest: +lowest.toFixed(2),
        average: +average.toFixed(2),
      };
    }

    res.json({
      percentIncreaseStats: getStats(percentIncreaseArr),
      percentDecreaseStats: getStats(percentDecreaseArr),
    });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Internal Server Error", error: error.message });
  }
});

module.exports = router;
