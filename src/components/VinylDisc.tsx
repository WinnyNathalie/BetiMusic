import React from "react";

interface VinylDiscProps {
  labelColor: string;
  spinning?: boolean;
  className?: string;
}

export function VinylDisc({
  labelColor,
  spinning = false,
  className = "vinyl-disc",
}: VinylDiscProps) {
  return (
    <div
      className={`${className} ${spinning ? "vinyl-spin" : ""}`}
      aria-hidden="true"
    >
      <div className="vinyl-label" style={{ background: labelColor }}>
        <div className="vinyl-hole" />
      </div>
    </div>
  );
}

interface CoastalReliefProps {
  wave1: string;
  wave2: string;
  idSuffix: string;
}

export function CoastalRelief({ wave1, wave2, idSuffix }: CoastalReliefProps) {
  const filterId = `ds-${idSuffix.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      viewBox="0 0 320 200"
      preserveAspectRatio="none"
      width="100%"
      height="100%"
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none"
    >
      <defs>
        <filter id={filterId} x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow
            dx="0"
            dy="-4"
            stdDeviation="6"
            floodColor="#060D17"
            floodOpacity="0.24"
          />
        </filter>
      </defs>
      <path
        d="M0 112 Q 85 74, 175 108 T 320 88 L 320 200 L 0 200 Z"
        fill={wave1}
        opacity="0.65"
        filter={`url(#${filterId})`}
      />
      <path
        d="M0 148 Q 105 112, 205 144 T 320 128 L 320 200 L 0 200 Z"
        fill={wave2}
        opacity="0.72"
        filter={`url(#${filterId})`}
      />
    </svg>
  );
}
