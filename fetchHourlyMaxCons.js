const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
  const d = new Date(ts);
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatLocalDate(d) {
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function pad(n) {
  return n.toString().padStart(2, '0');
}

router.get('/', async (req, res) => {
  try {
    const { scno } = req.query;
    if (!scno) {
      return res.status(400).json({ message: "Missing scno" });
    }

    const dataQuery = `
      SELECT ts, wh_imp
      FROM ht_blp
      WHERE scno = $1
      ORDER BY ts ASC;
    `;
    const result = await pool.query(dataQuery, [scno]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "No data found for this SCNO" });
    }

    const whMap = new Map();
    for (const row of result.rows) {
      whMap.set(formatLocalTS(row.ts), row.wh_imp);
    }

    const hourMaxMap = {};

    const dates = [...new Set(result.rows.map(r => formatLocalDate(new Date(r.ts))))];

    for (const date of dates) {
      const currentDate = new Date(date);

      for (let hour = 0; hour < 24; hour++) {
        const halfHourKey = `${date} ${pad(hour)}:30:00`;

        let nextHourKey;
        if (hour === 23) {
          const nextDay = new Date(currentDate);
          nextDay.setDate(nextDay.getDate() + 1);
          nextHourKey = `${formatLocalDate(nextDay)} 00:00:00`;
        } else {
          nextHourKey = `${date} ${pad(hour + 1)}:00:00`;
        }

        const v1 = whMap.get(halfHourKey) ?? 0;
        const v2 = whMap.get(nextHourKey) ?? 0;

        if (v1 !== 0 || v2 !== 0) {
          const kWh = parseFloat(((v1 + v2) / 1000).toFixed(2));
          const hourKey = pad(hour);

          if (!hourMaxMap[hourKey] || kWh > hourMaxMap[hourKey]) {
            hourMaxMap[hourKey] = kWh;
          }
        }
      }
    }

    const finalResponse = [];
    for (let hour = 0; hour < 24; hour++) {
      const key = pad(hour);
      finalResponse.push({
        hour: `${key}:00`,
        maxConsumption: (hourMaxMap[key] ?? 0).toFixed(2)
      });
    }

    return res.json(finalResponse);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
