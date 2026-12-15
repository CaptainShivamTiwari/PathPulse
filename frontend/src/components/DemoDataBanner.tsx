import { AlertTriangle } from "lucide-react";

export interface DemoDataBannerProps {
  visible: boolean;
  provisionalFields: readonly string[];
}

export function DemoDataBanner({
  visible,
  provisionalFields,
}: DemoDataBannerProps) {
  if (!visible) {
    return null;
  }

  return (
    <section
      role="region"
      aria-label="Demo data guardrail warning"
      data-testid="demo-data-banner"
      className="border-b-2 border-[#D97706] bg-[#FFFBEB] px-4 py-3 text-[#92400E] sm:px-6"
    >
      <div className="mx-auto flex max-w-7xl items-start gap-3">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]"
          aria-hidden="true"
        />
        <div className="text-xs leading-relaxed sm:text-sm">
          <p className="font-bold tracking-tight text-[#78350F]">
            DEMO DATA — NOT VERIFIED: Some records currently displayed are
            provisional fixtures (`is_mock = true`).
          </p>
          {provisionalFields.length > 0 && (
            <p className="mt-0.5 text-xs text-[#92400E]">
              Provisional fields in current view:{" "}
              <span className="font-semibold">
                {provisionalFields.join(", ")}
              </span>
              . Live public-source verification is tracked for full dataset
              expansion.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
