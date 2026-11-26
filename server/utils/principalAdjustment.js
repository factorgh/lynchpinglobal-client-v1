import moment from "moment";
import Investment from "../features/investment/model/investment.model.js";
import { recalculateInvestment } from "./recalculate.js";
import { calculateDailyRate, round2 } from "./halper.js";
import { getQuarterDetails, inclusiveDayCount } from "./handle_date_range.js";

const sessionOpt = (session) => (session ? { session } : undefined);

/**
 * Normalize an effective lock/approval day to start-of-day, clamped to the
 * mandate start and the current accrual end (today or quarter end).
 */
export const resolveLockDay = (investment, asOf) => {
  const todayEnd = moment
    .min(moment(), moment(investment.quarterEndDate || undefined))
    .startOf("day");
  const start = moment(
    investment.startDate || investment.creationDate || new Date(),
  ).startOf("day");
  let day = moment(asOf || new Date()).startOf("day");
  if (!day.isValid()) day = todayEnd.clone();
  if (day.isAfter(todayEnd)) day = todayEnd.clone();
  if (day.isBefore(start)) day = start.clone();
  return day;
};

/**
 * Principal accrued return as of `asOfDay` on the CURRENT (pre-cut) principal,
 * honoring any existing lockedPrincipalProfit / lastPrincipalAdjustmentDate.
 *
 * Used so a late approval can freeze interest at the approval date instead of today.
 */
export const principalAccrualThrough = (investment, asOfDay) => {
  const end = moment(asOfDay).startOf("day");
  const quarterDays = getQuarterDetails(
    investment.startDate || investment.creationDate || new Date(),
  );
  const daily = calculateDailyRate(
    investment.principal,
    investment.guaranteedRate,
    quarterDays,
  );
  const lockedProfit = round2(investment.lockedPrincipalProfit || 0);
  const lockedAt = investment.lastPrincipalAdjustmentDate
    ? moment(investment.lastPrincipalAdjustmentDate).startOf("day")
    : null;

  if (lockedAt && lockedAt.isValid()) {
    if (end.isBefore(lockedAt)) {
      // Cannot unwind an earlier lock from a backdated approval; keep freeze.
      return lockedProfit;
    }
    const daysAfterLock = Math.max(0, end.diff(lockedAt, "days"));
    return round2(lockedProfit + daily * daysAfterLock);
  }

  if (lockedProfit > 0) {
    // Orphan freeze without a date — do not invent extra days.
    return lockedProfit;
  }

  const days = inclusiveDayCount(investment.startDate, end);
  return round2(daily * days);
};

/**
 * Capture principal/lock fields so a failed disbursement save can roll back
 * a mandate that already had applyPrincipalChange applied.
 */
export const snapshotPrincipalState = (investment) => {
  if (!investment?._id) return null;
  return {
    _id: investment._id,
    principal: Number(investment.principal || 0),
    lockedPrincipalProfit: Number(investment.lockedPrincipalProfit || 0),
    lastPrincipalAdjustmentDate: investment.lastPrincipalAdjustmentDate || null,
  };
};

/** Restore principal/lock exactly, then recalculate accruals. */
export const restorePrincipalState = async (snapshot, session = null) => {
  if (!snapshot?._id) return null;
  const inv = await Investment.findById(snapshot._id)
    .select("+archived +active")
    .session(session || null);
  if (!inv) return null;

  inv.principal = round2(snapshot.principal);
  if (snapshot.lastPrincipalAdjustmentDate) {
    inv.lockedPrincipalProfit = round2(snapshot.lockedPrincipalProfit || 0);
    inv.lastPrincipalAdjustmentDate = snapshot.lastPrincipalAdjustmentDate;
  } else {
    inv.lockedPrincipalProfit = 0;
    inv.set("lastPrincipalAdjustmentDate", undefined);
  }

  await inv.save({ validateBeforeSave: false, ...sessionOpt(session) });
  await recalculateInvestment(inv._id, session);
  return Investment.findById(inv._id)
    .select("+archived +active")
    .session(session || null);
};

/**
 * Move `delta` GHS out of (positive) or back into (negative) a mandate's principal.
 *
 * When money leaves and `options.asOf` is a past approval date:
 * - Freeze principal interest as of that approval day (not today)
 * - Cut principal
 * - Recalc continues accrual only on the remaining principal after that day
 *   → interest earned on the withdrawn amount after the approval date is clawed back
 *
 * Restoring principal must not re-lock accrued earnings.
 *
 * @param {object|string} investment
 * @param {number} delta positive = money leaving mandate
 * @param {import("mongoose").ClientSession|null} session
 * @param {{ asOf?: Date|string|null }} [options] effective approval / lock day
 */
export const applyPrincipalChange = async (
  investment,
  delta,
  session = null,
  options = {},
) => {
  const investmentId = investment?._id || investment;
  await recalculateInvestment(investmentId, session);
  const fresh = await Investment.findById(investmentId)
    .select("+archived +active")
    .session(session || null);
  if (!fresh) return null;

  const amount = Number(delta) || 0;
  if (amount > 0) {
    const asOfDay = resolveLockDay(fresh, options.asOf);
    const accruedThroughApproval = principalAccrualThrough(fresh, asOfDay);
    const accruedToday = round2(fresh.principalAccruedReturn || 0);
    const clawedBack = round2(Math.max(0, accruedToday - accruedThroughApproval));

    fresh.lockedPrincipalProfit = accruedThroughApproval;
    fresh.lastPrincipalAdjustmentDate = asOfDay.toDate();
    fresh.principal = round2(Math.max(0, (fresh.principal || 0) - amount));

    console.log(
      `[PrincipalCut] mandate=${fresh._id} cut=${amount} asOf=${asOfDay.format(
        "YYYY-MM-DD",
      )} freeze=${accruedThroughApproval} clawedBack≈${clawedBack}`,
    );
  } else if (amount < 0) {
    fresh.principal = round2((fresh.principal || 0) - amount);
  }

  await fresh.save({ validateBeforeSave: false, ...sessionOpt(session) });
  await recalculateInvestment(fresh._id, session);
  return Investment.findById(fresh._id)
    .select("+archived +active")
    .session(session || null);
};
