"use client";

import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";

/** Loads only the parts of Motion we use. People who ask their device for less motion get fades at most. */
export const Smooth = ({ children }: { children: ReactNode }) => (
  <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.8 }}>{children}</MotionConfig></LazyMotion>
);
