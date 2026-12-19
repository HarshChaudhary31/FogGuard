import { useEffect, useRef, useState } from "react";
import type { State } from "./api";
import { snapshot } from "./snapshot";
import { transition, notify, type Memory } from "./alerts";
import { t } from "./main";
export function JourneyWarnings({
  data,
  history,
}: {
  data?: State;
  history: boolean;
}) {
  const memories = useRef(new Map<string, Memory>());
  const [log, set] = useState<{ id: string; body: string; stamp: string }[]>(
    [],
  );
  const [unsupported, warn] = useState(false);
  useEffect(() => {
    if (!data) return;
    function scan() {
      const now = Date.now();
      for (const x of data!.rows) {
        if (!x.second || x.phase !== "active") continue;
        const report = snapshot(x.report, x.phase, now);
        if (!report) continue;
        const { memory, reason } = transition(
          memories.current.get(x.id) || {},
          report,
          now,
        );
        memories.current.set(x.id, memory);
        if (!reason) continue;
        const description: Record<string, string> = {
          missing: t(
            "Reports unavailable. Confirm both services.",
            "अपडेट उपलब्ध नहीं हैं। दोनों ट्रेनें जाँचें।",
          ),
          stale: t(
            "Reports expired. Recheck before transferring.",
            "रिपोर्ट पुरानी है। बदलाव से पहले जाँचें।",
          ),
          platform: t(
            "Allow more time for the platform change.",
            "प्लेटफ़ॉर्म बदलाव के लिए अधिक समय रखें।",
          ),
          departure: t("Connecting departure changed.", "प्रस्थान समय बदला।"),
          delay: t(
            "Incoming delay increased significantly.",
            "पहली ट्रेन की देरी बढ़ी है।",
          ),
          tight: t(
            "Transfer time is critical. Review alternatives.",
            "समय बहुत कम है। विकल्प देखें।",
          ),
          order: t(
            "Your onward train may depart before arrival.",
            "पहुँचने से पहले दूसरी ट्रेन निकल सकती है।",
          ),
        };
        const body =
          String(x.p.via) +
          " · " +
          (description[reason] ||
            t(
              "Transfer at risk. Confirm the platform.",
              "कनेक्शन जोखिम में। प्लेटफ़ॉर्म जाँचें।",
            ));
        set((old) =>
          [
            {
              id: x.id,
              body,
              stamp: new Date(now).toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata",
              }),
            },
            ...old,
          ].slice(0, 20),
        );
        if (!notify(body, x.id)) warn(true);
      }
    }
    scan();
    const timer = setInterval(scan, 15000);
    return () => clearInterval(timer);
  }, [data]);
  if (!log.length) return null;
  return (
    <aside className="wrap journeyWarnings" role="status">
      <b>{t("Journey alerts this session", "इस सत्र की चेतावनियाँ")}</b>
      {log.slice(0, history ? 20 : 1).map((x, i) => (
        <a key={i} href={"#/track/" + x.id}>
          {x.stamp} IST · {x.body}
        </a>
      ))}
      {unsupported && (
        <small>
          {t("Browser notifications unavailable.", "ब्राउज़र सूचनाएँ उपलब्ध नहीं।")}
        </small>
      )}
      <button className="link" onClick={() => set([])}>
        {t("Dismiss", "हटाएँ")}
      </button>
    </aside>
  );
}
