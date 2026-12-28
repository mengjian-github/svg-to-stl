"use client";

import { useState } from "react";
import type { UiStrings } from "@/lib/ui-strings";

/** The site's own contact form: posts to the Worker's /api/_site/contact,
 * which stores the message in D1 and answers whether it was kept. */
export function ContactForm({ strings }: { strings: UiStrings }) {
  const t = strings;
  const [status, setStatus] = useState<{ text: string; state: "idle" | "busy" | "success" | "error" }>({
    text: "",
    state: "idle",
  });
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!message.trim()) {
      setStatus({ text: t.contactEmpty, state: "error" });
      return;
    }
    if (!email.trim()) {
      setStatus({ text: t.contactEmailNeeded, state: "error" });
      return;
    }
    setStatus({ text: t.contactSending, state: "busy" });
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, message, path: "/contact/" }),
      });
      const answer = (await response.json().catch(() => ({}))) as { ok?: boolean };
      if (response.ok && answer.ok) {
        setStatus({ text: t.contactSent, state: "success" });
        setMessage("");
      } else {
        setStatus({ text: t.contactFailed, state: "error" });
      }
    } catch {
      setStatus({ text: t.contactFailed, state: "error" });
    }
  }

  return (
    <form className="sv-contact-form" data-shipsite-contact onSubmit={send} noValidate>
      <div className="sv-form-row">
        <label htmlFor="contact-email">{t.contactEmail}</label>
        <input
          id="contact-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="sv-form-row">
        <label htmlFor="contact-message">{t.contactMessage}</label>
        <textarea
          id="contact-message"
          name="message"
          rows={6}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>
      <div className="sv-form-actions">
        <button type="submit" className="sv-contact-submit" disabled={status.state === "busy"}>
          {status.state === "busy" ? t.contactSending : t.contactSend}
        </button>
        <p data-shipsite-status role="status" aria-live="polite" data-state={status.state === "idle" ? undefined : status.state}>
          {status.text}
        </p>
      </div>
    </form>
  );
}
