import type { Metadata } from "next";
import { MethodologyView } from "@/components/methodology/MethodologyView";

export const metadata: Metadata = {
  title: "Methodology & Data Health — PathPulse",
  description:
    "Transparent Market Momentum formula sandbox, holdout backtest accuracy scorecard, RAG grounding policy, and verified source authorities.",
};

export default function MethodologyPage() {
  return <MethodologyView />;
}
