const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function getTariffRate(hour) {
    if ((hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 7.8;
    if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 5.55;
    return 6.3;
}

router.get('/', async (req, res) => {
    try {

        const query = `
            SELECT scno, short_name, peak_1, peak_2, off_peak, normal, days
            FROM cons_tariff
            ORDER BY scno;
        `;

        const result = await pool.query(query);
        const rows = result.rows;

        if (rows.length === 0) {
            return res.status(404).json({ message: 'No records found in cons_tariff' });
        }

        const allResults = [];

        for (const row of rows) {

            const peak1_kWh = parseFloat(row.peak_1) || 0;
            const peak2_kWh = parseFloat(row.peak_2) || 0;
            const offPeak_kWh = parseFloat(row.off_peak) || 0;
            const normal_kWh = parseFloat(row.normal) || 0;

            const totalConsumption_kWh =
                peak1_kWh + peak2_kWh + offPeak_kWh + normal_kWh;

            const tariffPercentages = {
                "Peak-1": totalConsumption_kWh ? parseFloat(((peak1_kWh / totalConsumption_kWh) * 100).toFixed(2)) : 0,
                "Peak-2": totalConsumption_kWh ? parseFloat(((peak2_kWh / totalConsumption_kWh) * 100).toFixed(2)) : 0,
                "Off-Peak": totalConsumption_kWh ? parseFloat(((offPeak_kWh / totalConsumption_kWh) * 100).toFixed(2)) : 0,
                "Normal": totalConsumption_kWh ? parseFloat(((normal_kWh / totalConsumption_kWh) * 100).toFixed(2)) : 0
            };

            /* ------------------ COST CALCULATION (kWh based) ------------------ */

            let actualCost = 0;
            let baselineCost = 0;

            const tariffMap = {
                "Peak-1": peak1_kWh,
                "Peak-2": peak2_kWh,
                "Off-Peak": offPeak_kWh,
                "Normal": normal_kWh
            };

            for (let t in tariffMap) {

                const consumption_kWh = tariffMap[t];

                const rateActual = getTariffRate(
                    t === 'Peak-1' ? 6 :
                    t === 'Peak-2' ? 18 :
                    t === 'Off-Peak' ? 1 : 15
                );

                let rateBaseline;

                if (t === 'Peak-1' || t === 'Peak-2') {
                    rateBaseline = getTariffRate(1);
                } else {
                    rateBaseline = getTariffRate(
                        t === 'Off-Peak' ? 1 : 15
                    );
                }

                actualCost += consumption_kWh * rateActual;
                baselineCost += consumption_kWh * rateBaseline;
            }

            const costSavings = actualCost - baselineCost;


            const tariffTotals_MWh = {
                "Peak-1": parseFloat((peak1_kWh / 1000).toFixed(2)),
                "Peak-2": parseFloat((peak2_kWh / 1000).toFixed(2)),
                "Off-Peak": parseFloat((offPeak_kWh / 1000).toFixed(2)),
                "Normal": parseFloat((normal_kWh / 1000).toFixed(2))
            };

            allResults.push({
                Consumer: row.short_name,
                SCNO: row.scno,
                TotalConsumption_MWh: parseFloat((totalConsumption_kWh / 1000).toFixed(2)),
                TariffWiseConsumption_MWh: tariffTotals_MWh,
                TariffWisePercentage: tariffPercentages,
                ActualCost: parseFloat(actualCost.toFixed(2)),
                BaselineCost: parseFloat(baselineCost.toFixed(2)),
                CostSavings: parseFloat(costSavings.toFixed(2)),
                DaysOfData: parseFloat(row.days)
            });
        }

        return res.json(allResults);

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
