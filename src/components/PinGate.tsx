"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BetiMascot } from "./BetiMascot";

interface PinGateProps {
  pinLength: number;
  onUnlocked: () => void;
}

export function PinGate({ pinLength, onUnlocked }: PinGateProps) {
  const [effectiveLength, setEffectiveLength] = useState(pinLength);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setEffectiveLength(pinLength);
  }, [pinLength]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { unlocked?: boolean; pinLength?: number; misconfigured?: boolean; error?: string }) => {
        if (!active) return;
        if (data.unlocked) {
          onUnlocked();
          return;
        }
        if (typeof data.pinLength === "number" && data.pinLength >= 4) {
          setEffectiveLength(data.pinLength);
        }
        if (data.misconfigured && data.error) {
          setError(data.error);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [onUnlocked]);

  const submitPin = useCallback(
    async (candidate: string) => {
      setSubmitting(true);
      setError("");
      try {
        const res = await fetch("/api/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: candidate }),
        });
        const data = (await res.json()) as {
          unlocked?: boolean;
          pinLength?: number;
          error?: string;
        };
        if (res.ok && data.unlocked) {
          onUnlocked();
        } else {
          if (typeof data.pinLength === "number" && data.pinLength >= 4) {
            setEffectiveLength(data.pinLength);
          }
          setError(data.error || "Incorrect PIN.");
          setPin("");
        }
      } catch {
        setError("Connection error. Try again.");
        setPin("");
      } finally {
        setSubmitting(false);
      }
    },
    [onUnlocked]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (submitting) return;
      setError("");
      setPin((prev) => {
        if (prev.length >= effectiveLength) return prev;
        const next = prev + digit;
        if (next.length === effectiveLength) {
          void submitPin(next);
        }
        return next;
      });
    },
    [effectiveLength, submitting, submitPin]
  );

  const removeDigit = useCallback(() => {
    if (submitting) return;
    setError("");
    setPin((prev) => prev.slice(0, -1));
  }, [submitting]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= "0" && e.key <= "9") {
        appendDigit(e.key);
      } else if (e.key === "Backspace") {
        removeDigit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appendDigit, removeDigit]);

  return (
    <main className="relative z-10 min-h-dvh flex items-center justify-center p-4">
      <section
        aria-labelledby="pin-gate-title"
        className="modal-glass rounded-3xl p-7 sm:p-8 w-full max-w-xs text-center"
      >
        <div className="flex items-center justify-center mx-auto mb-3 text-[var(--nav-active-bg)]">
          <BetiMascot pose="wave" width={76} height={54} label="BetiMusic mascot waving" />
        </div>

        <h1 id="pin-gate-title" className="heading-tight text-2xl font-bold text-[var(--text-primary)]">
          BetiMusic
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Enter your {effectiveLength}-digit PIN to unlock
        </p>

        <div className="flex justify-center gap-3 my-6" aria-live="polite" aria-label="PIN digits entered">
          {Array.from({ length: effectiveLength }).map((_, idx) => (
            <span
              key={idx}
              className="w-3.5 h-3.5 rounded-full border-2 border-[#6F9FC8] transition-colors"
              style={{
                backgroundColor: idx < pin.length ? "#6F9FC8" : "transparent",
              }}
            />
          ))}
        </div>

        <p
          role="status"
          className="min-h-[20px] text-xs font-semibold mb-4"
          style={{ color: error ? "#E07A85" : "var(--text-secondary)" }}
        >
          {submitting ? "Verifying..." : error}
        </p>

        <div className="grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              disabled={submitting}
              onClick={() => appendDigit(d)}
              className="min-h-[48px] rounded-xl subtle-btn text-base font-bold transition-colors active:scale-95"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={submitting || pin.length === 0}
            onClick={() => setPin("")}
            className="min-h-[48px] rounded-xl subtle-btn text-xs font-bold transition-colors"
          >
            Clear
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => appendDigit("0")}
            className="min-h-[48px] rounded-xl subtle-btn text-base font-bold transition-colors active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            disabled={submitting || pin.length === 0}
            onClick={removeDigit}
            className="min-h-[48px] rounded-xl subtle-btn text-xs font-bold transition-colors"
          >
            Del
          </button>
        </div>
      </section>
    </main>
  );
}
