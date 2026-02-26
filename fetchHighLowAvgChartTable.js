const express = require("express");
const pool = require("./dbpg.js");
const router = express.Router();

function pad(n) {
  return n.toString().padStart(2, "0");
}

function formatLocalTS(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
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

function computeStats(readings) {
  if (!readings.length) return null;

  const whMap = new Map();

  for (const row of readings) {
    const formatted = formatLocalTS(row.ts);
    if (formatted) whMap.set(formatted, row.wh_imp);
  }

  const dateSet = new Set(
    readings.map((r) => {
      const d = new Date(r.ts);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    })
  );

  const dateList = Array.from(dateSet);
  const totalDays = dateList.length;
  if (!totalDays) return null;

  const allHourlySums = new Map();

  for (let i = 0; i < dateList.length; i++) {
    const day = dateList[i];

    for (let hour = 0; hour < 24; hour++) {
      const halfHourKey = `${day} ${pad(hour)}:30:00`;
      let nextHourKey;

      if (hour === 23) {
        if (i === dateList.length - 1) continue;
        const nextDay = dateList[i + 1];
        nextHourKey = `${nextDay} 00:00:00`;
      } else {
        nextHourKey = `${day} ${pad(hour + 1)}:00:00`;
      }

      const v1 = whMap.get(halfHourKey) ?? 0;
      const v2 = whMap.get(nextHourKey) ?? 0;

      if (v1 !== 0 || v2 !== 0) {
        const existing = allHourlySums.get(hour) || 0;
        allHourlySums.set(hour, existing + (v1 + v2));
      }
    }
  }

  const hourlyAverages = [];
  for (let hour = 0; hour < 24; hour++) {
    const total = allHourlySums.get(hour) || 0;
    hourlyAverages.push(total / totalDays);
  }

  const overallHourlyAvg =
    hourlyAverages.reduce((a, b) => a + b, 0) / 24;

  if (!overallHourlyAvg || isNaN(overallHourlyAvg)) return null;

  const highVal = Math.max(...hourlyAverages);
  const lowVal = Math.min(...hourlyAverages);

  const percentIncrease =
    ((highVal - overallHourlyAvg) / overallHourlyAvg) * 100;

  const percentDecrease =
    ((overallHourlyAvg - lowVal) / overallHourlyAvg) * 100;

  return {
    percentIncrease: +percentIncrease.toFixed(2),
    percentDecrease: +percentDecrease.toFixed(2),
  };
}

router.get("/", async (req, res) => {
  try {
    let { category, subcat, date } = req.query;

    if (!category || !subcat) {
      return res.status(400).json({
        message: "Missing required parameters: category and subcat",
      });
    }

    category = category.toLowerCase();
    subcat = subcat.toLowerCase();

    let query = `
      SELECT scno, ts, wh_imp
      FROM ht_blp
      WHERE wh_imp IS NOT NULL
    `;
    const params = [];

    if (category === "month") {
      if (!date)
        return res.status(400).json({
          message: "date is required for category=month (format YYYY-MM)",
        });

      const [year, month] = date.split("-").map(Number);
      if (!year || !month)
        return res.status(400).json({
          message: "Invalid month format. Use YYYY-MM",
        });

      const startDate = `${year}-${pad(month)}-01 00:00:00`;
      const endDateObj = new Date(year, month, 0);
      const endDate = `${year}-${pad(month)}-${pad(
        endDateObj.getDate()
      )} 23:59:59`;

      query += ` AND ts >= $1 AND ts <= $2`;
      params.push(startDate, endDate);
    }

    if (category === "year") {
      if (!date)
        return res.status(400).json({
          message: "date is required for category=year (format YYYY)",
        });

      const year = Number(date);
      if (!year)
        return res.status(400).json({
          message: "Invalid year format. Use YYYY",
        });

      const startDate = `${year}-01-01 00:00:00`;
      const endDate = `${year}-12-31 23:59:59`;

      query += ` AND ts >= $1 AND ts <= $2`;
      params.push(startDate, endDate);
    }

    query += ` ORDER BY scno, ts ASC`;

    const result = await pool.query(query, params);
    const rows = result.rows;

    if (!rows.length) {
      return res.status(404).json({ message: "No data found" });
    }

    const consumerMap = new Map();
    for (const row of rows) {
      if (!consumerMap.has(row.scno)) consumerMap.set(row.scno, []);
      consumerMap.get(row.scno).push(row);
    }

    const dayFilterMap = {
      all: () => true,
      mf: (day) => day >= 1 && day <= 5,
      sat: (day) => day === 6,
      sun: (day) => day === 0,
    };

    if (!dayFilterMap[subcat]) {
      return res.status(400).json({
        message: "Invalid subcat. Use MF, Sat, Sun, or All",
      });
    }

    const percentIncreaseArr = [];
    const percentDecreaseArr = [];

    for (const readings of consumerMap.values()) {
      const filtered = readings.filter((r) => {
        const d = new Date(r.ts);
        return dayFilterMap[subcat](d.getDay());
      });

      if (!filtered.length) continue;

      const stats = computeStats(filtered);
      if (!stats) continue;

      if (isFinite(stats.percentIncrease) && stats.percentIncrease <= 1000) {
        percentIncreaseArr.push(stats.percentIncrease);
      }

      if (isFinite(stats.percentDecrease) && stats.percentDecrease <= 1000) {
        percentDecreaseArr.push(stats.percentDecrease);
      }
    }

    res.json({
      percentIncreaseStats: getStats(percentIncreaseArr),
      percentDecreaseStats: getStats(percentDecreaseArr),
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Internal Server Error",
      error: error.message,
    });
  }
});

module.exports = router;
