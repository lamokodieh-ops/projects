"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { responseError } from "@/lib/response-error";

export function ConnectButton({
  recipientId,
  initialStatus,
}: {
  recipientId: string;
  initialStatus: string | null;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function connect() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientId }),
      });
      if (!res.ok) {
        setError(await responseError(res, "The request wasn't sent. Try again."));
        return;
      }
      setStatus("PENDING");
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (status === "ACCEPTED") {
    return <span className="text-[0.9375rem] text-muted">Connected</span>;
  }
  if (status === "PENDING") {
    return <span className="text-[0.9375rem] text-muted">Request pending</span>;
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button onClick={connect} disabled={loading} aria-busy={loading}>
        {loading ? "Sending…" : "Connect"}
      </Button>
      {error && (
        <p role="alert" className="text-[0.8125rem] text-red max-w-xs">
          {error}
        </p>
      )}
    </div>
  );
}
