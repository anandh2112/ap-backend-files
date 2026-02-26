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

    const dateQuery = `
      SELECT DISTINCT ts::date AS dt 
      FROM ht_blp 
      WHERE scno = $1
      ORDER BY dt ASC;
    `;

    const dateResult = await pool.query(dateQuery, [scno]);

    if (dateResult.rows.length === 0) {
      return res.status(404).json({ message: "No data found for this SCNO" });
    }

    const allDates = dateResult.rows.map(r => r.dt);

    const dataQuery = `
      SELECT ts, wh_imp 
      FROM ht_blp 
      WHERE scno = $1 
      ORDER BY ts ASC;
    `;

    const result = await pool.query(dataQuery, [scno]);
    const rows = result.rows;

    const whMap = new Map();
    for (const row of rows) {
      const formatted = formatLocalTS(row.ts);
      whMap.set(formatted, row.wh_imp);
    }

    const finalResponse = {};

    for (const dt of allDates) {
      const currentDate = new Date(dt);
      const formattedDate = formatLocalDate(currentDate);

      const dailyData = [];

      for (let hour = 0; hour < 24; hour++) {
        const halfHourKey = `${formattedDate} ${pad(hour)}:30:00`;

        let nextHourKey;
        if (hour === 23) {
          const nextDay = new Date(currentDate);
          nextDay.setDate(nextDay.getDate() + 1);
          nextHourKey = `${formatLocalDate(nextDay)} 00:00:00`;
        } else {
          nextHourKey = `${formattedDate} ${pad(hour + 1)}:00:00`;
        }

        const val1 = whMap.get(halfHourKey);
        const val2 = whMap.get(nextHourKey);

        if (val1 !== undefined || val2 !== undefined) {
          const v1 = val1 ?? 0;
          const v2 = val2 ?? 0;

          const totalkWh = parseFloat(((v1 + v2) / 1000)).toFixed(2);

          dailyData.push({
            hour: `${pad(hour)}:00`,
            consumption: totalkWh
          });
        }
      }

      finalResponse[formattedDate] = dailyData;
    }

    return res.json(finalResponse);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
