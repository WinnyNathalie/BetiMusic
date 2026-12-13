import React from "react";

export type BetiPose =
  | "sparkle"
  | "wave"
  | "curious"
  | "heart"
  | "love"
  | "thumbs";

interface BetiMascotProps {
  pose: BetiPose;
  width?: number;
  height?: number;
  className?: string;
  label?: string;
}

export function BetiMascot({
  pose,
  width = 32,
  height = 24,
  className = "",
  label,
}: BetiMascotProps) {
  const url = `/mascot/beti-${pose}.png`;
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-block shrink-0 ${className}`}
      style={{
        width: `${width}px`,
        height: `${height}px`,
        backgroundColor: "currentColor",
        WebkitMaskImage: `url(${url})`,
        maskImage: `url(${url})`,
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
        WebkitMaskSize: "contain",
        maskSize: "contain",
      }}
    />
  );
}
