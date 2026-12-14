"use client";

import React, { useState, useEffect, useCallback } from "react";
import { usePathname } from "next/navigation";
import { Modal, Input, Button, Checkbox } from "antd";
import { FileText, AlertCircle } from "lucide-react";
import { LockOutlined } from "@ant-design/icons";
import { toast } from "react-toastify";
import { getPasswordError } from "@/lib/passwordPolicy";
import { getTourKey, getTourSteps, TOUR_FINISHED_EVENT } from "@/lib/tour/tourSteps";
import PasswordRequirements from "@/components/PasswordRequirements";
import {
  MANDATE_AGREEMENT_POINTS,
  emptyMandateAgreementPoints,
  allMandatePointsAccepted,
  type MandateAgreementPoints,
} from "@/lib/mandateAgreement";

const isPageTourDone = (user: any, pathname: string | null) => {
  const path = pathname || "/landing";
  const steps = getTourSteps("client", path);
  if (!steps.length) return true;
  try {
    if (typeof window !== "undefined" && window.innerWidth < 768) return true;
    const key = getTourKey("client", path);
    if (localStorage.getItem(`tour_${key}`) === "seen") return true;
    if (localStorage.getItem(`lynchpin_tour_${key}`) === "seen") return true;
    const seen: string[] = Array.isArray(user?.seenTours) ? user.seenTours : [];
    return seen.includes(key) || seen.includes("all");
  } catch {
    return false;
  }
};

export default function ClientOnboardingModal() {
  const pathname = usePathname();
  const [user, setUser] = useState<any>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [tourDone, setTourDone] = useState(false);
  const [currentStep, setCurrentStep] = useState<"terms" | "password">("terms");

  // Step 1: Terms states — one checkbox per Mandate & Fiduciary point
  const [agreementPoints, setAgreementPoints] = useState<MandateAgreementPoints>(
    emptyMandateAgreementPoints,
  );
  const [isSubmittingTerms, setIsSubmittingTerms] = useState(false);

  // Step 2: Credentials & Profile states
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  const refreshUser = useCallback(() => {
    try {
      const stored = localStorage.getItem("user");
      if (stored) {
        const parsed = JSON.parse(stored);
        setUser(parsed);
        setUsername(parsed.name || "");
        setFullName(parsed.displayName || parsed.name || "");

        // Only clients (role === 'user') need forced onboarding & password change
        if (parsed.role === "user") {
          const needsTerms = !parsed.agreedToTerms;
          const needsPassword = parsed.mustChangePassword === true;
          const routePath =
            typeof window !== "undefined"
              ? `${window.location.pathname}${window.location.search}`
              : pathname || "/landing";
          const pageTourFinished = tourDone || isPageTourDone(parsed, routePath);

          if (!pageTourFinished) {
            setIsOpen(false);
          } else if (needsTerms) {
            setCurrentStep("terms");
            setIsOpen(true);
          } else if (needsPassword) {
            setCurrentStep("password");
            setIsOpen(true);
          } else {
            setIsOpen(false);
          }
        } else {
          setIsOpen(false);
        }
      }
    } catch (e) {
      console.error("[ClientOnboardingModal] Error loading user:", e);
    }
  }, [tourDone, pathname]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onTourFinished = () => setTourDone(true);
    window.addEventListener(TOUR_FINISHED_EVENT, onTourFinished);
    return () => window.removeEventListener(TOUR_FINISHED_EVENT, onTourFinished);
  }, []);

  const getAuthToken = () => {
    try {
      const token = localStorage.getItem("token");
      return token ? (token.startsWith("Bearer ") ? token : `Bearer ${token}`) : "";
    } catch {
      return "";
    }
  };

  // Handle Step 1 Submission: Accept Terms
  const handleAcceptTerms = async () => {
    if (!allMandatePointsAccepted(agreementPoints)) {
      toast.error("Please acknowledge all three onboarding agreement points");
      return;
    }

    try {
      setIsSubmittingTerms(true);
      const acceptedAt = new Date().toISOString();
      const res = await fetch("/api/v1/users/updateMe", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: getAuthToken(),
        },
        body: JSON.stringify({
          agreedToTerms: true,
          agreedToTermsAt: acceptedAt,
          mandateAgreementPoints: agreementPoints,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to record terms agreement");
      }

      const updatedUser = {
        ...user,
        agreedToTerms: true,
        agreedToTermsAt: acceptedAt,
        mandateAgreementPoints: agreementPoints,
      };
      localStorage.setItem("user", JSON.stringify(updatedUser));
      setUser(updatedUser);
      toast.success("Mandate governance terms accepted");

      // Advance to Step 2 if temporary password still needs changing
      if (updatedUser.mustChangePassword) {
        setCurrentStep("password");
      } else {
        setIsOpen(false);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to accept terms");
    } finally {
      setIsSubmittingTerms(false);
    }
  };

  // Handle Step 2 Submission: Change Temporary Password & Profile Details
  const handleUpdatePasswordAndProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError("");

    if (!username.trim()) {
      setPasswordError("Username is required");
      return;
    }
    if (/\s/.test(username.trim())) {
      setPasswordError("Username cannot contain spaces");
      return;
    }
    if (!fullName.trim()) {
      setPasswordError("Full Name is required");
      return;
    }
    if (!currentPassword) {
      setPasswordError("Please enter your current temporary password");
      return;
    }
    const policyError = getPasswordError(newPassword);
    if (policyError) {
      setPasswordError(policyError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("New password cannot be the same as temporary password");
      return;
    }

    try {
      setIsSubmittingPassword(true);

      // 1. Update password (the server clears the temporary-password flag on success)
      const pwdRes = await fetch("/api/v1/auth/changePassword", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: getAuthToken(),
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          newPasswordConfirm: confirmPassword,
        }),
      });

      const pwdData = await pwdRes.json().catch(() => ({}));
      if (!pwdRes.ok) {
        throw new Error(pwdData.message || "Failed to update temporary password");
      }

      // Password is saved from here on, so the account must not be left in the temporary state locally.
      const passwordSavedUser = { ...user, mustChangePassword: false };
      localStorage.setItem("user", JSON.stringify(passwordSavedUser));
      setUser(passwordSavedUser);

      // 2. Update profile (username and full name)
      const profRes = await fetch("/api/v1/users/updateMe", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: getAuthToken(),
        },
        body: JSON.stringify({
          name: username.trim(),
          displayName: fullName.trim(),
        }),
      });

      const profData = await profRes.json().catch(() => ({}));
      if (!profRes.ok) {
        setIsOpen(false);
        toast.warning(
          `Your new password was saved, but your profile was not updated: ${
            profData.message || "please update it under Profile & Security"
          }`
        );
        return;
      }

      const finalizedUser = {
        ...passwordSavedUser,
        name: username.trim(),
        displayName: fullName.trim(),
      };

      localStorage.setItem("user", JSON.stringify(finalizedUser));
      window.dispatchEvent(new Event("user-profile-updated"));
      setUser(finalizedUser);
      setIsOpen(false);
      toast.success("Password saved. Use your new password the next time you log in.");
    } catch (err: any) {
      setPasswordError(err.message || "Failed to update credentials");
      toast.error(err.message || "Failed to update credentials");
    } finally {
      setIsSubmittingPassword(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      open={isOpen}
      closable={false}
      maskClosable={false}
      footer={null}
      width="min(540px, 100vw)"
      centered
      className="backdrop-blur-xs"
    >
      <div className="py-2 select-none">
        {/* Step Indicator Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100 mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-700 flex items-center justify-center text-white shadow-xs shrink-0">
              {currentStep === "terms" ? (
                <FileText className="w-5 h-5 text-emerald-200" />
              ) : (
                <LockOutlined className="text-lg text-emerald-200" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 leading-tight break-words">
                {currentStep === "terms"
                  ? "Client Onboarding & Mandate Governance"
                  : "Account & Profile Preferences"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {user?.mustChangePassword
                  ? currentStep === "terms"
                    ? "Step 1 of 2: Accept Mandate Governance"
                    : "Step 2 of 2: Replace Temporary Password"
                  : "Accept Mandate Governance"}
              </p>
            </div>
          </div>

          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 self-start sm:self-auto shrink-0">
            Mandatory
          </span>
        </div>

        {/* ======================================================== */}
        {/* STEP 1: TERMS & CONDITIONS */}
        {/* ======================================================== */}
        {currentStep === "terms" && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 max-h-56 overflow-y-auto space-y-3 text-xs text-slate-600 leading-relaxed">
              <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                Lynchpin Global Mandate & Fiduciary Agreement
              </h4>
              <p>
                As a registered client with active or prospective capital mandates, your portfolio is governed under Lynchpin Global institutional standards. Please read the agreement, then acknowledge each of the three points below.
              </p>
              <ul className="list-disc pl-4 space-y-1.5 text-slate-700 font-medium">
                <li>
                  <strong>Capital Protection:</strong> All capital deployment carries risk; Lynchpin seeks to protect mandate capital through due diligence, a focus on sectors with strong cash flows and transaction-specific security measures, without guaranteeing capital protection.
                </li>
                <li>
                  <strong>Quarterly Compounding:</strong> Contractual earnings accrue daily and disburse according to designated quarterly mandate schedules (Q1, Q2, Q3, Q4).
                </li>
                <li>
                  <strong>Disbursements:</strong> Principal adjustments and profit liquidations are processed upon formal request subject to contractual notice.
                </li>
                <li>
                  <strong>Account & Access:</strong> Clients must maintain confidentiality of their access credentials and comply with KYC/AML protocols.
                </li>
              </ul>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              {MANDATE_AGREEMENT_POINTS.map((point) => (
                <Checkbox
                  key={point.key}
                  checked={Boolean(agreementPoints[point.key])}
                  onChange={(e) =>
                    setAgreementPoints((prev) => ({
                      ...prev,
                      [point.key]: e.target.checked,
                    }))
                  }
                  className="text-xs font-semibold text-slate-800 !items-start [&_.ant-checkbox]:mt-0.5"
                >
                  {point.checkboxLabel}
                </Checkbox>
              ))}
            </div>

            <div className="pt-4 flex justify-end">
              <Button
                type="primary"
                onClick={handleAcceptTerms}
                loading={isSubmittingTerms}
                disabled={!allMandatePointsAccepted(agreementPoints)}
                className="bg-emerald-600 hover:bg-emerald-500 rounded-xl px-5 py-2 font-bold text-xs shadow-sm disabled:opacity-50"
              >
                {user?.mustChangePassword
                  ? "Accept & Proceed to Password Setup"
                  : "Accept & Continue"}
              </Button>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* STEP 2: PASSWORD CHANGE & PROFILE PREFERENCES */}
        {/* ======================================================== */}
        {currentStep === "password" && (
          <form onSubmit={handleUpdatePasswordAndProfile} className="space-y-4">
            <div className="p-3 bg-amber-50/80 border border-amber-200/80 rounded-xl flex items-start gap-2.5 text-xs text-amber-800">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                You are currently logged in using a <strong>temporary password</strong>. For account protection, you must set a permanent password and confirm your username and full name.
              </span>
            </div>

            {passwordError && (
              <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 p-2.5 rounded-lg">
                {passwordError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Username
                </label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. john_mensah"
                  className="rounded-lg py-2 text-xs"
                  required
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  You can use your username instead of your email address to log in.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name
                </label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. John Mensah"
                  className="rounded-lg py-2 text-xs"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Current Temporary Password
              </label>
              <Input.Password
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="rounded-lg py-2 text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Permanent Password
                </label>
                <Input.Password
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter a new password"
                  className="rounded-lg py-2 text-xs"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm Permanent Password
                </label>
                <Input.Password
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className="rounded-lg py-2 text-xs"
                  required
                />
              </div>
            </div>

            <PasswordRequirements password={newPassword} />

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                Lynchpin Global Protection Standard
              </span>

              <Button
                type="primary"
                htmlType="submit"
                loading={isSubmittingPassword}
                className="bg-emerald-600 hover:bg-emerald-500 rounded-xl px-5 py-2 font-bold text-xs shadow-sm"
              >
                Save Preferences & Enter Portal
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
