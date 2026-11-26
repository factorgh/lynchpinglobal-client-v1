import moment from "moment";
import Investment from "../features/investment/model/investment.model.js";
import { calculateDailyRate, round2 } from "./halper.js";
import { getQuarterDetails, inclusiveDayCount } from "./handle_date_range.js";

export const recalculateInvestment = async (investmentId, session = null) => {
  try {
    let query = Investment.findById(investmentId).populate("addOns");
    if (session) query = query.session(session);
    const investment = await query;
    if (!investment) {
      console.warn(`[Recalculate] Investment ${investmentId} not found`);
      return;
    }

    const currentDate = moment();
    const calculationEndDate = moment.min(currentDate, moment(investment.quarterEndDate));
    const quarterDays = getQuarterDetails(investment.startDate || investment.creationDate || new Date());

    const daysSinceStart = inclusiveDayCount(investment.startDate, calculationEndDate);

    console.log(
      `[Day Count Log] Investment ID: ${investmentId} | Start Date: ${moment(investment.startDate).format("YYYY-MM-DD")} | End Date: ${calculationEndDate.format("YYYY-MM-DD")} | Days Elapsed: ${daysSinceStart} | Quarter Days: ${quarterDays}`
    );

    // ----- Principal Return Calculation -----
    // lockedPrincipalProfit freezes accrual earned before a principal cut.
    // Never stack a full inclusive-from-start accrual on top of that freeze —
    // that is what made profit jump after disbursements.
    const lockedProfit = round2(investment.lockedPrincipalProfit || 0);
    const lockedAt = investment.lastPrincipalAdjustmentDate
      ? moment(investment.lastPrincipalAdjustmentDate).startOf("day")
      : null;

    let principalReturn = lockedProfit;
    let activeDaysSinceAdjustment = 0;

    if (lockedAt && lockedAt.isValid()) {
      // Post-lock days only (exclusive of lock day — already in lockedProfit).
      activeDaysSinceAdjustment = Math.max(
        0,
        calculationEndDate.clone().startOf("day").diff(lockedAt, "days"),
      );
    } else if (lockedProfit > 0) {
      // Orphan freeze (profit locked, date missing): keep freeze only; do not
      // re-accrue from startDate on the reduced principal.
      activeDaysSinceAdjustment = 0;
    } else {
      activeDaysSinceAdjustment = inclusiveDayCount(
        investment.startDate,
        calculationEndDate,
      );
      principalReturn = 0;
    }

    if (activeDaysSinceAdjustment > 0 && investment.principal > 0) {
      const principalDailyReturn = calculateDailyRate(
        investment.principal,
        investment.guaranteedRate,
        quarterDays
      );
      const newAccrual = round2(principalDailyReturn * activeDaysSinceAdjustment);
      principalReturn = round2(principalReturn + newAccrual);
    }
    investment.principalAccruedReturn = principalReturn;

    // ----- Add-on Interest Calculation -----
    let totalAddOnReturn = 0;
    for (const addOn of investment.addOns) {
      if (addOn.status !== "active") continue;

      const addOnEndDate = moment.min(currentDate, moment(investment.quarterEndDate));
      const addOnDays = inclusiveDayCount(addOn.startDate, addOnEndDate);

      console.log(
        `[Day Count Log] AddOn ID: ${addOn._id} | Start Date: ${moment(addOn.startDate).format("YYYY-MM-DD")} | End Date: ${addOnEndDate.format("YYYY-MM-DD")} | Resulting Day Count: ${addOnDays}`
      );

      if (addOnDays <= 0) {
        addOn.accruedAddOnInterest = 0;
        await addOn.save(session ? { session } : undefined);
        continue;
      }

      // Only charge interest if amount is at least 5000 GHS
      if (addOn.amount < 5000) {
        addOn.accruedAddOnInterest = 0;
        await addOn.save(session ? { session } : undefined);
        continue;
      }

      const dailyAddOnReturn = calculateDailyRate(
        addOn.amount,
        investment.guaranteedRate,
        quarterDays
      );

      const addOnInterest = round2(dailyAddOnReturn * addOnDays);
      addOn.accruedAddOnInterest = addOnInterest;
      await addOn.save(session ? { session } : undefined);
      totalAddOnReturn = round2(totalAddOnReturn + addOnInterest);
    }

    investment.addOnAccruedReturn = totalAddOnReturn;

    // ----- Service Fee Calculation -----
    const grossReturn = round2(principalReturn + totalAddOnReturn);
    const managementFee = round2(
      (grossReturn * (investment.managementFeeRate !== undefined ? investment.managementFeeRate : 20)) / 100
    );
    investment.managementFee = managementFee;

    // ----- Total Accrued Return -----
    const performanceYield = round2(investment.performanceYield || 0);
    const operationalCost = round2(investment.operationalCost || 0);
    investment.totalAccruedReturn = round2(
      Math.max(
        grossReturn + performanceYield - (managementFee + operationalCost),
        0
      )
    );

    await investment.save(session ? { session } : undefined);
    console.log(
      `[Recalculate] Updated investment ${investment._id} | Principal: ${principalReturn.toFixed(
        2
      )}, Add-ons: ${totalAddOnReturn.toFixed(
        2
      )}, Total: ${investment.totalAccruedReturn.toFixed(2)}`
    );
  } catch (error) {
    console.error("[Recalculate] Error recalculating investment:", error.message || error);
    // Inside a transaction, silence would commit a half-updated mandate.
    if (session) throw error;
  }
};
