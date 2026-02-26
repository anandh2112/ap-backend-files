const express = require("express");
const pool = require("./dbpg.js");
const router = express.Router();

function formatLocalTS(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return null;
  const pad = (n) => n.toString().padStart(2, "0");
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

function pad(n) {
  return n.toString().padStart(2, "0");
}

function getHighCategory(percentIncrease) {
  if (percentIncrease < 25) return "very low";
  if (percentIncrease < 50) return "low";
  if (percentIncrease < 100) return "medium";
  if (percentIncrease < 150) return "high";
  return "very_high";
}

function getLowCategory(percentDecrease) {
  if (percentDecrease < 20) return "very low";
  if (percentDecrease < 40) return "low";
  if (percentDecrease < 60) return "medium";
  if (percentDecrease < 80) return "high";
  return "very_high";
}

function computeStats(readings) {
  if (readings.length === 0) return null;

  const whMap = new Map();
  for (const row of readings) {
    const formattedTs = formatLocalTS(row.ts);
    whMap.set(formattedTs, row.wh_imp);
  }

  const dateSet = new Set(
    readings
      .map((r) => {
        const d = new Date(r.ts);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      })
      .filter(Boolean)
  );

  const dateList = Array.from(dateSet);
  const totalDays = dateList.length;
  const allHourlySums = new Map();

  for (const day of dateList) {
    for (let hour = 0; hour < 24; hour++) {
      const halfHourKey = `${day} ${pad(hour)}:30:00`;
      let nextHourKey;
      const dayIndex = dateList.indexOf(day);

      if (hour === 23) {
        if (dayIndex === dateList.length - 1) continue;
        const nextDay = dateList[dayIndex + 1];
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
    high: {
      avg_consumption: +highVal.toFixed(2),
      percent_increase_from_avg: +percentIncrease.toFixed(2),
      category: getHighCategory(percentIncrease),
    },
    low: {
      avg_consumption: +lowVal.toFixed(2),
      percent_decrease_from_avg: +percentDecrease.toFixed(2),
      category: getLowCategory(percentDecrease),
    },
    average: {
      consumption: +overallHourlyAvg.toFixed(2),
    },
  };
}

router.get("/", async (req, res) => {
  try {
    const { scno, month } = req.query;

    if (!month) {
      return res
        .status(400)
        .json({ message: "Missing required parameter: month (format YYYY-MM)" });
    }

    const [year, monthNum] = month.split("-").map(Number);
    if (!year || !monthNum) {
      return res
        .status(400)
        .json({ message: "Invalid month format. Use YYYY-MM" });
    }

    const startDate = `${year}-${pad(monthNum)}-01 00:00:00`;
    const endDateObj = new Date(year, monthNum, 0);
    const endDate = `${year}-${pad(monthNum)}-${pad(endDateObj.getDate())} 23:59:59`;

    const result = await pool.query(
      `
      SELECT scno, ts, wh_imp
      FROM ht_blp
      WHERE scno = $1 AND ts >= $2 AND ts <= $3 
      ORDER BY ts ASC;
    `,
      [scno, startDate, endDate]
    );

    const rows = result.rows;
    if (rows.length === 0) {
      return res.status(404).json({ message: "No data found for the selected month" });
    }

    const consumerMap = new Map();
    for (const row of rows) {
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
        const filteredReadings = readings.filter((r) => {
          const d = new Date(r.ts);
          return filterFn(d.getDay());
        });
        if (filteredReadings.length === 0) continue;

        const stats = computeStats(filteredReadings);
        if (!stats) continue;

        percentIncreaseArr.push(stats.high.percent_increase_from_avg);
        percentDecreaseArr.push(stats.low.percent_decrease_from_avg);
      }

      const filteredIncrease = percentIncreaseArr.filter((v) => v <= 1000);
      const filteredDecrease = percentDecreaseArr.filter((v) => v <= 1000);

      results[groupName] = {
        percentIncreaseStats: getStats(filteredIncrease),
        percentDecreaseStats: getStats(filteredDecrease),
      };
    }

    res.json(results);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal Server Error", error: error.message });
  }
});

module.exports = router;
