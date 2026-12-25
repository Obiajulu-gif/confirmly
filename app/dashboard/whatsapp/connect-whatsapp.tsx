"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * WhatsApp Embedded Signup launcher. Loads the Facebook JS SDK, runs the
 * Embedded Signup popup, captures the phone_number_id + waba_id from the SDK's
 * postMessage, and the auth code from FB.login, then posts both to
 * /api/whatsapp/embedded-signup for the server to exchange and register.
 */

declare global {
  interface Window {
    FB?: {
      init(params: Record<string, unknown>): void;
      login(
        cb: (resp: { authResponse?: { code?: string } }) => void,
        opts: Record<string, unknown>
      ): void;
    };
    fbAsyncInit?: () => void;
  }
}

type State = "idle" | "working" | "done" | "error";

const GRAPH_VERSION = "v21.0";

export function ConnectWhatsAppNumber({
  appId,
  configId,
}: {
  appId: string;
  configId: string;
}) {
  const [state, setState] = useState<State>("idle");
  const [message, setMessage] = useState<string>("");
  const sessionInfo = useRef<{ phoneNumberId?: string; wabaId?: string }>({});

  // Load the Facebook SDK once.
  useEffect(() => {
    if (!appId) return;
    if (document.getElementById("fb-sdk")) return;
    window.fbAsyncInit = () => {
      window.FB?.init({
        appId,
        autoLogAppEvents: true,
        xfbml: false,
        version: GRAPH_VERSION,
      });
    };
    const s = document.createElement("script");
    s.id = "fb-sdk";
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.defer = true;
    document.body.appendChild(s);
  }, [appId]);

  // Capture phone_number_id + waba_id from the Embedded Signup postMessage.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event.origin.endsWith("facebook.com")) return;
      let data: unknown;
      try {
        data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      const d = data as {
        type?: string;
        event?: string;
        data?: { phone_number_id?: string; waba_id?: string };
      };
      if (d.type !== "WA_EMBEDDED_SIGNUP") return;
      if (d.data?.phone_number_id) sessionInfo.current.phoneNumberId = d.data.phone_number_id;
      if (d.data?.waba_id) sessionInfo.current.wabaId = d.data.waba_id;
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const connect = useCallback(() => {
    if (!window.FB) {
      setState("error");
      setMessage("WhatsApp SDK not loaded yet — try again in a moment.");
      return;
    }
    setState("working");
    setMessage("");
    const finish = async (resp: { authResponse?: { code?: string } }) => {
      const code = resp.authResponse?.code;
      const { phoneNumberId, wabaId } = sessionInfo.current;
      if (!code || !phoneNumberId || !wabaId) {
        setState("error");
        setMessage("Signup was cancelled or incomplete.");
        return;
      }
      try {
        const res = await fetch("/api/whatsapp/embedded-signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, phoneNumberId, wabaId }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          displayNumber?: string | null;
        };
        if (!res.ok) {
          setState("error");
          setMessage(body.error ?? "Could not connect the number.");
          return;
        }
        setState("done");
        setMessage(
          body.displayNumber
            ? `Connected ${body.displayNumber}.`
            : "Number connected."
        );
      } catch {
        setState("error");
        setMessage("Network error — please try again.");
      }
    };
    // The SDK throws on async callbacks, so hand it a plain function.
    window.FB.login(
      (resp) => void finish(resp),
      {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        extras: { setup: {}, featureType: "", sessionInfoVersion: "3" },
      }
    );
  }, [configId]);

  if (state === "done") {
    return <p className="font-medium text-emerald-700">{message} Reload to see it.</p>;
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={connect}
        disabled={state === "working"}
        className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
      >
        {state === "working" ? "Connecting…" : "Connect your WhatsApp number"}
      </button>
      {state === "error" && <p className="text-sm text-red-600">{message}</p>}
    </div>
  );
}
