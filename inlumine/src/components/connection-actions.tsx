"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { responseError } from "@/lib/response-error";

export function ConnectionActions({ connectionId }: { connectionId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function respond(action: "accept" | "decline") {
    setLoading(action);
    setError("");
    try {
      const res = await fetch("/api/connections/respond", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId, action }),
      });
      if (!res.ok) {
        setError(await responseError(res, "That didn't go through. Try again."));
        return;
      }
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex gap-2">
        <Button size="sm" onClick={() => respond("accept")} disabled={!!loading} aria-busy={loading === "accept"}>
          {loading === "accept" ? "Accepting…" : "Accept"}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => respond("decline")} disabled={!!loading} aria-busy={loading === "decline"}>
          Decline
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-[0.8125rem] text-red">
          {error}
        </p>
      )}
    </div>
  );
}
