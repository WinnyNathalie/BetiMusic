"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckIcon } from "../Icons";

export interface ThemedSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  icon?: React.ReactNode;
}

interface ThemedSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: ThemedSelectOption[];
  onChange: (nextValue: string) => void;
  compact?: boolean;
  className?: string;
}

export function ThemedSelect({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  compact = false,
  className = "",
}: ThemedSelectProps) {
  const autoId = useId();
  const triggerId = id || `themed-select-${autoId}`;
  const listboxId = `${triggerId}-listbox`;

  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [menuPos, setMenuPos] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const selectedOpt = options[selectedIdx] || options[0];

  const updateMenuPosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = Math.min(
      window.innerWidth - 24,
      Math.max(compact ? 168 : rect.width, rect.width)
    );
    const clampedLeft = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - menuWidth - 12)
    );
    const spaceBelow = window.innerHeight - rect.bottom - 16;
    const spaceAbove = rect.top - 16;
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;

    if (openUpward) {
      setMenuPos({
        left: clampedLeft,
        width: menuWidth,
        bottom: window.innerHeight - rect.top + 6,
        maxHeight: Math.max(140, Math.min(260, spaceAbove - 8)),
      });
    } else {
      setMenuPos({
        left: clampedLeft,
        width: menuWidth,
        top: rect.bottom + 6,
        maxHeight: Math.max(140, Math.min(260, spaceBelow - 8)),
      });
    }
  }, [compact]);

  const openMenu = () => {
    setActiveIdx(selectedIdx);
    updateMenuPosition();
    setOpen(true);
  };

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();

    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      closeMenu(false);
    };

    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((prev) => (prev + 1) % Math.max(1, options.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx(
          (prev) =>
            (prev - 1 + Math.max(1, options.length)) % Math.max(1, options.length)
        );
      } else if (e.key === "Enter" || e.key === " ") {
        const activeEl = document.activeElement;
        if (
          activeEl === triggerRef.current ||
          menuRef.current?.contains(activeEl)
        ) {
          e.preventDefault();
          const chosen = options[activeIdx];
          if (chosen) {
            onChange(chosen.value);
            closeMenu(true);
          }
        }
      }
    };

    const onViewportChange = () => updateMenuPosition();

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    window.addEventListener("keydown", onKeyDownCapture, true);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      window.removeEventListener("keydown", onKeyDownCapture, true);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, options, activeIdx, onChange, closeMenu, updateMenuPosition]);

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        className={`rounded-xl subtle-btn flex items-center justify-between gap-2.5 text-left ${
          compact
            ? "min-h-[38px] px-3 py-1.5"
            : "w-full min-h-[46px] px-3.5 py-2"
        } ${className}`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          {selectedOpt?.icon && (
            <span
              className="text-[var(--text-secondary)] shrink-0"
              aria-hidden="true"
            >
              {selectedOpt.icon}
            </span>
          )}
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-[var(--text-primary)] truncate">
              {selectedOpt?.label || "Select option"}
            </span>
            {selectedOpt?.subtitle && (
              <span className="block text-[10.5px] text-[var(--text-secondary)] truncate">
                {selectedOpt.subtitle}
              </span>
            )}
          </span>
        </span>
        <svg
          width={14}
          height={14}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 text-[var(--text-secondary)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        >
          <path
            d="M4 6.25L8 10.25L12 6.25"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-labelledby={triggerId}
            style={{
              position: "fixed",
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
              bottom:
                menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
              maxHeight: `${menuPos.maxHeight}px`,
              backgroundColor: "var(--dropdown-bg)",
            }}
            className="z-[80] rounded-2xl border border-[var(--hairline)] p-1.5 overflow-y-auto shelf-scroll shadow-[0_22px_48px_-12px_rgba(0,0,0,0.75)] space-y-0.5"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === activeIdx;
              return (
                <button
                  key={opt.value || "__default__"}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    closeMenu(true);
                  }}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors ${
                    isSelected
                      ? "bg-[var(--surface-hover)]"
                      : isHighlighted
                      ? "bg-[var(--surface-subtle)]"
                      : "hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {opt.icon && (
                      <span
                        className="text-[var(--text-secondary)] shrink-0"
                        aria-hidden="true"
                      >
                        {opt.icon}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span
                        className={`block text-xs truncate text-[var(--text-primary)] ${
                          isSelected ? "font-bold" : "font-medium"
                        }`}
                      >
                        {opt.label}
                      </span>
                      {opt.subtitle && (
                        <span className="block text-[10.5px] text-[var(--text-secondary)] truncate">
                          {opt.subtitle}
                        </span>
                      )}
                    </span>
                  </span>

                  {isSelected && (
                    <span
                      className="w-5 h-5 rounded-full bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      <CheckIcon size={11} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
