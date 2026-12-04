"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function LikeButton({
  postId,
  initialLiked,
  count,
}: {
  postId: string;
  initialLiked: boolean;
  count: number;
}) {
  const router = useRouter();
  const [liked, setLiked] = useState(initialLiked);
  const [likeCount, setLikeCount] = useState(count);
  const [pending, setPending] = useState(false);

  async function toggle() {
    // One request at a time, so a double click can't like and unlike in the same moment
    setPending(true);
    try {
      const res = await fetch(`/api/social/${postId}/like`, { method: "POST" });
      if (res.ok) {
        const data: { liked: boolean; count: number } = await res.json();
        setLiked(data.liked);
        setLikeCount(data.count);
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      className="hover:text-navy transition-colors disabled:cursor-wait"
    >
      {liked ? "Liked" : "Like"} · {likeCount}
    </button>
  );
}
