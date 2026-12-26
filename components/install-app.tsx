"use client";

import { useSyncExternalStore } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui";

type InstallPrompt = Event & { prompt(): Promise<unknown> };

// The browser offers installation once, soon after load, so it is caught here
// rather than in a component that may not be on screen yet.
let offer: InstallPrompt | null = null;
const listeners = new Set<() => void>();
function setOffer(next: InstallPrompt | null) {
  offer = next;
  listeners.forEach((notify) => notify());
}
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    setOffer(event as InstallPrompt);
  });
  window.addEventListener("appinstalled", () => setOffer(null));
}

function useInstallOffer() {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => offer,
    () => null
  );
}

async function install(prompt: InstallPrompt) {
  await prompt.prompt();
  // An offer can be used only once.
  setOffer(null);
}

/** Menu button; shown only while the browser can install the app. */
export function InstallAppLink() {
  const prompt = useInstallOffer();
  if (!prompt) return null;
  return (
    <button
      type="button"
      onClick={() => void install(prompt)}
      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-ink-700 transition hover:bg-ink-900/5 hover:text-ink-900"
    >
      <Download className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
      Install app
    </button>
  );
}

/** Settings card body: a button where the browser allows it, else the steps. */
export function InstallAppHelp() {
  const prompt = useInstallOffer();
  if (prompt) {
    return (
      <Button type="button" onClick={() => void install(prompt)}>
        <Download className="h-4 w-4" aria-hidden />
        Install Confirmly
      </Button>
    );
  }
  return (
    <ul className="space-y-1 text-sm text-ink-700">
      <li>Android: open the Chrome menu, then tap Install app or Add to Home screen.</li>
      <li>iPhone: in Safari, tap Share, then Add to Home Screen.</li>
    </ul>
  );
}
