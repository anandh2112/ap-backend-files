const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function pad(n) {
  return n.toString().padStart(2, '0');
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

function computeStats(rows) {
  if (!rows || rows.length === 0) return null;

  const hourMap = new Map();

  for (const row of rows) {
    const hour = new Date(row.ts).getHours();

    if (!hourMap.has(hour)) {
      hourMap.set(hour, []);
    }

    hourMap.get(hour).push(Number(row.avg));
  }

  const hourlyAverages = [];

  for (let hour = 0; hour < 24; hour++) {
    const values = hourMap.get(hour) || [];
    const avg =
      values.length > 0
        ? values.reduce((a, b) => a + b, 0) / values.length
        : 0;

    hourlyAverages.push({
      hour: `${pad(hour)}:00`,
      avg_consumption: parseFloat(avg.toFixed(2))
    });
  }

  const total = hourlyAverages.reduce((sum, h) => sum + h.avg_consumption, 0);
  const overallHourlyAvg = total / 24;

  if (overallHourlyAvg === 0) return null;

  const high = hourlyAverages.reduce((a, b) =>
    b.avg_consumption > a.avg_consumption ? b : a
  );

  const low = hourlyAverages.reduce((a, b) =>
    b.avg_consumption < a.avg_consumption ? b : a
  );

  const percentIncrease =
    ((high.avg_consumption - overallHourlyAvg) / overallHourlyAvg) * 100;

  const percentDecrease =
    ((overallHourlyAvg - low.avg_consumption) / overallHourlyAvg) * 100;

  return {
    high: {
      hour: high.hour,
      avg_consumption: parseFloat((high.avg_consumption / 1000).toFixed(2)),
      percent_increase_from_avg: parseFloat(percentIncrease.toFixed(2)),
      category: getHighCategory(percentIncrease)
    },
    low: {
      hour: low.hour,
      avg_consumption: parseFloat((low.avg_consumption / 1000).toFixed(2)),
      percent_decrease_from_avg: parseFloat(percentDecrease.toFixed(2)),
      category: getLowCategory(percentDecrease)
    },
    average: {
      consumption: parseFloat((overallHourlyAvg / 1000).toFixed(2))
    }
  };
}

router.get('/', async (req, res) => {
  try {
    const { category, date, subcat } = req.query;

    if (!category)
      return res.status(400).json({ message: "Missing parameter: category (all | year | month)" });

    if (!subcat)
      return res.status(400).json({ message: "Missing parameter: subcat (All | MF | Sat | Sun)" });

    let tableName;

    if (subcat === "All") tableName = "var_all";
    else if (subcat === "MF") tableName = "var_mf";
    else if (subcat === "Sat") tableName = "var_sat";
    else if (subcat === "Sun") tableName = "var_sun";
    else
      return res.status(400).json({ message: "Invalid subcat. Use All | MF | Sat | Sun" });

    let query = `
      SELECT scno, short_name, ts, avg
      FROM ${tableName}
    `;

    let queryParams = [];

    if (category.toLowerCase() === 'all') {
      query += ` ORDER BY scno, ts ASC`;
    }

    else if (category.toLowerCase() === 'year') {

      if (!date || isNaN(date) || date.length !== 4)
        return res.status(400).json({ message: "For category=year use ?date=2025" });

      query += `
        WHERE ts >= $1 AND ts <= $2
        ORDER BY scno, ts ASC
      `;

      queryParams = [
        `${date}-01-01 00:00:00`,
        `${date}-12-31 23:59:59`
      ];
    }

    else if (category.toLowerCase() === 'month') {

      if (!date || !date.includes('-'))
        return res.status(400).json({ message: "For category=month use ?date=2025-6" });

      const [year, monthNum] = date.split('-').map(Number);

      if (!year || !monthNum || monthNum < 1 || monthNum > 12)
        return res.status(400).json({ message: "Invalid month format. Use ?date=2025-6" });

      const startDate = `${year}-${pad(monthNum)}-01 00:00:00`;
      const lastDay = new Date(year, monthNum, 0);
      const endDate = `${year}-${pad(monthNum)}-${pad(lastDay.getDate())} 23:59:59`;

      query += `
        WHERE ts >= $1 AND ts <= $2
        ORDER BY scno, ts ASC
      `;

      queryParams = [startDate, endDate];
    }

    else {
      return res.status(400).json({ message: "Invalid category. Use all | year | month" });
    }

    const result = await pool.query(query, queryParams);
    const rows = result.rows;

    if (rows.length === 0)
      return res.status(404).json({ message: "No data found" });

    const consumerMap = new Map();

    for (const row of rows) {
      if (!consumerMap.has(row.scno)) {
        consumerMap.set(row.scno, {
          scno: row.scno,
          short_name: row.short_name,
          readings: []
        });
      }
      consumerMap.get(row.scno).readings.push(row);
    }

    const finalResponse = [];

    for (const consumer of consumerMap.values()) {
      const stats = computeStats(consumer.readings);

      finalResponse.push({
        Consumer: consumer.short_name,
        SCNO: consumer.scno,
        Subcategory: subcat,
        Data: stats
      });
    }

    return res.json(finalResponse);

  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
