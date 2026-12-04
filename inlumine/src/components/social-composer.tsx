"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { responseError } from "@/lib/response-error";

export function SocialComposer() {
  const router = useRouter();
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      // Keep the text when the post fails, so nothing the user wrote is lost
      if (!res.ok) {
        setError(await responseError(res, "Your post wasn't shared. Try again."));
        return;
      }
      setContent("");
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mb-12 pb-8 border-b border-navy/[0.08]">
      <Textarea
        label="Share an update"
        name="content"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        className="max-w-none"
      />
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button type="submit" disabled={loading || !content.trim()} aria-busy={loading}>
          {loading ? "Posting…" : "Post"}
        </Button>
        <p role="status" className="text-[0.9375rem] text-red">
          {error}
        </p>
      </div>
    </form>
  );
}
