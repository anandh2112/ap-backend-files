const express = require("express");
const pool = require("./dbpg.js");
const router = express.Router();

function formatLocalTS(ts) {
  const d = new Date(ts);
  const pad = (n) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function pad(n) {
  return n.toString().padStart(2, "0");
}

function computeSummary(rows) {
  if (rows.length === 0) return null;

  const consumerMap = new Map();
  for (const row of rows) {
    const key = row.scno;
    if (!consumerMap.has(key)) {
      consumerMap.set(key, { scno: row.scno, readings: [] });
    }
    consumerMap.get(key).readings.push(row);
  }

  const percentIncreaseList = [];
  const percentDecreaseList = [];

  for (const consumer of consumerMap.values()) {
    const { readings } = consumer;

    const whMap = new Map();
    for (const row of readings) {
      const formattedTs = formatLocalTS(row.ts);
      whMap.set(formattedTs, row.wh_imp);
    }

    const dateSet = new Set(
      readings.map((r) => {
        const d = new Date(r.ts);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      })
    );
    const dateList = Array.from(dateSet);
    const totalDays = dateList.length;
    if (totalDays === 0) continue;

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

        const val1 = whMap.get(halfHourKey);
        const val2 = whMap.get(nextHourKey);
        const v1 = val1 ?? 0;
        const v2 = val2 ?? 0;

        if (val1 !== undefined || val2 !== undefined) {
          const existing = allHourlySums.get(hour) || 0;
          allHourlySums.set(hour, existing + (v1 + v2));
        }
      }
    }

    const hourlyAverages = [];
    for (let hour = 0; hour < 24; hour++) {
      const total = allHourlySums.get(hour) || 0;
      const avg = total / totalDays;
      hourlyAverages.push({ hour, avg_consumption: parseFloat(avg.toFixed(2)) });
    }

    const totalOfHourlyAverages = hourlyAverages.reduce((sum, e) => sum + e.avg_consumption, 0);
    const overallHourlyAvg = totalOfHourlyAverages / 24;
    if (overallHourlyAvg === 0) continue;

    const high = hourlyAverages.reduce((a, b) =>
      b.avg_consumption > a.avg_consumption ? b : a
    );
    const low = hourlyAverages.reduce((a, b) =>
      b.avg_consumption < a.avg_consumption ? b : a
    );

    const percentIncrease = ((high.avg_consumption - overallHourlyAvg) / overallHourlyAvg) * 100;
    const percentDecrease = ((overallHourlyAvg - low.avg_consumption) / overallHourlyAvg) * 100;

    if (!isNaN(percentIncrease)) percentIncreaseList.push(percentIncrease);
    if (!isNaN(percentDecrease)) percentDecreaseList.push(percentDecrease);
  }

  const increaseBuckets = {};
  const decreaseBuckets = {};

  const increaseRanges = [
    [0, 25],
    [25, 50],
    [50, 100],
    [100, 150],
  ];
  increaseRanges.forEach(([min, max]) => (increaseBuckets[`${min}%-${max}%`] = 0));
  increaseBuckets["150%_and_above"] = 0;

  const decreaseRanges = [
    [0, 20],
    [20, 40],
    [40, 60],
    [60, 80],
    [80, 100],
  ];
  decreaseRanges.forEach(([min, max]) => (decreaseBuckets[`${min}%-${max}%`] = 0));

  percentIncreaseList.forEach((p) => {
    const matched = increaseRanges.find(([min, max]) => p >= min && p < max);
    if (matched) {
      increaseBuckets[`${matched[0]}%-${matched[1]}%`] ++;
    } else if (p >= 150) {
      increaseBuckets["150%_and_above"]++;
    }
  });

  percentDecreaseList.forEach((p) => {
    const matched = decreaseRanges.find(([min, max]) => p >= min && p < max);
    if (matched) {
      decreaseBuckets[`${matched[0]}%-${matched[1]}%`] ++;
    }
  });

  return {
    percent_increase_from_avg: increaseBuckets,
    percent_decrease_from_avg: decreaseBuckets,
  };
}

router.get("/", async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({ message: "Missing required parameter: month (expected format: YYYY-MM)" });
    }

    const [year, monthNum] = month.split("-").map(Number);
    if (!year || !monthNum) {
      return res.status(400).json({ message: "Invalid month format. Use YYYY-MM" });
    }

    const startDate = `${year}-${pad(monthNum)}-01 00:00:00`;
    const lastDay = new Date(year, monthNum, 0).getDate();
    const endDate = `${year}-${pad(monthNum)}-${pad(lastDay)} 23:59:59`;

    const result = await pool.query(
      `
      SELECT scno, short_name, ts, wh_imp
      FROM ht_blp
      WHERE ts >= $1 AND ts <= $2
      ORDER BY scno, ts ASC;
      `,
      [startDate, endDate]
    );

    const rows = result.rows;
    if (rows.length === 0) {
      return res.status(404).json({ message: `No data found for month ${month}` });
    }

    const allRows = rows;
    const monFriRows = rows.filter((r) => {
      const day = new Date(r.ts).getDay();
      return day >= 1 && day <= 5;
    });
    const satRows = rows.filter((r) => new Date(r.ts).getDay() === 6);
    const sunRows = rows.filter((r) => new Date(r.ts).getDay() === 0);

    const summaryAll = computeSummary(allRows);
    const summaryMonFri = computeSummary(monFriRows);
    const summarySat = computeSummary(satRows);
    const summarySun = computeSummary(sunRows);

    const finalResponse = {
      All: summaryAll,
      "Mon-Fri": summaryMonFri,
      Sat: summarySat,
      Sun: summarySun,
    };

    return res.json(finalResponse);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
