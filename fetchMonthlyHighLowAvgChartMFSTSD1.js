const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT scno, short_name, ts, wh_imp
      FROM ht_blp_combined
      WHERE wh_imp IS NOT NULL
      ORDER BY scno, ts ASC;
    `);

    const rows = result.rows;
    if (!rows.length) {
      return res.status(404).json({ message: 'No consumers found' });
    }

    // -------- Group by consumer --------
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

    const percentIncreaseList = [];
    const percentDecreaseList = [];

    // -------- Per consumer analysis --------
    for (const consumer of consumerMap.values()) {
      const hourlyBuckets = Array.from({ length: 24 }, () => []);

      for (const r of consumer.readings) {
        const hour = new Date(r.ts).getHours();
        hourlyBuckets[hour].push(r.wh_imp);
      }

      // Hourly averages
      const hourlyAverages = hourlyBuckets.map((arr, hour) => {
        const avg =
          arr.length === 0
            ? 0
            : arr.reduce((a, b) => a + b, 0) / arr.length;
        return { hour, avg_consumption: +avg.toFixed(2) };
      });

      const total = hourlyAverages.reduce(
        (sum, h) => sum + h.avg_consumption,
        0
      );

      const overallHourlyAvg = total / 24;
      if (overallHourlyAvg === 0) continue;

      const high = hourlyAverages.reduce((a, b) =>
        b.avg_consumption > a.avg_consumption ? b : a
      );
      const low = hourlyAverages.reduce((a, b) =>
        b.avg_consumption < a.avg_consumption ? b : a
      );

      const percentIncrease =
        ((high.avg_consumption - overallHourlyAvg) /
          overallHourlyAvg) *
        100;

      const percentDecrease =
        ((overallHourlyAvg - low.avg_consumption) /
          overallHourlyAvg) *
        100;

      if (!isNaN(percentIncrease)) percentIncreaseList.push(percentIncrease);
      if (!isNaN(percentDecrease)) percentDecreaseList.push(percentDecrease);
    }

    // -------- Bucketing --------
    const increaseBuckets = {
      '0%-25%': 0,
      '25%-50%': 0,
      '50%-100%': 0,
      '100%-150%': 0,
      '150%_and_above': 0
    };

    const decreaseBuckets = {
      '0%-20%': 0,
      '20%-40%': 0,
      '40%-60%': 0,
      '60%-80%': 0,
      '80%-100%': 0
    };

    percentIncreaseList.forEach(p => {
      if (p < 25) increaseBuckets['0%-25%']++;
      else if (p < 50) increaseBuckets['25%-50%']++;
      else if (p < 100) increaseBuckets['50%-100%']++;
      else if (p < 150) increaseBuckets['100%-150%']++;
      else increaseBuckets['150%_and_above']++;
    });

    percentDecreaseList.forEach(p => {
      if (p < 20) decreaseBuckets['0%-20%']++;
      else if (p < 40) decreaseBuckets['20%-40%']++;
      else if (p < 60) decreaseBuckets['40%-60%']++;
      else if (p < 80) decreaseBuckets['60%-80%']++;
      else decreaseBuckets['80%-100%']++;
    });

    res.json({
      percent_increase_from_avg: increaseBuckets,
      percent_decrease_from_avg: decreaseBuckets
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
