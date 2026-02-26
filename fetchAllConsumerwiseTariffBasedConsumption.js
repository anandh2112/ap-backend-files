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

function getTariffRate(hour) {
    if ((hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 7.8;
    if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 5.55;
    return 6.3;
}

function getTariffBucket(hour) {
    if (hour >= 6 && hour < 10) return 'Peak-1';
    if (hour >= 18 && hour < 22) return 'Peak-2';
    if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 'Off-Peak';
    return 'Normal';
}

router.get('/', async (req,res) => {
    try {
      const query = `SELECT short_name, scno, ts, wh_imp FROM ht_blp ORDER BY ts ASC;`;
      const result = await pool.query(query);
      const rows = result.rows;

      if (rows.length === 0) {
         return res.status(404).json({ message: 'No readings found in datset' });
      }
      const consumers = {};
      for (const row of rows) {
        const key = row.scno;
        if (!consumers[key]) {
           consumers[key] = {
                 shortName: row.short_name || 'Unknown',
                 whMap: new Map(),
           };
        }
        consumers[key].whMap.set(formatLocalTS(row.ts), row.wh_imp);
      }

      const pad = (n) => n.toString().padStart(2, '0');
      const allResults = [];

      for (const [scno, data] of Object.entries(consumers)) {
          const { shortName, whMap } = data;
          const timestamps = Array.from(whMap.keys()).map((t) => new Date(t));
          timestamps.sort((a,b) => a - b);
          const startDate = timestamps[0];
          const endDate = timestamps[timestamps.length - 1];

          const tariffTotals = { 'Peak-1': 0, 'Peak-2': 0, 'Off-Peak': 0, 'Normal': 0 };

          let currentDate = new Date(startDate);
          while (currentDate <= endDate) {
              const formattedCurrentDate = formatLocalDate(currentDate);

              for (let hour = 0; hour < 24; hour++) {
                  const halfHourKey = `${formattedCurrentDate} ${pad(hour)}:30:00`;
                  let nextHourKey;

                  if (hour === 23) {
                      const nextDayKey = new Date(currentDate);
                      nextDayKey.setDate(currentDate.getDate() + 1);
                      const formattedNextDayKey = formatLocalDate(nextDayKey);
                      nextHourKey = `${formattedNextDayKey} 00:00:00`;
                  } else {
                      nextHourKey = `${formattedCurrentDate} ${pad(hour + 1)}:00:00`;
                  }

                  const val1 = whMap.get(halfHourKey);
                  const val2 = whMap.get(nextHourKey);

                  if (val1 !== undefined || val2 !== undefined) {
                      const v1 = val1 ?? 0;
                      const v2 = val2 ?? 0;
                      const consumptionWh = v1 + v2;

                      const bucket = getTariffBucket(hour);
                      tariffTotals[bucket] += consumptionWh;
                  }
              }
              currentDate.setDate(currentDate.getDate() + 1);
            }

            for (const t in tariffTotals) {
                tariffTotals[t] = parseFloat((tariffTotals[t] / 1000).toFixed(2));
            }

            const tariffTotals_mWh = {};
            for (const t in tariffTotals) {
                tariffTotals_mWh[t] = parseFloat((tariffTotals[t] / 1000).toFixed(2));
            }

            const totalConsumption_mWh = Object.values(tariffTotals_mWh).reduce((a,b) => a + b, 0);

            const totalConsumption = Object.values(tariffTotals).reduce((a,b) => a + b, 0);

            const tariffPercentages = {};
            for (const t in tariffTotals_mWh) {
                tariffPercentages[t] = parseFloat(((tariffTotals_mWh[t]/totalConsumption_mWh) * 100).toFixed(2));
            }

            let actualCost = 0;
            let baselineCost = 0;

            for (let t in tariffTotals) {
                const rateActual = getTariffRate(
                   t === 'Peak-1' ? 6 :
                   t === 'Peak-2' ? 18 :
                   t === 'Off-Peak' ? 1 : 15
                );

                let rateBaseline;
                if (t === 'Peak-1' || t === 'Peak-2') {
                    rateBaseline = getTariffRate(1);
                } else {
                    rateBaseline = getTariffRate(t === 'Off-Peak' ? 1 : 15);
                }

                actualCost += tariffTotals[t] * rateActual;
                baselineCost += tariffTotals[t] * rateBaseline;
             }

             const costSavings = actualCost - baselineCost;

             const x = whMap.size;
             const y = x / 2;
             const z = y / 24;

             allResults.push({
                   Consumer: shortName,
                   SCNO: scno,
                   TotalConsumption_mWh: parseFloat(totalConsumption_mWh.toFixed(2)),
                   TariffWiseConsumption_mWh: tariffTotals_mWh,
                   TariffWisePercentage: tariffPercentages,
                   ActualCost: parseFloat(actualCost.toFixed(2)),
                   BaselineCost: parseFloat(baselineCost.toFixed(2)),
                   CostSavings: parseFloat(costSavings.toFixed(2)),
                   DaysOfData: parseFloat(z.toFixed(2))
             });
          }
     
          return res.json(allResults);
      } catch (error) {
         console.error(error);
         res.status(500).json({ message: 'Internal Server Error' });
       }
     });

module.exports = router;
