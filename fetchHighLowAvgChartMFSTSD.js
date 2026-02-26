const express = require("express");
const pool = require("./dbpg.js");
const router = express.Router();

function pad(n) {
  return n.toString().padStart(2, "0");
}

function formatLocalTS(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function computeSummary(rows) {
  if (!rows || rows.length === 0) return null;

  const consumerMap = new Map();

  for (const row of rows) {
    if (!consumerMap.has(row.scno)) {
      consumerMap.set(row.scno, []);
    }
    consumerMap.get(row.scno).push(row);
  }

  const percentIncreaseList = [];
  const percentDecreaseList = [];

  for (const readings of consumerMap.values()) {
    const whMap = new Map();

    for (const row of readings) {
      whMap.set(formatLocalTS(row.ts), row.wh_imp);
    }

    const dateSet = new Set(
      readings.map((r) => {
        const d = new Date(r.ts);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      })
    );

    const dateList = Array.from(dateSet);
    const totalDays = dateList.length;
    if (!totalDays) continue;

    const hourlySums = new Map();

    for (let i = 0; i < dateList.length; i++) {
      const day = dateList[i];

      for (let hour = 0; hour < 24; hour++) {
        const halfHourKey = `${day} ${pad(hour)}:30:00`;
        let nextHourKey;

        if (hour === 23) {
          if (i === dateList.length - 1) continue;
          nextHourKey = `${dateList[i + 1]} 00:00:00`;
        } else {
          nextHourKey = `${day} ${pad(hour + 1)}:00:00`;
        }

        const val1 = whMap.get(halfHourKey) ?? 0;
        const val2 = whMap.get(nextHourKey) ?? 0;

        if (whMap.has(halfHourKey) || whMap.has(nextHourKey)) {
          hourlySums.set(hour, (hourlySums.get(hour) || 0) + (val1 + val2));
        }
      }
    }

    const hourlyAverages = [];

    for (let hour = 0; hour < 24; hour++) {
      const avg = (hourlySums.get(hour) || 0) / totalDays;
      hourlyAverages.push(parseFloat(avg.toFixed(2)));
    }

    const overallAvg =
      hourlyAverages.reduce((sum, v) => sum + v, 0) / 24;

    if (!overallAvg) continue;

    const high = Math.max(...hourlyAverages);
    const low = Math.min(...hourlyAverages);

    const percentIncrease =
      ((high - overallAvg) / overallAvg) * 100;

    const percentDecrease =
      ((overallAvg - low) / overallAvg) * 100;

    if (!isNaN(percentIncrease)) percentIncreaseList.push(percentIncrease);
    if (!isNaN(percentDecrease)) percentDecreaseList.push(percentDecrease);
  }

  const increaseBuckets = {
    "0%-25%": 0,
    "25%-50%": 0,
    "50%-100%": 0,
    "100%-150%": 0,
    "150%_and_above": 0,
  };

  const decreaseBuckets = {
    "0%-20%": 0,
    "20%-40%": 0,
    "40%-60%": 0,
    "60%-80%": 0,
    "80%-100%": 0,
  };

  percentIncreaseList.forEach((p) => {
    if (p < 25) increaseBuckets["0%-25%"]++;
    else if (p < 50) increaseBuckets["25%-50%"]++;
    else if (p < 100) increaseBuckets["50%-100%"]++;
    else if (p < 150) increaseBuckets["100%-150%"]++;
    else increaseBuckets["150%_and_above"]++;
  });

  percentDecreaseList.forEach((p) => {
    if (p < 20) decreaseBuckets["0%-20%"]++;
    else if (p < 40) decreaseBuckets["20%-40%"]++;
    else if (p < 60) decreaseBuckets["40%-60%"]++;
    else if (p < 80) decreaseBuckets["60%-80%"]++;
    else decreaseBuckets["80%-100%"]++;
  });

  return {
    percent_increase_from_avg: increaseBuckets,
    percent_decrease_from_avg: decreaseBuckets,
  };
}

router.get("/", async (req, res) => {
  try {
    let { category, subcat, date } = req.query;

    if (!category || !subcat) {
      return res.status(400).json({
        message:
          "Required parameters: category (all|month|year) and subcat (all|MF|Sat|Sun)",
      });
    }

    category = category.toLowerCase();
    subcat = subcat.toLowerCase();

    let query = `
      SELECT scno, short_name, ts, wh_imp
      FROM ht_blp
    `;

    let values = [];

    if (category === "month") {
      if (!date)
        return res.status(400).json({ message: "Month requires date=YYYY-MM" });

      const [year, month] = date.split("-").map(Number);
      if (!year || !month)
        return res.status(400).json({ message: "Invalid month format" });

      const start = `${year}-${pad(month)}-01 00:00:00`;
      const lastDay = new Date(year, month, 0).getDate();
      const end = `${year}-${pad(month)}-${pad(lastDay)} 23:59:59`;

      query += ` WHERE ts BETWEEN $1 AND $2`;
      values = [start, end];
    }

    if (category === "year") {
      if (!date)
        return res.status(400).json({ message: "Year requires date=YYYY" });

      if (date.length !== 4)
        return res.status(400).json({ message: "Invalid year format" });

      const start = `${date}-01-01 00:00:00`;
      const end = `${date}-12-31 23:59:59`;

      query += ` WHERE ts BETWEEN $1 AND $2`;
      values = [start, end];
    }

    query += ` ORDER BY scno, ts ASC`;

    const result = await pool.query(query, values);
    const rows = result.rows;

    if (!rows.length)
      return res.status(404).json({ message: "No data found" });

    let filteredRows = rows;

    if (subcat === "mf") {
      filteredRows = rows.filter((r) => {
        const d = new Date(r.ts).getDay();
        return d >= 1 && d <= 5;
      });
    }

    if (subcat === "sat") {
      filteredRows = rows.filter(
        (r) => new Date(r.ts).getDay() === 6
      );
    }

    if (subcat === "sun") {
      filteredRows = rows.filter(
        (r) => new Date(r.ts).getDay() === 0
      );
    }

    const summary = computeSummary(filteredRows);

    return res.json(summary);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
