"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { responseError } from "@/lib/response-error";

export function UserActions({
  userId,
  role,
  status,
  isVerified,
}: {
  userId: string;
  role: string;
  status: string;
  isVerified?: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function update(data: Record<string, string | boolean>) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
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
    <div className="flex flex-wrap gap-2">
      {status === "ACTIVE" ? (
        <Button size="sm" variant="secondary" disabled={loading} onClick={() => update({ status: "SUSPENDED" })}>
          Suspend
        </Button>
      ) : (
        <Button size="sm" disabled={loading} onClick={() => update({ status: "ACTIVE" })}>
          Activate
        </Button>
      )}
      {role === "COLLEGE_MATE" && !isVerified && (
        <Button size="sm" disabled={loading} onClick={() => update({ verifyAlumni: true })}>
          Verify alumni
        </Button>
      )}
      {error && (
        <p role="alert" className="w-full text-[0.8125rem] text-red">
          {error}
        </p>
      )}
    </div>
  );
}
