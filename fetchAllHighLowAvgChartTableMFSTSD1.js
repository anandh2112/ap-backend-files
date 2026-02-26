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

router.get("/", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT scno, ts, wh_imp
      FROM ht_blp_combined
      WHERE wh_imp IS NOT NULL
      ORDER BY scno, ts ASC;
    `);

    const rows = result.rows;
    if (!rows.length) {
      return res.status(404).json({ message: "No data found in ht_blp_combined" });
    }

    const pad = (n) => n.toString().padStart(2, "0");

    const consumerMap = new Map();
    for (const row of rows) {
      if (!row.ts || row.wh_imp == null) continue;
      if (!consumerMap.has(row.scno)) consumerMap.set(row.scno, []);
      consumerMap.get(row.scno).push(row);
    }

    const dayGroups = {
      All: () => true,
      "Mon-Fri": (day) => day >= 1 && day <= 5,
      Sat: (day) => day === 6,
      Sun: (day) => day === 0,
    };

    const results = {};

    for (const [groupName, filterFn] of Object.entries(dayGroups)) {
      const percentIncreaseArr = [];
      const percentDecreaseArr = [];

      for (const [scno, readings] of consumerMap.entries()) {
        try {
          const filteredReadings = readings.filter((r) => {
            const d = new Date(r.ts);
            return filterFn(d.getDay());
          });
          if (!filteredReadings.length) continue;

          const whMap = new Map();
          for (const r of filteredReadings) {
            const key = formatLocalTS(r.ts);
            if (key) whMap.set(key, r.wh_imp);
          }

          const dateSet = new Set(
            filteredReadings
              .map((r) => {
                const d = new Date(r.ts);
                return isNaN(d.getTime())
                  ? null
                  : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
              })
              .filter(Boolean)
          );

          const dateList = Array.from(dateSet);
          const totalDays = dateList.length;
          if (!totalDays) continue;

          const hourlyTotals = new Array(24).fill(0);

          for (const day of dateList) {
            for (let hour = 0; hour < 24; hour++) {
              const key = `${day} ${pad(hour)}:00:00`;
              const v = whMap.get(key) ?? 0;
              hourlyTotals[hour] += v;
            }
          }

          const hourlyAverages = hourlyTotals.map((t) => t / totalDays);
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
        } catch {}
      }

      results[groupName] = {
        percentIncreaseStats: getStats(percentIncreaseArr),
        percentDecreaseStats: getStats(percentDecreaseArr),
      };
    }

    res.json(results);
  } catch (error) {
    res.status(500).json({
      message: "Internal Server Error",
      error: error.message,
    });
  }
});

module.exports = router;
