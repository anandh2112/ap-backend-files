const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

router.get('/', async (req, res) => {
   try {

     const result = await pool.query(`
        SELECT 
            active_consumers AS "ActiveConsumers",
            total_consumption_mwh AS "TotalConsumption_mWh",
            peak_demand AS "PeakDemand"
        FROM mini_cards
        ORDER BY updated_at DESC
        LIMIT 1;
     `);

     if (result.rows.length === 0) {
        return res.json({
            ActiveConsumers: 0,
            TotalConsumption_mWh: 0,
            PeakDemand: 0
        });
     }

     res.json(result.rows[0]);

   } catch (error) {
     console.error(error);
     res.status(500).json({ message: 'Internal Server Error' });
   }
});

module.exports = router;
