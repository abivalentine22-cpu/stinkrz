import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { readMediaLink, writeMediaLink, dropMediaLink } from "@/lib/mediaLinkCache";

export default function PrivateMedia({ messageId, mediaType, userEmail }) {
  const [url, setUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setUrl(readMediaLink(messageId)?.url || null);
    setError("");
    setLoading(false);
  }, [messageId, userEmail]);
  useEffect(() => {
    if (!url) return;
    const cached = readMediaLink(messageId);
    if (!cached) return;
    const timer = setTimeout(() => {
      dropMediaLink(messageId);
      setUrl(null);
    }, Math.max(cached.expiresAt - Date.now(), 0));
    return () => clearTimeout(timer);
  }, [url, messageId]);
  const failLink = () => {
    dropMediaLink(messageId);
    setUrl(null);
    setError("Attachment expired or unavailable. Open it again.");
  };
  const openMedia = async () => {
    const cached = readMediaLink(messageId);
    if (cached) {
      setUrl(cached.url);
      setError("");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await base44.functions.invoke("private-chat-media", { message_id: messageId });
      const signedUrl = result.data?.signed_url;
      if (!signedUrl) throw new Error("Attachment unavailable");
      writeMediaLink(messageId, signedUrl, result.data?.expires_in);
      setUrl(signedUrl);
    } catch {
      setError("Couldn't open this attachment. Try again.");
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="mb-2">
      {url ? (
        mediaType === "video"
          ? <video src={url} controls preload="metadata" className="max-w-full rounded-lg" style={{ maxHeight: "300px" }} onError={failLink} />
          : <img src={url} alt="Private attachment" className="max-w-full rounded-lg" onError={failLink} />
      ) : (
        <button type="button" disabled={loading} onClick={openMedia} className="rounded-lg border border-current/30 px-3 py-2 text-sm">
          {loading ? "Opening…" : mediaType === "video" ? "Open private video" : "Open private photo"}
        </button>
      )}
      {error && <p role="status" className="text-xs mt-1">{error}</p>}
    </div>
  );
}