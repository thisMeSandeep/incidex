"use client";

import { type ReactNode, useState } from "react";

/**
 * A tile whose drawing shows what the tool does when the pointer comes to it (landing.css, the
 * play- animations). It always plays to its end, also when the pointer has left, so nothing jumps
 * back halfway. All parts of a drawing take the same time: the first to end ends the run.
 */
export function ToolTile({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <li
      data-playing={playing || undefined}
      onPointerEnter={() => setPlaying(true)}
      onAnimationEnd={({ animationName }) => {
        // Not the animations that belong to scrolling.
        if (animationName.startsWith("play-")) setPlaying(false);
      }}
      className={className}
    >
      {children}
    </li>
  );
}
