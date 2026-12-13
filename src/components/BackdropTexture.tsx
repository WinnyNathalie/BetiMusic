import React from "react";

export function BackdropTexture() {
  return (
    <div className="backdrop-texture" aria-hidden="true">
      <svg
        className="backdrop-contours"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <path
          d="M-80 210 C 260 110, 520 310, 880 200 C 1140 120, 1340 230, 1540 170"
          stroke="#6F9FC8"
          strokeWidth="1.3"
        />
        <path
          d="M-80 275 C 280 175, 540 375, 900 265 C 1160 185, 1360 295, 1540 235"
          stroke="#6F9FC8"
          strokeWidth="1.0"
        />
        <path
          d="M-80 340 C 300 240, 560 440, 920 330 C 1180 250, 1380 360, 1540 300"
          stroke="#D8CBB2"
          strokeWidth="0.85"
        />
        <path
          d="M-80 610 C 240 520, 580 710, 940 590 C 1180 510, 1360 630, 1540 560"
          stroke="#6F9FC8"
          strokeWidth="1.1"
        />
        <path
          d="M-80 680 C 260 590, 600 780, 960 660 C 1200 580, 1380 700, 1540 630"
          stroke="#D8CBB2"
          strokeWidth="0.9"
        />
      </svg>
      <div className="backdrop-grain" />
    </div>
  );
}
