"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { responseError } from "@/lib/response-error";

export function OpportunityModeration({ opportunityId }: { opportunityId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function moderate(action: "approve" | "close") {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/opportunities/${opportunityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        setError(await responseError(res, "That didn't go through. Try again."));
        return;
      }
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-4 mb-10 py-4 border-y border-navy/[0.08]">
      {/* The label doubles as the place a failure is reported */}
      <p role="status" className={`text-[0.9375rem] flex-1 ${error ? "text-red" : "text-muted"}`}>
        {error || "Pending review"}
      </p>
      <Button size="sm" onClick={() => moderate("approve")} disabled={loading}>Approve</Button>
      <Button size="sm" variant="secondary" onClick={() => moderate("close")} disabled={loading}>Close</Button>
    </div>
  );
}
