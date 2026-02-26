const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
  const d = new Date(ts);
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

router.get('/', async (req, res) => {
  try {
    const query = `
      SELECT scno, short_name, ts, wh_imp
      FROM ht_blp
      ORDER BY scno, ts ASC;
    `;
    const result = await pool.query(query);
    const rows = result.rows;

    if (rows.length === 0) {
      return res.status(404).json({ message: 'No data found in dataset' });
    }

    const dataByScno = new Map();
    for (const row of rows) {
      let entry = dataByScno.get(row.scno);
      if (!entry) {
        entry = { short_name: row.short_name, readings: [] };
        dataByScno.set(row.scno, entry);
      }
      entry.readings.push({ ts: row.ts, wh_imp: row.wh_imp });
    }

    const pad = (n) => n.toString().padStart(2, '0');
    const results = {};

    for (const [scno, { short_name, readings }] of dataByScno.entries()) {
     
      readings.sort((a, b) => new Date(a.ts) - new Date(b.ts));

      const hourlySums = Array(24).fill(0);

      for (const { ts, wh_imp } of readings) {
        const d = new Date(ts);
        const hour = d.getHours();
        const minutes = d.getMinutes();

        if (minutes === 30) {
          hourlySums[hour] += wh_imp;
        } else if (minutes === 0) {
          const prevHour = (hour + 23) % 24;
          hourlySums[prevHour] += wh_imp;
        }
      }

      const hourlyArray = hourlySums.map((consumption, hour) => ({
        hour: `${pad(hour)}:00`,
        consumption: parseFloat(consumption.toFixed(2)),
      }));

      const total = hourlySums.reduce((a, b) => a + b, 0);
      const avg = total / 24;

      let high = { hour: '00:00', consumption: 0 };
      let low = { hour: '00:00', consumption: Infinity };
      for (let i = 0; i < 24; i++) {
        const c = hourlySums[i];
        if (c > high.consumption) high = { hour: `${pad(i)}:00`, consumption: c };
        if (c < low.consumption) low = { hour: `${pad(i)}:00`, consumption: c };
      }

      const inc = avg === 0 ? 0 : ((high.consumption - avg) / avg) * 100;
      const dec = avg === 0 ? 0 : ((avg - low.consumption) / avg) * 100;

      results[scno] = {
        name: short_name,
        high: {
          hour: high.hour,
          consumption: parseFloat(high.consumption.toFixed(2)),
          percent_increase_from_avg: parseFloat(inc.toFixed(2)),
        },
        low: {
          hour: low.hour,
          consumption: parseFloat(low.consumption.toFixed(2)),
          percent_decrease_from_avg: parseFloat(dec.toFixed(2)),
        },
        average: { consumption: parseFloat(avg.toFixed(2)) },
      };
    }

    return res.json(results);
  } catch (error) {
    console.error('Error in fetchAll:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;

